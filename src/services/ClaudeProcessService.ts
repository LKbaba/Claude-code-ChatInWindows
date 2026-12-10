/**
 * Claude Process Service
 * Manages Claude CLI process lifecycle including spawning, monitoring, and termination
 */

import * as cp from 'child_process';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { WindowsCompatibility, ExecutionEnvironment } from '../managers/WindowsCompatibility';
import { ConfigurationManagerFacade } from '../managers/config/ConfigurationManagerFacade';
import { ConversationManager } from '../managers/ConversationManager';
import { ModelPreferencesManager } from '../managers/ModelPreferencesManager';
import { VALID_MODELS, ValidModel, isOneMillionContextModel, EffortLevel, isEffortLevelSupported } from '../utils/constants';
import { getMcpSystemPrompts } from '../utils/mcpPrompts';
import { debugLog, debugError } from './DebugLogger';
import { SecretService } from './SecretService';

/**
 * Runtime constraints injected into every session via --append-system-prompt.
 * In headless -p mode the CLI process exits after each reply, so anything the
 * model sets up expecting cross-turn persistence (timers, background monitors,
 * scheduled reminders) silently dies or becomes an orphan process
 * (community-confirmed: anthropics/claude-code#52917, #61568, #43944).
 */
const HEADLESS_RUNTIME_CONSTRAINTS_PROMPT = `# Runtime Constraints (headless mode)
- This session runs headless (-p): the CLI process EXITS after each reply.
- NEVER rely on background processes, sleep/polling loops, timers, or scheduled reminders surviving across turns — they are killed or orphaned when the reply ends. Background tasks WITHIN a single reply are fine.
- For persistent scheduled work, use OS-level schedulers instead (Windows: schtasks / Task Scheduler).
- For long batch work: finish it within one reply, or persist progress to files and continue on the next user message.`;

/**
 * How to delegate to the OpenAI Codex CLI, injected only when the user enabled
 * Settings → AI Assistant → Codex and codex is on PATH.
 * Codex 0.154.0 removed `codex mcp-server`, so there is no Codex MCP tool anymore;
 * `codex exec` via Bash replaces it. Verified on codex-cli 0.156.1: stdout carries only
 * the final answer, stdin must be closed or codex waits for it, and `resume` has no
 * -s flag (sandbox is set with -c sandbox_mode=...).
 */
const CODEX_CLI_PROMPT = `# Codex CLI (OpenAI)
The OpenAI Codex CLI is installed. When the user asks to use Codex (e.g. a review, a second opinion, or a delegated task), call it through Bash — there is no Codex MCP tool:
- Start: \`codex exec -s read-only --skip-git-repo-check "<task>" < /dev/null 2>/dev/null\` from the project directory. Keep \`< /dev/null\`, otherwise codex waits for stdin.
- stdout is only Codex's final answer; progress logs, errors and the session id go to stderr. If stdout is empty or the exit code is non-zero, rerun without \`2>/dev/null\` to see the error.
- Sandbox: read-only by default. Use \`-s workspace-write\` only when the user wants Codex to edit files, then check its changes with \`git diff\`. Never use --dangerously-bypass-approvals-and-sandbox.
- Follow-up in the same Codex session: \`codex exec resume --last --skip-git-repo-check "<follow-up>" < /dev/null 2>/dev/null\` from the same directory. resume has no -s flag; add \`-c sandbox_mode="workspace-write"\` if the follow-up must edit files.
- Codex cannot see this conversation: put the goal, relevant files and constraints in the prompt.
- Codex can take minutes: set the Bash timeout to 600000 and keep tasks small enough to finish within this reply.`;

const CODEX_ENABLED_KEY = 'codexIntegrationEnabled';

function isCodexIntegrationEnabled(): boolean {
    return vscode.workspace.getConfiguration('claudeCodeChatUI').get<boolean>(CODEX_ENABLED_KEY, false);
}

/**
 * Locate the Codex CLI on PATH (npm global install: codex.cmd on Windows).
 * Checked every turn so installing or removing Codex takes effect without a reload.
 * @returns Full path of the executable, or undefined when not found
 */
function findCodexCli(envPath: string | undefined): string | undefined {
    const names = process.platform === 'win32' ? ['codex.cmd', 'codex.exe'] : ['codex'];
    for (const dir of (envPath || '').split(path.delimiter).filter(Boolean)) {
        for (const name of names) {
            const candidate = path.join(dir, name);
            if (fs.existsSync(candidate)) {
                return candidate;
            }
        }
    }
    return undefined;
}

/**
 * Nudge toward a visible checklist. Newer models (Opus 5.5 etc.) rarely call the
 * task-tracking tools on their own even when enabled, so the UI checklist never
 * appears. Wording follows whichever tool family the session actually gets
 * (see the CLAUDE_CODE_ENABLE_TODO_TOOLS / CLAUDE_CODE_ENABLE_TASKS injection).
 * Returns an empty string when the user has turned the tools off.
 */
function buildTaskTrackingPrompt(env: NodeJS.ProcessEnv): string {
    const isOff = (value: string | undefined) => /^(0|false)$/i.test((value || '').trim());
    if (isOff(env.CLAUDE_CODE_ENABLE_TODO_TOOLS ?? '1')) {
        return '';
    }
    const howTo = isOff(env.CLAUDE_CODE_ENABLE_TASKS ?? '0')
        ? 'create a TodoWrite checklist first and keep it updated as you work (one item in_progress at a time)'
        : 'add each step with TaskCreate first and mark progress with TaskUpdate as you work (one item in_progress at a time)';
    return `# Task Tracking
- For tasks with 3 or more distinct steps, ${howTo}. Skip it for simple questions or single-step work.`;
}

export interface ProcessOptions {
    message: string;
    cwd: string;
    sessionId?: string;
    model: string;
    // Per-model effort from the Config panel; undefined = Auto (no --effort flag)
    effort?: EffortLevel;
    windowsEnvironmentInfo?: string;
    customInstructions?: string;
    resumeFrom?: string;
    imagesInMessage?: string[];
    // Note: planMode and thinkingMode are handled through message prefixes
    // thinkingIntensity is also no longer needed here
}

export interface ProcessCallbacks {
    onData: (data: any) => void;
    onError: (error: string) => void;
    onClose: (code: number | null) => void;
}

export class ClaudeProcessService {
    private _currentProcess: cp.ChildProcess | undefined;
    // Guards against concurrent startProcess() calls (e.g. double-click on Send)
    private _isStarting: boolean = false;

    constructor(
        private _windowsCompatibility: WindowsCompatibility,
        private _configurationManager: ConfigurationManagerFacade,
        private _conversationManager: ConversationManager
    ) {}

    /**
     * Check if a process is currently running
     */
    public isProcessRunning(): boolean {
        return this._currentProcess !== undefined;
    }

    /**
     * Get the current process
     */
    public getCurrentProcess(): cp.ChildProcess | undefined {
        return this._currentProcess;
    }

    /**
     * Codex toggle state for the settings panel. Uses the same PATH as the CLI
     * spawn, so "found" here means the prompt will really be injected.
     */
    public async getCodexIntegrationStatus(): Promise<{ enabled: boolean; cliPath: string }> {
        const execEnvironment = await this._windowsCompatibility.getExecutionEnvironment();
        const cliPath = findCodexCli(execEnvironment.spawnOptions.env?.PATH ?? process.env.PATH) || '';
        return { enabled: isCodexIntegrationEnabled(), cliPath };
    }

    public async setCodexIntegrationEnabled(enabled: boolean): Promise<void> {
        await vscode.workspace.getConfiguration('claudeCodeChatUI')
            .update(CODEX_ENABLED_KEY, enabled, vscode.ConfigurationTarget.Global);
        debugLog('ClaudeProcessService', `Codex integration ${enabled ? 'enabled' : 'disabled'}`);
    }

    /**
     * Start a new Claude process
     */
    public async startProcess(options: ProcessOptions, callbacks: ProcessCallbacks): Promise<void> {
        if (this._currentProcess) {
            throw new Error('A Claude process is already running');
        }
        if (this._isStarting) {
            throw new Error('A Claude process is already starting');
        }

        this._isStarting = true;
        // Temp MCP config written for this turn; deleted once this CLI process exits
        let mcpConfigPath: string | null = null;
        let handlersAttached = false;
        try {
        const prepared = await this._prepareProcessExecution(options);
        const { execEnvironment, args } = prepared;
        mcpConfigPath = prepared.mcpConfigPath;
        
        if (!execEnvironment.claudeExecutablePath) {
            throw new Error('Claude executable path could not be determined');
        }

        // Fix Windows path issue when using Git Bash
        const fixedCwd = this._windowsCompatibility.fixWindowsPath(options.cwd, execEnvironment.spawnOptions);
        
        // Set the working directory in spawn options
        execEnvironment.spawnOptions.cwd = fixedCwd;
        
        // Spawn the process
        debugLog('ClaudeProcessService', 'Spawning Claude', {
            executable: execEnvironment.claudeExecutablePath,
            args: args,
            cwd: fixedCwd,
            shell: execEnvironment.spawnOptions.shell,
            argsLength: args.length,
            argsDetails: args.map((arg, i) => `[${i}]: "${arg}"`)
        });

        // ==================== DIAGNOSTIC: env handed to Claude CLI ====================
        // Claude CLI inherits this env. Whether the MCP subprocess spawned by Claude CLI
        // further inherits it depends on Claude CLI's internal implementation. If critical
        // system vars (APPDATA/USERPROFILE/HOME/PATH) are missing here, google-auth will
        // fail inside Gemini-mcp even when mcp-config.json env is correct.
        try {
            const env = (execEnvironment.spawnOptions.env || process.env) as Record<string, string | undefined>;
            const keysOfInterest = [
                'APPDATA', 'USERPROFILE', 'HOME', 'PATH',
                'HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY',
                'GOOGLE_APPLICATION_CREDENTIALS', 'GOOGLE_GENAI_USE_VERTEXAI', 'GOOGLE_CLOUD_PROJECT',
                'GEMINI_API_KEY', 'ANTHROPIC_API_KEY',
                'CLAUDE_CODE_ENABLE_TODO_TOOLS', 'CLAUDE_CODE_ENABLE_TASKS',
                'CLAUDE_CODE_AUTO_COMPACT_WINDOW',
                // Compute mode (Max / Enhance Subagents) is applied through these
                'ANTHROPIC_DEFAULT_HAIKU_MODEL',
                'CLAUDE_CODE_SUBAGENT_MODEL', 'CLAUDE_CODE_SUBAGENT_MODEL_FORCE',
            ];
            const summary: Record<string, string> = {};
            // Windows env names are case-insensitive (PATH is usually stored as "Path"),
            // so look keys up case-insensitively to avoid false "(missing)" reports
            const envKeyByLower = new Map(Object.keys(env).map(key => [key.toLowerCase(), key]));
            for (const k of keysOfInterest) {
                const actualKey = process.platform === 'win32' ? (envKeyByLower.get(k.toLowerCase()) ?? k) : k;
                const v = env[actualKey];
                if (v === undefined) {
                    summary[k] = '(missing)';
                } else if (/key|token|secret|credential|password/i.test(k)) {
                    summary[k] = `<set len=${v.length}>`;
                } else {
                    summary[k] = v.length > 80 ? v.slice(0, 77) + '...' : v;
                }
            }
            debugLog('ClaudeProcessService:env-probe',
                `Env handed to Claude CLI (total keys: ${Object.keys(env).length})`, summary);
        } catch (e) {
            debugError('ClaudeProcessService:env-probe', 'Failed to dump env', e);
        }

        const spawnOptions = { ...execEnvironment.spawnOptions, cwd: fixedCwd };
        if (process.platform === 'win32' && spawnOptions.shell) {
            // With shell: true, Node joins file + args into one cmd.exe line without escaping
            // (and warns DEP0190). Build the line ourselves with every part quoted as needed,
            // so paths with spaces (executable or args) survive and no warning is emitted.
            const commandLine = [execEnvironment.claudeExecutablePath, ...args]
                .map(ClaudeProcessService._quoteForCmd)
                .join(' ');
            this._currentProcess = cp.spawn(commandLine, spawnOptions);
        } else {
            this._currentProcess = cp.spawn(execEnvironment.claudeExecutablePath, args, spawnOptions);
        }

        // Send JSON-formatted user message to stdin
        if (this._currentProcess.stdin) {
            // Build user message in stream-json format
            const userMessage = this._buildUserMessage(options.message, options.imagesInMessage);
            const jsonMessage = JSON.stringify(userMessage);
            debugLog('ClaudeProcessService', `Sending JSON message to stdin: ${jsonMessage.substring(0, 200)}...`);
            this._currentProcess.stdin.write(jsonMessage + '\n');
            // Per-turn process model ("single message input"): closing stdin here makes the
            // CLI exit after this turn; the next turn spawns a new process with --resume.
            // Known consequences (CLI 2.1.280, see docs headless.md / streaming-vs-single-mode.md):
            // - background Bash tasks (e.g. dev servers) are killed ~5s after the final result
            // - no mid-turn user input, no soft interrupt (stop = taskkill), no /loop or Channels
            // Keeping stdin open (streaming input mode) would lift these but needs a lifecycle
            // rewrite; deferred, tracked in specs/updatePRDv4.md.
            this._currentProcess.stdin.end();
        }
        
        // Set up event handlers
        this._setupProcessHandlers(this._currentProcess, callbacks, mcpConfigPath);
        handlersAttached = true;
        } catch (error) {
            // The close handler never got attached, so clean up the config dir here
            if (!handlersAttached) {
                this._configurationManager.removeMcpConfigDir(mcpConfigPath);
            }
            throw error;
        } finally {
            // Always clear the starting flag, whether spawn succeeded or threw
            this._isStarting = false;
        }
    }

    /**
     * Stop the current Claude process
     */
    public async stopProcess(): Promise<void> {
        if (!this._currentProcess) {
            return;
        }

        const processToKill = this._currentProcess;
        const pid = processToKill.pid;
        
        // Clear the reference immediately to prevent race conditions
        this._currentProcess = undefined;

        if (pid) {
            try {
                await this._windowsCompatibility.killProcess(pid);
            } catch (error) {
                debugError('ClaudeProcessService', 'Error killing Claude process', error);
                // Try to kill directly as fallback
                try {
                    processToKill.kill('SIGTERM');
                } catch (killError) {
                    debugError('ClaudeProcessService', 'Fallback kill failed', killError);
                }
            }
        }
    }

    /**
     * Prepare execution environment and arguments
     */
    private async _prepareProcessExecution(options: ProcessOptions): Promise<{
        execEnvironment: ExecutionEnvironment;
        args: string[];
        mcpConfigPath: string | null;
    }> {
        // Get execution environment
        const execEnvironment = await this._windowsCompatibility.getExecutionEnvironment();

        // Build MCP configuration if enabled
        const { configPath: mcpConfigPath, secretEnv: mcpSecretEnv } = await this._configurationManager.buildMcpConfig();

        // Build command arguments
        const args = await this._buildCommandArgs(options, mcpConfigPath, execEnvironment.spawnOptions.env?.PATH);

        // Merge MCP environment variables if needed
        const mcpStatus = this._configurationManager.getMcpStatus();
        if (mcpStatus.servers) {
            mcpStatus.servers.forEach((server: any) => {
                if (server.env && typeof server.env === 'object') {
                    execEnvironment.spawnOptions.env = { 
                        ...execEnvironment.spawnOptions.env, 
                        ...server.env 
                    };
                }
            });
        }

        // Real values for the ${CHATUI_SECRET_*} placeholders in the MCP config file.
        // Only this child process gets them; the CLI expands the placeholders when
        // it starts the MCP servers (verified on CLI 2.1.280, multi-line JSON included).
        if (Object.keys(mcpSecretEnv).length > 0) {
            execEnvironment.spawnOptions.env = {
                ...(execEnvironment.spawnOptions.env || process.env),
                ...mcpSecretEnv
            };
            debugLog('ClaudeProcessService', 'Injected MCP secret env vars', {
                names: Object.keys(mcpSecretEnv)
            });
        }

        // Inject auto-compact window (process-level, never written to user's settings.json).
        // CLI semantics: effective window = Math.min(model window, this value) — it can only
        // shrink the window, never grow it. Combined with the "[1m]" model suffix this yields
        // the configured effective window (e.g. min(1M, 400K) = 400K, compact at ~367K).
        // For 200K models a value >= 200K is naturally clamped by the CLI; no branching needed.
        const contextWindowTokens = this._configurationManager.getContextWindowTokens();
        execEnvironment.spawnOptions.env = {
            ...execEnvironment.spawnOptions.env,
            CLAUDE_CODE_AUTO_COMPACT_WINDOW: String(contextWindowTokens)
        };
        debugLog('ClaudeProcessService', 'Injected CLAUDE_CODE_AUTO_COMPACT_WINDOW', {
            contextWindowTokens: contextWindowTokens
        });

        // Task-tracking tools: since CLI 2.1.233 they are omitted on newer models
        // (Opus 4.8+, Sonnet 5, Fable 5+), so the todo checklist never shows up.
        // CLAUDE_CODE_ENABLE_TODO_TOOLS=1 brings them back on every model, and
        // CLAUDE_CODE_ENABLE_TASKS=0 picks the TodoWrite variant (full list per call)
        // that the UI renders as a checklist, instead of TaskCreate/TaskUpdate.
        // Values already present in the inherited environment win.
        const inheritedEnv = execEnvironment.spawnOptions.env || {};
        execEnvironment.spawnOptions.env = {
            ...inheritedEnv,
            CLAUDE_CODE_ENABLE_TODO_TOOLS: inheritedEnv.CLAUDE_CODE_ENABLE_TODO_TOOLS ?? '1',
            CLAUDE_CODE_ENABLE_TASKS: inheritedEnv.CLAUDE_CODE_ENABLE_TASKS ?? '0'
        };

        // Add API configuration to environment variables if custom API is enabled
        // Note: Only pass env vars for official 'claude' command
        // Third-party CLIs (e.g., 'xxxxclaude') have their own auth mechanism and don't use these env vars
        const apiConfig = this._configurationManager.getApiConfig();
        const cliCommand = apiConfig.cliCommand || 'claude';
        const isOfficialClaude = cliCommand === 'claude';

        // Read API key from SecretStorage (the key field in apiConfig is always empty after migration)
        const secretApiKey = await SecretService.getInstance().getAnthropicApiKey();
        const effectiveApiKey = secretApiKey || '';

        if (apiConfig.useCustomAPI && effectiveApiKey && apiConfig.baseUrl && isOfficialClaude) {
            // Only pass API env vars for official claude CLI
            execEnvironment.spawnOptions.env = {
                ...execEnvironment.spawnOptions.env,
                ANTHROPIC_API_KEY: effectiveApiKey,
                ANTHROPIC_BASE_URL: apiConfig.baseUrl
            };
            debugLog('ClaudeProcessService', 'Using custom API with official claude', {
                baseUrl: apiConfig.baseUrl,
                hasKey: !!effectiveApiKey
            });
        } else if (apiConfig.useCustomAPI && !isOfficialClaude) {
            // Third-party CLI (e.g., xxxxclaude) - don't pass API env vars
            // These CLIs have their own authentication mechanism
            debugLog('ClaudeProcessService', 'Using third-party CLI', {
                cliCommand: cliCommand,
                note: 'API env vars not passed - CLI has its own auth'
            });
        }

        return { execEnvironment, args, mcpConfigPath };
    }

    /**
     * Build command arguments for Claude CLI
     */
    /**
     * @param envPath PATH the CLI will run with, used to detect the Codex CLI
     */
    private async _buildCommandArgs(options: ProcessOptions, mcpConfigPath: string | null, envPath?: string): Promise<string[]> {
        const args: string[] = [];

        // Add base arguments
        // --input-format=stream-json: Enable JSON input format, consistent with output-format
        // --dangerously-skip-permissions: Auto-approve all permissions
        args.push(
            '-p',
            '--output-format', 'stream-json',
            '--input-format', 'stream-json',
            '--verbose',
            '--dangerously-skip-permissions'
        );

        // Add MCP config if available
        if (mcpConfigPath) {
            args.push('--mcp-config', mcpConfigPath);
        }

        // Add session ID or resume
        if (options.resumeFrom) {
            args.push('--resume', options.resumeFrom);
        } else if (options.sessionId) {
            args.push('--resume', options.sessionId);
        }

        // Add model if not default
        if (options.model && options.model !== 'default' && VALID_MODELS.includes(options.model as ValidModel)) {
            // Inject "[1m]" suffix for 1M-context models: CLI 2.1.85 treats any
            // model ID with this suffix as a 1M-token window (strips it and adds
            // the 1M beta header before calling the API). 200K models (haiku etc.)
            // must NOT get the suffix. Verified by P1/P3 probes (scripts/probe-autocompact.js).
            const modelArg = isOneMillionContextModel(options.model)
                ? `${options.model}[1m]`
                : options.model;
            args.push('--model', modelArg);
            debugLog('ClaudeProcessService', 'Model argument for CLI', {
                requestedModel: options.model,
                finalModelArg: modelArg,
                oneMillionContext: modelArg !== options.model
            });
        }

        // Effort is re-sent every turn: each turn spawns a new CLI and --effort does not persist.
        // Re-check support here so a stale saved level never reaches a model that rejects it.
        if (options.effort && isEffortLevelSupported(options.model, options.effort)) {
            args.push('--effort', options.effort);
            // CLAUDE_CODE_EFFORT_LEVEL beats --effort, even from a settings.json `env` block
            // (verified on CLI 2.1.280: --effort low still sent "high"). A --settings file that
            // sets it to "" neutralizes it and keeps the normal precedence, so skill/subagent
            // frontmatter effort still applies. Only done for an explicit level: Auto keeps
            // the user's own CLI setting.
            const override = ModelPreferencesManager.detectEffortEnvOverride(options.cwd);
            const resetFile = ClaudeProcessService._writeEffortEnvResetFile();
            if (resetFile) {
                args.push('--settings', resetFile);
            }
            debugLog('ClaudeProcessService', 'Effort argument for CLI', {
                model: options.model,
                effort: options.effort,
                clearedEnvOverride: override ? `${override.value} (${override.source})` : 'none',
                settingsFile: resetFile || 'not written'
            });
        }

        // Note: Plan mode and thinking mode are now handled through message prefixes,
        // not through CLI arguments. The actual prompts are added in extension.ts

        // Add custom instructions
        if (options.customInstructions) {
            args.push('--custom-instructions');
            args.push(options.customInstructions);
        }

        // Always inject headless runtime constraints, and append MCP system
        // prompts when MCP is configured.
        let appendSystemPrompt = HEADLESS_RUNTIME_CONSTRAINTS_PROMPT;
        const taskTrackingPrompt = buildTaskTrackingPrompt(process.env);
        if (taskTrackingPrompt) {
            appendSystemPrompt += '\n\n' + taskTrackingPrompt;
        }

        // Codex prompt: only when the user turned it on AND the CLI can actually be found
        if (isCodexIntegrationEnabled()) {
            const codexPath = findCodexCli(envPath ?? process.env.PATH);
            if (codexPath) {
                appendSystemPrompt += '\n\n' + CODEX_CLI_PROMPT;
            }
            debugLog('ClaudeProcessService', 'Codex integration', { codexPath: codexPath || 'not found' });
        }

        const mcpStatus = this._configurationManager.getMcpStatus();
        debugLog('ClaudeProcessService', 'MCP Status', {
            status: mcpStatus.status,
            serverCount: mcpStatus.servers?.length || 0,
            serverNames: mcpStatus.servers?.map((s: any) => s.name) || []
        });

        if (mcpStatus.status === 'configured' && mcpStatus.servers && mcpStatus.servers.length > 0) {
            const mcpPrompts = getMcpSystemPrompts(mcpStatus.servers);
            if (mcpPrompts && mcpPrompts.trim()) {
                debugLog('ClaudeProcessService', 'MCP prompts content', {
                    length: mcpPrompts.length,
                    hasNewlines: mcpPrompts.includes('\n'),
                    preview: mcpPrompts.substring(0, 100) + '...'
                });
                appendSystemPrompt += '\n\n' + mcpPrompts.trim();
            }
        }

        if (process.platform === 'win32') {
            // Windows spawns claude.cmd with shell: true, and Node concatenates args into one
            // cmd.exe line without escaping: a multi-line prompt is cut at the first newline and
            // split into words (verified: only "#" arrived, the rest was silently dropped).
            // Passing the text through a file avoids command-line quoting entirely.
            const promptFile = ClaudeProcessService._writeAppendSystemPromptFile(appendSystemPrompt);
            if (promptFile) {
                args.push('--append-system-prompt-file', promptFile);
            }
        } else {
            // Mac uses shell: false, so multi-line arguments can be passed directly
            args.push('--append-system-prompt');
            args.push(appendSystemPrompt);
        }

        // Note: The message is not added to args anymore - it will be sent via stdin

        return args;
    }

    /**
     * Write the appended system prompt to a content-addressed file under the OS temp dir.
     * Same content -> same file name, so concurrent windows never overwrite each other's
     * prompt and the number of files stays bounded by the number of distinct prompts.
     * @returns The file path, or undefined if writing failed (prompt is skipped)
     */
    private static _writeAppendSystemPromptFile(content: string): string | undefined {
        try {
            const dir = path.join(os.tmpdir(), 'claude-chatui');
            fs.mkdirSync(dir, { recursive: true });
            const hash = crypto.createHash('sha1').update(content).digest('hex').slice(0, 12);
            const filePath = path.join(dir, `append-system-prompt-${hash}.md`);
            if (!fs.existsSync(filePath)) {
                fs.writeFileSync(filePath, content, 'utf8');
            }
            debugLog('ClaudeProcessService', 'Append system prompt file ready', {
                filePath,
                length: content.length
            });
            return filePath;
        } catch (error) {
            debugError('ClaudeProcessService', 'Failed to write append system prompt file', error);
            return undefined;
        }
    }

    /**
     * Write the settings file that clears CLAUDE_CODE_EFFORT_LEVEL for one CLI run.
     * The content is constant, so every window shares one file. A file path is used
     * instead of inline JSON because cmd.exe would mangle the quotes (see Gotcha #11).
     * @returns The file path, or undefined if writing failed (--settings is skipped)
     */
    private static _writeEffortEnvResetFile(): string | undefined {
        try {
            const dir = path.join(os.tmpdir(), 'claude-chatui');
            fs.mkdirSync(dir, { recursive: true });
            const filePath = path.join(dir, 'effort-env-reset.json');
            const content = JSON.stringify({ env: { CLAUDE_CODE_EFFORT_LEVEL: '' } });
            if (!fs.existsSync(filePath) || fs.readFileSync(filePath, 'utf8') !== content) {
                fs.writeFileSync(filePath, content, 'utf8');
            }
            return filePath;
        } catch (error) {
            debugError('ClaudeProcessService', 'Failed to write effort env reset file', error);
            return undefined;
        }
    }

    /**
     * Quote an argument for the cmd.exe line Node builds when spawning with shell: true.
     * Node joins args with spaces and no escaping, so a path containing spaces
     * (e.g. C:\Users\John Smith\...) would otherwise be split into several args.
     */
    private static _quoteForCmd(arg: string): string {
        if (/[\s&|<>^()]/.test(arg) && !arg.includes('"')) {
            return `"${arg}"`;
        }
        return arg;
    }

    /**
     * Build user message JSON
     * Convert user input to Claude CLI stream-json format
     * @param text Text content
     * @param images Image array (Base64 encoded, optional)
     */
    private _buildUserMessage(text: string, images?: string[]): object {
        // Build message content array, starting with text
        const content: any[] = [{ type: 'text', text }];

        // Add images if provided
        if (images && images.length > 0) {
            images.forEach(imageData => {
                content.push({
                    type: 'image',
                    source: {
                        type: 'base64',
                        media_type: this._detectImageMimeType(imageData),
                        data: imageData
                    }
                });
            });
        }

        // Return user message object in stream-json format
        return {
            type: 'user',
            message: {
                role: 'user',
                content
            }
        };
    }

    /**
     * Set up process event handlers
     */
    private _setupProcessHandlers(process: cp.ChildProcess, callbacks: ProcessCallbacks, mcpConfigPath: string | null): void {
        let stdoutBuffer = '';
        let stderrBuffer = '';

        // Handle stdout data
        process.stdout?.on('data', (data: Buffer) => {
            const chunk = data.toString();
            stdoutBuffer += chunk;
            
            // Process complete JSON objects from the buffer
            const lines = stdoutBuffer.split('\n');
            stdoutBuffer = lines.pop() || ''; // Keep incomplete line in buffer
            
            for (const line of lines) {
                if (line.trim()) {
                    try {
                        const jsonData = JSON.parse(line);
                        callbacks.onData(jsonData);
                    } catch (error) {
                        // Not JSON, might be plain text output
                        callbacks.onData({ type: 'text', data: line });
                    }
                }
            }
        });

        // Handle stderr data
        process.stderr?.on('data', (data: Buffer) => {
            stderrBuffer += data.toString();
            const lines = stderrBuffer.split('\n');
            stderrBuffer = lines.pop() || '';
            
            for (const line of lines) {
                if (line.trim()) {
                    callbacks.onError(line);
                }
            }
        });

        // Handle process close
        process.on('close', (code: number | null) => {
            // Process any remaining buffered data
            if (stdoutBuffer.trim()) {
                try {
                    const jsonData = JSON.parse(stdoutBuffer);
                    callbacks.onData(jsonData);
                } catch (error) {
                    callbacks.onData({ type: 'text', data: stdoutBuffer });
                }
            }
            
            if (stderrBuffer.trim()) {
                callbacks.onError(stderrBuffer);
            }

            // The CLI reads --mcp-config only at startup, so this turn's file is no longer needed
            this._configurationManager.removeMcpConfigDir(mcpConfigPath);

            // Clear process reference
            if (this._currentProcess === process) {
                this._currentProcess = undefined;
            }

            callbacks.onClose(code);
        });

        // Handle process error
        process.on('error', (error: Error) => {
            debugError('ClaudeProcessService', 'Claude process error', error);
            callbacks.onError(`Process error: ${error.message}`);

            // Clear process reference
            if (this._currentProcess === process) {
                this._currentProcess = undefined;
            }

        });
    }

    /**
     * Clean up resources (called when VS Code closes or extension deactivates)
     * Ensure Claude CLI process is properly terminated to prevent orphan processes
     */
    public dispose(): void {
        if (this._currentProcess) {
            const pid = this._currentProcess.pid;
            debugLog('ClaudeProcessService', 'Disposing: killing Claude process tree on extension deactivation');
            if (pid) {
                // Fire-and-forget: send taskkill to kill entire process tree
                // Don't await - dispose must be synchronous for VS Code lifecycle
                this._windowsCompatibility.killProcess(pid).catch(error => {
                    debugError('ClaudeProcessService', 'Error killing process tree during dispose', error);
                });
            }
            try {
                this._currentProcess.kill(); // Also send SIGTERM as fallback
            } catch (error) {
                // Process may already be dead
            }
            this._currentProcess = undefined;
        }
    }


    /**
     * Clean up Claude CLI temporary files (tmpclaude-*-cwd)
     * These files are created by Claude CLI during execution and may be left behind
     * Uses vscode.workspace.findFiles for fast recursive search (powered by Ripgrep)
     * @param workspacePath The workspace directory to clean (used for single-dir cleanup)
     */
    public static cleanupTempFiles(workspacePath: string): void {
        // First, clean the root directory synchronously (fast path)
        ClaudeProcessService.cleanupTempFilesInDir(workspacePath);

        // Then, trigger async recursive cleanup for subdirectories
        ClaudeProcessService.cleanupTempFilesRecursive();
    }

    /**
     * Clean temp files in a specific directory (synchronous, for known paths)
     */
    private static cleanupTempFilesInDir(dirPath: string): void {
        try {
            const files = fs.readdirSync(dirPath);
            const tempFileRegex = /^tmpclaude-[a-f0-9]+-cwd$/;
            const tempFiles = files.filter(f => tempFileRegex.test(f));

            if (tempFiles.length > 0) {
                debugLog('ClaudeProcessService', `Cleaning up ${tempFiles.length} Claude temp file(s) in ${dirPath}`, {
                    files: tempFiles
                });

                for (const file of tempFiles) {
                    try {
                        const filePath = path.join(dirPath, file);
                        fs.unlinkSync(filePath);
                        debugLog('ClaudeProcessService', `Deleted temp file: ${file}`);
                    } catch (err) {
                        debugError('ClaudeProcessService', `Failed to delete temp file: ${file}`, err);
                    }
                }
            }
        } catch (error) {
            debugError('ClaudeProcessService', `Error during temp file cleanup in ${dirPath}`, error);
        }
    }

    /**
     * Recursively clean temp files using VS Code's findFiles API (async, fast)
     * Uses Ripgrep under the hood, automatically excludes node_modules
     */
    public static async cleanupTempFilesRecursive(): Promise<void> {
        try {
            // Use VS Code's findFiles API - it's fast (Ripgrep) and respects .gitignore
            const pattern = '**/tmpclaude-*-cwd';
            const exclude = '**/node_modules/**';

            const files = await vscode.workspace.findFiles(pattern, exclude);

            if (files.length === 0) {
                return;
            }

            debugLog('ClaudeProcessService', `Found ${files.length} Claude temp file(s) recursively`, {
                files: files.map(f => f.fsPath)
            });

            const tempFileRegex = /^tmpclaude-[a-f0-9]+-cwd$/;

            // Delete files concurrently
            await Promise.all(files.map(async (uri) => {
                try {
                    // Double-check filename with regex for safety
                    const fileName = path.basename(uri.fsPath);
                    if (tempFileRegex.test(fileName)) {
                        await vscode.workspace.fs.delete(uri, { useTrash: false });
                        debugLog('ClaudeProcessService', `Deleted temp file (recursive): ${uri.fsPath}`);
                    }
                } catch (err) {
                    debugError('ClaudeProcessService', `Failed to delete temp file: ${uri.fsPath}`, err);
                }
            }));

            debugLog('ClaudeProcessService', `Cleaned up ${files.length} temp file(s) recursively`);
        } catch (error) {
            // vscode.workspace.fs rejects with "Canceled" when the extension host is shutting down
            if ((error as any)?.name === 'Canceled') {
                return;
            }
            debugError('ClaudeProcessService', 'Error during recursive temp file cleanup', error);
        }
    }

    /**
     * Detect image MIME type from base64 magic bytes.
     * Falls back to image/png if unrecognized.
     */
    private _detectImageMimeType(base64Data: string): string {
        // First 16 chars of base64 encode the first 12 bytes — enough for magic bytes
        const header = base64Data.substring(0, 16);

        if (header.startsWith('/9j/')) {
            return 'image/jpeg';
        }
        if (header.startsWith('R0lGOD')) {
            return 'image/gif';
        }
        if (header.startsWith('UklGR')) {
            return 'image/webp';
        }
        // iVBORw0KGgo = PNG magic bytes in base64
        // Default to PNG for unrecognized formats (most common in clipboard paste)
        return 'image/png';
    }
}
