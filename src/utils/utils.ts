/**
 * Utility functions for Claude Code Chat VS Code Extension
 */

import * as cp from 'child_process';
import * as util from 'util';
import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import { TOOL_STATUS_MAP, DEFAULT_TOOL_STATUS, READ_TOOL_DEFAULTS, FILE_SIZE_LIMITS } from './constants';
import { getNpmPrefix } from './npmFinder';
import { debugLog, debugError } from '../services/DebugLogger';

const exec = util.promisify(cp.exec);

/**
 * Resolves the npm global installation prefix
 * This is used to find the location of globally installed npm packages
 * Uses smart npm finder to resolve VS Code environment variable issues
 */
export async function resolveNpmPrefix(): Promise<string | undefined> {
    const prefix = await getNpmPrefix();

    if (!prefix) {
        debugError('utils', 'Could not get npm prefix');
        // Mac: npm is not required (official installation method doesn't depend on npm)
        // Windows: npm is also not required (native installer doesn't depend on npm)
        // Only log warning, don't show error popup
        console.warn('[Claude Code] npm not found - this is OK if Claude CLI was installed via official installer');
        return undefined;
    }

    debugLog('utils', `npm prefix found at: ${prefix}`);
    return prefix;
}

/**
 * Gets human-readable status text for a tool
 * @param toolName The name of the tool being executed
 * @returns Human-readable status text
 */
export function getToolStatusText(toolName: string): string {
    // Direct match first
    if (TOOL_STATUS_MAP[toolName]) {
        return TOOL_STATUS_MAP[toolName];
    }
    
    // Handle MCP tools dynamically
    if (toolName && toolName.startsWith('mcp__')) {
        const parts = toolName.split('__');
        if (parts.length >= 3) {
            const serverName = parts[1];
            const toolAction = parts[2];
            
            // Generate human-readable status for MCP tools
            if (toolAction.includes('sequentialthinking')) return '🧠 Analyzing with sequential thinking';
            if (toolAction.includes('thinking')) return '🧠 Analyzing with enhanced reasoning';
            if (serverName === 'context7' && toolAction.includes('search')) return '📚 Searching documentation via Context7';
            if (serverName === 'context7' && toolAction.includes('get_context')) return '📋 Fetching context via Context7';
            if (toolAction.includes('search')) return `🔍 Searching via ${serverName}`;
            if (toolAction.includes('read')) return `📖 Reading via ${serverName}`;
            if (toolAction.includes('write')) return `✍️ Writing via ${serverName}`;
            if (toolAction.includes('query')) return `🔎 Querying ${serverName}`;
            
            // Default MCP status with emoji
            return `⚙️ Processing with ${serverName}`;
        }
    }
    
    return DEFAULT_TOOL_STATUS;
}

/**
 * Optimizes tool inputs for Windows compatibility and prevents errors
 * @param toolName The name of the tool
 * @param input The original tool input
 * @param onMessage Optional callback to send messages to the UI
 * @returns Optimized tool input
 */
export function optimizeToolInput(
    toolName: string, 
    input: any,
    onMessage?: (message: { type: string, message?: string, data?: any }) => void
): any {
    // Return a copy of the input to avoid modifying the original
    const optimizedInput = { ...input };

    // Optimize based on tool name
    switch (toolName) {
        case 'Read':
            // ALWAYS enforce both offset and limit to prevent large file errors
            const hadOffset = optimizedInput.offset !== undefined;
            const hadLimit = optimizedInput.limit !== undefined;
            
            // Always set offset if not specified
            if (!hadOffset) {
                optimizedInput.offset = READ_TOOL_DEFAULTS.DEFAULT_OFFSET;
            }
            
            // Always set limit if not specified
            if (!hadLimit) {
                // Use a conservative limit to avoid token issues
                // This accounts for potentially long lines (e.g., minified code)
                optimizedInput.limit = READ_TOOL_DEFAULTS.CONSERVATIVE_LIMIT;
            }
            
            // Check if file path exists and warn about large files
            if (optimizedInput.file_path) {
                try {
                    const filePath = optimizedInput.file_path;
                    if (fs.existsSync(filePath)) {
                        const stats = fs.statSync(filePath);
                        
                        // Warn if file is larger than threshold
                        if (stats.size > FILE_SIZE_LIMITS.WARNING_THRESHOLD) {
                            const fileSizeInMB = stats.size / (1024 * 1024);
                            if (onMessage) {
                                onMessage({
                                    type: 'info',
                                    message: `⚠️ Large file detected (${fileSizeInMB.toFixed(2)}MB). Reading with offset=${optimizedInput.offset}, limit=${optimizedInput.limit}. Claude may need to read in chunks.`
                                });
                            }
                        }
                    }
                } catch (error) {
                    // Ignore errors, let Claude handle file not found
                }
            }
            
            // Log what was added
            if (!hadOffset && !hadLimit) {
                debugLog('ReadTool', `Enforced offset=${READ_TOOL_DEFAULTS.DEFAULT_OFFSET} and limit=${READ_TOOL_DEFAULTS.CONSERVATIVE_LIMIT} for file "${optimizedInput.file_path}"`);
            } else if (!hadOffset) {
                debugLog('ReadTool', `Added missing offset=${READ_TOOL_DEFAULTS.DEFAULT_OFFSET} (limit=${optimizedInput.limit}) for file "${optimizedInput.file_path}"`);
            } else if (!hadLimit) {
                debugLog('ReadTool', `Added missing limit=${READ_TOOL_DEFAULTS.CONSERVATIVE_LIMIT} (offset=${optimizedInput.offset}) for file "${optimizedInput.file_path}"`);
            }

            // Always log the final parameters for debugging
            debugLog('ReadTool', `Parameters: file="${optimizedInput.file_path}", offset=${optimizedInput.offset}, limit=${optimizedInput.limit}`);
            break;

        case 'Bash':
            // Fix Windows-specific issues but preserve command semantics
            if (optimizedInput.command && process.platform === 'win32') {
                const originalCommand = optimizedInput.command;
                
                // Instead of replacing &&, wrap the command to ensure proper execution
                // This preserves the original semantics while working around Windows issues
                if (originalCommand.includes('&&')) {
                    // Use bash -c to ensure proper shell execution with && support
                    optimizedInput.command = `bash -c "${originalCommand.replace(/"/g, '\\"')}"`;
                    debugLog('BashTool', `Wrapped command for Windows: "${originalCommand}" -> "${optimizedInput.command}"`);
                    
                    // Send optimization notice to UI
                    if (onMessage) {
                        onMessage({
                            type: 'info',
                            message: `⚙️ Command wrapped for Windows compatibility: Using bash -c to preserve && semantics`
                        });
                    }
                }
            }
            break;

        case 'Grep':
            // v1.0.45 redesigned the Grep tool with new parameters
            // Ensure compatibility by logging parameters for debugging
            debugLog('GrepTool', `Parameters: pattern="${optimizedInput.pattern}", path="${optimizedInput.path || '.'}", include="${optimizedInput.include || ''}", exclude="${optimizedInput.exclude || ''}"`);
            
            // Fix Windows path if provided
            if (optimizedInput.path && process.platform === 'win32') {
                // Convert Windows backslashes to forward slashes for consistency
                optimizedInput.path = optimizedInput.path.replace(/\\/g, '/');
            }
            break;

        // Add more tool-specific optimizations as needed
    }

    return optimizedInput;
}

/**
 * Updates CLAUDE.md file with platform environment information and MCP usage guides
 * @param workspaceFolder The current workspace folder
 * @param mcpServers Optional array of enabled MCP servers
 */
export async function updateClaudeMdWithPlatformInfo(
    workspaceFolder: vscode.WorkspaceFolder | undefined,
    mcpServers?: Array<{ name: string }>
): Promise<void> {
    if (!workspaceFolder) {return;}

    const claudeMdPath = path.join(workspaceFolder.uri.fsPath, 'CLAUDE.md');

    // Platform environment information
    const platformSection = process.platform === 'win32'
        ? `## Development Environment
- OS: Windows ${require('os').release()}
- Shell: Git Bash
- Path format: Windows (use forward slashes in Git Bash)
- File system: Case-insensitive
- Line endings: CRLF (configure Git autocrlf)`
        : process.platform === 'darwin'
        ? `## Development Environment
- OS: macOS ${require('os').release()}
- Shell: ${process.env.SHELL || 'zsh'}
- Path format: Unix
- File system: Case-sensitive (default)
- Line endings: LF`
        : '';

    // Playwright MCP
    const playwrightSection = `## Playwright MCP Guide

File paths:
- Screenshots: \`./CCimages/screenshots/\`
- PDFs: \`./CCimages/pdfs/\`

Browser version fix:
- Error: "Executable doesn't exist at chromium-XXXX" → Version mismatch
- v1.0.12+ uses Playwright 1.57.0, requires chromium-1200 with \`chrome-win64/\` structure
- Quick fix: \`npx playwright@latest install chromium\`
- Manual symlink (if needed): \`cd ~/AppData/Local/ms-playwright && cmd //c "mklink /J chromium-1200 chromium-1181"\``;

    try {
        let content = '';
        let hasPlatformInfo = false;
        let hasPlaywrightInfo = false;

        // Check if CLAUDE.md exists
        if (fs.existsSync(claudeMdPath)) {
            content = fs.readFileSync(claudeMdPath, 'utf8');
            // Check if it already has platform environment info
            hasPlatformInfo = content.includes('Development Environment') &&
                (content.includes('Windows') || content.includes('macOS'));
            // Check if it already has Playwright MCP info
            hasPlaywrightInfo = content.includes('Playwright MCP');
        }

        // Detect which MCP servers are enabled
        const hasPlaywrightServer = mcpServers?.some(s => s.name === 'playwright') ?? false;

        let needsUpdate = false;
        let updatedSections: string[] = [];

        // Add platform information (if not present and platformSection is not empty)
        if (!hasPlatformInfo && platformSection) {
            if (content.length > 0 && !content.endsWith('\n')) {
                content += '\n';
            }
            if (content.length > 0) {
                content += '\n';
            }
            content += platformSection + '\n';
            needsUpdate = true;
            updatedSections.push('Platform info');
        }

        // Add Playwright MCP information (if enabled and not present)
        if (!hasPlaywrightInfo && hasPlaywrightServer) {
            if (content.length > 0 && !content.endsWith('\n')) {
                content += '\n';
            }
            content += '\n' + playwrightSection + '\n';
            needsUpdate = true;
            updatedSections.push('Playwright MCP guide');
        }

        // Only write file when update is needed
        if (needsUpdate) {
            fs.writeFileSync(claudeMdPath, content, 'utf8');
            debugLog('updateClaudeMd', `Successfully updated CLAUDE.md with: ${updatedSections.join(', ')}`);
        }
    } catch (error) {
        debugError('updateClaudeMd', 'Failed to update CLAUDE.md', error);
        // Don't throw - this is not critical
    }
}

export const AGENTS_MD_MARKER_START = '<!-- claude-code-chatui:agy-env:start -->';
export const AGENTS_MD_MARKER_END = '<!-- claude-code-chatui:agy-env:end -->';

export interface AgentsMdBlockOptions {
    platform?: NodeJS.Platform;
    osRelease?: string;
    shell?: string;
    gitBashPath?: string;
    includeClaudeMdHint?: boolean;
    includePlaywrightGuide?: boolean;
    /** Resolved Claude Code project memory directory (`~/.claude/projects/<project>/memory`) */
    sharedMemoryDir?: string;
    /** Number of topic `.md` files currently present in `sharedMemoryDir` */
    sharedMemoryTopicCount?: number;
}

/**
 * Checks whether a CLAUDE.md file imports `@AGENTS.md` outside fenced code blocks
 * and inline backtick code spans (following Claude Code's `@path` import rules).
 */
export function claudeMdImportsAgentsMd(claudeMdContent: string): boolean {
    let inFence = false;
    for (const line of claudeMdContent.split(/\r?\n/)) {
        if (/^\s*```/.test(line)) {
            inFence = !inFence;
            continue;
        }
        if (inFence) {
            continue;
        }
        // Strip inline code spans (`...`) before checking for @AGENTS.md
        const stripped = line.replace(/`[^`]*`/g, '');
        if (/(?:^|\s)@(?:\.\/)?AGENTS\.md(?:\s|$|[.,;:)])/.test(stripped)) {
            return true;
        }
    }
    return false;
}

/**
 * Chooses whether Antigravity-specific managed runtime rules belong in `GEMINI.md`
 * or `AGENTS.md`. Uses `GEMINI.md` whenever `GEMINI.md` already exists or `CLAUDE.md`
 * imports `@AGENTS.md`, preventing Antigravity-only PowerShell 5.1 / timeout rules
 * from leaking into Claude Code.
 */
export function resolveAgyRulesTarget(workspaceRootPath: string): 'GEMINI.md' | 'AGENTS.md' {
    const geminiMdPath = path.join(workspaceRootPath, 'GEMINI.md');
    if (fs.existsSync(geminiMdPath)) {
        return 'GEMINI.md';
    }
    const claudeMdPath = path.join(workspaceRootPath, 'CLAUDE.md');
    if (fs.existsSync(claudeMdPath)) {
        try {
            const claudeContent = fs.readFileSync(claudeMdPath, 'utf8');
            if (claudeMdImportsAgentsMd(claudeContent)) {
                return 'GEMINI.md';
            }
        } catch {
            // Ignore read errors and fall back to AGENTS.md
        }
    }
    return 'AGENTS.md';
}

/**
 * Removes a marker-bounded block from a markdown file while preserving all
 * surrounding user-authored content.
 */
export function stripManagedMarkdownBlock(
    existingContent: string,
    startMarker: string = AGENTS_MD_MARKER_START,
    endMarker: string = AGENTS_MD_MARKER_END
): { content: string; removed: boolean } {
    const startIdx = existingContent.indexOf(startMarker);
    const endIdx = startIdx >= 0 ? existingContent.indexOf(endMarker, startIdx + startMarker.length) : -1;
    if (startIdx < 0 || endIdx < startIdx) {
        return { content: existingContent, removed: false };
    }

    const eol = existingContent.includes('\r\n') ? '\r\n' : '\n';
    const before = existingContent.slice(0, startIdx).replace(/(?:\r?\n)+$/, '');
    const after = existingContent.slice(endIdx + endMarker.length).replace(/^(?:\r?\n)+/, '');

    let nextContent: string;
    if (!before && !after) {
        nextContent = '';
    } else if (!before) {
        nextContent = after;
    } else if (!after) {
        nextContent = before + eol;
    } else {
        nextContent = before + eol + eol + after;
    }

    return { content: nextContent, removed: true };
}

/**
 * Builds the plugin-managed Antigravity runtime rule block (`AGENTS.md` or `GEMINI.md`).
 * Wrapped in HTML comment markers so future updates replace it in-place
 * without touching user-authored content.
 */
export function buildAgentsMdManagedBlock(options: AgentsMdBlockOptions = {}): string {
    const platform = options.platform ?? process.platform;
    const osRelease = options.osRelease ?? require('os').release();
    const shell = options.shell ?? (process.env.SHELL || 'zsh');
    const gitBash = options.gitBashPath;

    const lines: string[] = [
        AGENTS_MD_MARKER_START,
        '## Antigravity Runtime Rules (Managed by Claude Code ChatUI)',
        ''
    ];

    if (platform === 'win32') {
        const bashExample = gitBash
            ? `\`& "${gitBash}" path/to/script.sh\``
            : '`& "C:\\Program Files\\Git\\bin\\bash.exe" path/to/script.sh`';
        lines.push(
            `- **Environment**: Windows ${osRelease} inside Claude Code ChatUI (headless \`agy\` CLI).`,
            '- **Shell**: `run_command` executes in **Windows PowerShell 5.1** (NOT Bash, NOT PowerShell 7). Chain commands with `;` and check `$LASTEXITCODE` / `$?`, read env vars as `$env:NAME`, quote paths containing spaces, and treat the filesystem as case-insensitive.',
            `- **Avoid PowerShell 5.1 quoting hangs**: NEVER pass inline commands containing \`\\"\`, nested quotes, or multiline heredocs (\`<<EOF\` / \`<<PY\`) to \`bash.exe -lc '...'\`, \`ssh\`, or other native \`.exe\` binaries — PowerShell 5.1 strips quotes/backslashes and causes remote/child commands to hang waiting for stdin EOF. Always write a standalone \`.sh\` (or \`.ps1\`) script with \`write_file\` and run it directly (e.g., ${bashExample} or \`powershell -NoProfile -File path/to/script.ps1\`).`,
            '- **Always bound command time**: Backgrounded `run_command` tasks have NO automatic kill timeout. Always set `NotificationTimeoutSeconds` on every non-daemon `run_command` call (`30`-`60` for quick queries, SSH, git, or lint; `120`-`300` for builds or tests). When notified of a timeout, inspect `manage_task` status/logs immediately and `kill` hung tasks instead of waiting indefinitely.',
            '- **Never block on stdin**: For non-interactive remote or external CLI calls (`ssh`, `python`, `codex`, etc.), close/redirect stdin (`< /dev/null` inside `.sh` scripts or `ssh -n -o BatchMode=yes`) and wrap remote queries with `timeout 30` (or an appropriate cap).',
            '- **Fast search**: Prefer `rg`, `git grep`, or `read_file` over slow `Get-ChildItem -Recurse | Select-String` on large directories.'
        );
    } else if (platform === 'darwin') {
        lines.push(
            `- **Environment**: macOS ${osRelease} inside Claude Code ChatUI (headless \`agy\` CLI).`,
            `- **Shell**: \`run_command\` executes in the login shell (${shell}). Use Unix-style paths and commands.`,
            '- **Always bound command time**: Backgrounded `run_command` tasks have NO automatic kill timeout. Always set `NotificationTimeoutSeconds` on every non-daemon `run_command` call (`30`-`60` for quick queries, SSH, git, or lint; `120`-`300` for builds or tests) and `kill` hung tasks via `manage_task`.',
            '- **Never block on stdin**: For non-interactive remote or external CLI calls (`ssh`, `python`, etc.), redirect stdin (`< /dev/null` or `ssh -n -o BatchMode=yes`) and wrap remote queries with `timeout`.'
        );
    } else {
        lines.push(
            '- **Environment**: Linux/Unix inside Claude Code ChatUI (headless `agy` CLI).',
            `- **Shell**: \`run_command\` executes in the login shell (${shell}).`,
            '- **Always bound command time**: Backgrounded `run_command` tasks have NO automatic kill timeout. Always set `NotificationTimeoutSeconds` on every non-daemon `run_command` call (`30`-`60` for quick queries, SSH, git, or lint; `120`-`300` for builds or tests) and `kill` hung tasks via `manage_task`.',
            '- **Never block on stdin**: For non-interactive remote or external CLI calls (`ssh`, `python`, etc.), redirect stdin (`< /dev/null` or `ssh -n -o BatchMode=yes`) and wrap remote queries with `timeout`.'
        );
    }

    lines.push(
        '- **Headless per-turn lifecycle**: Each reply runs in a fresh `agy` CLI process that exits when the reply ends; background processes, timers, watchers, and scheduled tasks do not survive between replies. Finish work within the turn or persist progress to files.'
    );

    if (options.includeClaudeMdHint) {
        const shellNote = platform === 'win32'
            ? ' (ignore its Git Bash shell line when running under Antigravity PowerShell 5.1)'
            : '';
        lines.push(
            `- **Project conventions**: \`CLAUDE.md\` exists in this workspace root — read it for project-specific architecture, gotchas, and conventions${shellNote}.`
        );
    }

    if (options.sharedMemoryDir) {
        const memoryIndexPath = path.join(options.sharedMemoryDir, 'MEMORY.md');
        const countSuffix = typeof options.sharedMemoryTopicCount === 'number' && options.sharedMemoryTopicCount > 0
            ? ` (${options.sharedMemoryTopicCount} topic file(s) currently stored)`
            : '';
        lines.push(
            '',
            '### Shared Project Memory (Claude Code <-> Antigravity)',
            `- **Directory**: \`${options.sharedMemoryDir}\` (index: \`${memoryIndexPath}\`)${countSuffix}.`,
            '- **Read on demand**: Before assuming historical context (past decisions, user preferences, feedback, external references), read `MEMORY.md` or search this directory with `rg` / `read_file` to load relevant topic `.md` files (also works after auto-compaction).',
            '- **Write back (bidirectional sync)**: When asked to remember durable learnings (user preferences, corrections, project state, references), save a topic file `<type>_<topic>.md` with YAML frontmatter (`name`, `description`, `type: user|feedback|project|reference`) in this directory and add/update a concise one-line entry in `MEMORY.md` (keep `MEMORY.md` under 200 lines / 25 KB). Never write plaintext API keys, passwords, or secrets.'
        );
    }

    if (options.includePlaywrightGuide) {
        lines.push(
            '',
            '### Playwright MCP Guide',
            '- Screenshots: `./CCimages/screenshots/`, PDFs: `./CCimages/pdfs/`.',
            '- Browser version mismatch (`Executable doesn\'t exist at chromium-XXXX`): run `npx playwright@latest install chromium`.'
        );
    }

    lines.push(AGENTS_MD_MARKER_END);
    return lines.join('\n');
}

/**
 * Merges a marker-wrapped block into an existing markdown document idempotently.
 * Replaces the block in-place if both markers exist; otherwise appends cleanly.
 */
export function mergeManagedMarkdownBlock(
    existingContent: string,
    managedBlock: string,
    startMarker: string = AGENTS_MD_MARKER_START,
    endMarker: string = AGENTS_MD_MARKER_END
): { content: string; changed: boolean } {
    const eol = existingContent.includes('\r\n') ? '\r\n' : '\n';
    const normalizedBlock = managedBlock.replace(/\r?\n/g, eol);

    const startIdx = existingContent.indexOf(startMarker);
    const endIdx = startIdx >= 0 ? existingContent.indexOf(endMarker, startIdx + startMarker.length) : -1;

    let nextContent: string;
    if (startIdx >= 0 && endIdx >= startIdx) {
        const afterEnd = endIdx + endMarker.length;
        nextContent = existingContent.slice(0, startIdx) + normalizedBlock + existingContent.slice(afterEnd);
    } else if (existingContent.trim().length === 0) {
        nextContent = normalizedBlock + eol;
    } else {
        const trimmedEnd = existingContent.replace(/(?:\r?\n)+$/, '');
        nextContent = trimmedEnd + eol + eol + normalizedBlock + eol;
    }

    return {
        content: nextContent,
        changed: nextContent !== existingContent
    };
}

/**
 * Creates or updates the workspace Antigravity runtime rules block in `AGENTS.md`
 * (or `GEMINI.md` when `GEMINI.md` already exists or `CLAUDE.md` imports `@AGENTS.md`,
 * automatically migrating any previous managed block out of `AGENTS.md` so Claude Code
 * never reads Antigravity-only PowerShell 5.1 rules).
 * Respects `claudeCodeChatUI.agy.autoManageAgentsMd` and preserves all user content outside markers.
 */
export async function updateAgentsMdWithPlatformInfo(
    workspaceFolder: vscode.WorkspaceFolder | undefined,
    options?: {
        gitBashPath?: string;
        mcpServers?: Array<{ name: string }>;
        sharePluginMcp?: boolean;
        sharedMemoryDir?: string;
        sharedMemoryTopicCount?: number;
    }
): Promise<void> {
    if (!workspaceFolder) {
        return;
    }

    const config = vscode.workspace.getConfiguration('claudeCodeChatUI', workspaceFolder.uri);
    if (!config.get<boolean>('agy.autoManageAgentsMd', true)) {
        return;
    }

    const rootPath = workspaceFolder.uri.fsPath;
    const targetFileName = resolveAgyRulesTarget(rootPath);
    const targetPath = path.join(rootPath, targetFileName);
    const agentsMdPath = path.join(rootPath, 'AGENTS.md');
    const claudeMdPath = path.join(rootPath, 'CLAUDE.md');

    try {
        // If routing to GEMINI.md, cleanly remove any older managed block left in AGENTS.md
        // so it is not duplicated or leaked to Claude Code via @AGENTS.md.
        if (targetFileName === 'GEMINI.md' && fs.existsSync(agentsMdPath)) {
            const oldAgents = fs.readFileSync(agentsMdPath, 'utf8');
            const stripped = stripManagedMarkdownBlock(oldAgents);
            if (stripped.removed) {
                if (stripped.content.trim().length === 0) {
                    fs.unlinkSync(agentsMdPath);
                } else {
                    fs.writeFileSync(agentsMdPath, stripped.content, 'utf8');
                }
                debugLog('updateAgentsMd', 'Migrated Antigravity managed block from AGENTS.md to GEMINI.md', {
                    agentsMdPath,
                    targetPath
                });
            }
        }

        const existingContent = fs.existsSync(targetPath)
            ? fs.readFileSync(targetPath, 'utf8')
            : '';

        // Strip any existing managed block so feature checks inspect user-authored text only.
        const userContent = stripManagedMarkdownBlock(existingContent).content;

        const hasClaudeMd = fs.existsSync(claudeMdPath);
        const includeClaudeMdHint = hasClaudeMd && !userContent.includes('CLAUDE.md');

        const hasPlaywrightServer = Boolean(
            options?.sharePluginMcp && options?.mcpServers?.some(s => s.name === 'playwright')
        );
        const includePlaywrightGuide = hasPlaywrightServer && !userContent.includes('Playwright MCP');

        const managedBlock = buildAgentsMdManagedBlock({
            gitBashPath: options?.gitBashPath,
            includeClaudeMdHint,
            includePlaywrightGuide,
            sharedMemoryDir: options?.sharedMemoryDir,
            sharedMemoryTopicCount: options?.sharedMemoryTopicCount
        });

        const { content, changed } = mergeManagedMarkdownBlock(existingContent, managedBlock);
        if (changed) {
            fs.writeFileSync(targetPath, content, 'utf8');
            debugLog('updateAgentsMd', existingContent ? `Updated managed block in ${targetFileName}` : `Created ${targetFileName} with Antigravity runtime rules`, {
                path: targetPath,
                targetFileName,
                includeClaudeMdHint,
                includePlaywrightGuide,
                sharedMemoryDir: options?.sharedMemoryDir ?? null
            });
        }
    } catch (error) {
        debugError('updateAgentsMd', `Failed to update ${targetFileName}`, error);
        // Non-critical: never block engine switching or chat replies
    }
}