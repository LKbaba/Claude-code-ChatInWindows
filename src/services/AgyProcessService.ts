/**
 * Antigravity (`agy` CLI) Process Service.
 * Mirrors `ClaudeProcessService`'s per-turn lifecycle and `ProcessCallbacks`
 * contract, translating `agy` stream-json output internally via `AgyEventTranslator`.
 */

import * as cp from 'child_process';
import { WindowsCompatibility } from '../managers/WindowsCompatibility';
import { EffortLevel, getModelContextWindow } from '../utils/constants';
import { ProcessCallbacks } from './ClaudeProcessService';
import {
    describeAgyNotFound,
    detectAuthFailure,
    preemptAgyAutoUpdate,
    resolveAgyExecutable
} from './AgyCli';
import { AgyEventTranslator } from './AgyEventTranslator';
import { debugError, debugLog } from './DebugLogger';

export interface AgyProcessOptions {
    message: string;
    cwd: string;
    sessionId?: string;        // agy conversation_id to resume
    model: string;             // base model id, e.g. gemini-4-neon
    effort?: EffortLevel;      // undefined = do not pass --effort
    planMode?: boolean;        // --mode plan, no skip-permissions
    permissionMode: 'skip' | 'settings';
    /** Configured context window (tokens) to enforce via AGY_CLI_AUTO_COMPACT_OVERRIDE */
    contextWindowTokens?: number;
    /** Extra env for this process only (e.g. real MCP secrets, inherited by agy's MCP servers) */
    extraEnv?: Record<string, string>;
}

const EFFORT_RETRY_WINDOW_MS = 3_000;

export class AgyProcessService {
    private _currentProcess: cp.ChildProcess | undefined;
    private _isStarting = false;

    constructor(private readonly _windowsCompatibility: WindowsCompatibility) {}

    /**
     * Checks whether an `agy` process is currently running.
     */
    public isProcessRunning(): boolean {
        return this._currentProcess !== undefined;
    }

    /**
     * Returns the currently active `agy` child process, if any.
     */
    public getCurrentProcess(): cp.ChildProcess | undefined {
        return this._currentProcess;
    }

    /**
     * Spawns a single-turn `agy` process communicating via NDJSON on stdin/stdout.
     */
    public async startProcess(options: AgyProcessOptions, callbacks: ProcessCallbacks): Promise<void> {
        if (this._currentProcess || this._isStarting) {
            debugLog('AgyProcessService', 'Process already running or starting');
            callbacks.onError('An Antigravity request is already in progress.');
            return;
        }

        this._isStarting = true;
        try {
            const exe = resolveAgyExecutable();
            if (!exe) {
                const msg = describeAgyNotFound();
                debugError('AgyProcessService', msg);
                callbacks.onError(msg);
                callbacks.onData({ type: 'error', error: msg });
                callbacks.onClose(1);
                return;
            }

            this._spawnAttempt(exe.path, options, callbacks, false);
        } finally {
            this._isStarting = false;
        }
    }

    private _buildArgs(options: AgyProcessOptions, omitEffort: boolean): string[] {
        const args: string[] = [
            '--input-format', 'stream-json',
            '--output-format', 'stream-json',
            '--model', options.model
        ];

        if (!omitEffort && options.effort) {
            args.push('--effort', options.effort);
        }

        if (options.sessionId) {
            args.push('--conversation', options.sessionId);
        }

        if (options.planMode) {
            args.push('--mode', 'plan');
        } else if (options.permissionMode === 'skip') {
            args.push('--dangerously-skip-permissions');
        } else {
            args.push('--mode', 'accept-edits');
        }

        return args;
    }

    private _spawnAttempt(
        exePath: string,
        options: AgyProcessOptions,
        callbacks: ProcessCallbacks,
        omitEffort: boolean
    ): void {
        preemptAgyAutoUpdate();

        const args = this._buildArgs(options, omitEffort);
        const useShell = /\.(cmd|bat)$/i.test(exePath);
        const startedAt = Date.now();

        debugLog('AgyProcessService', 'Spawning agy', {
            path: exePath,
            args,
            cwd: options.cwd,
            messageLength: options.message.length,
            omitEffort
        });

        const spawnEnv: NodeJS.ProcessEnv = { ...process.env, ...(options.extraEnv ?? {}) };
        if (typeof options.contextWindowTokens === 'number' && options.contextWindowTokens > 0) {
            const modelWindow = getModelContextWindow(options.model);
            const effectiveWindow = Math.min(options.contextWindowTokens, modelWindow);
            spawnEnv.AGY_CLI_AUTO_COMPACT_OVERRIDE = String(effectiveWindow);
            debugLog('AgyProcessService', 'Injected AGY_CLI_AUTO_COMPACT_OVERRIDE', {
                configuredTokens: options.contextWindowTokens,
                modelWindow,
                effectiveWindow
            });
        }

        const child = cp.spawn(exePath, args, {
            cwd: options.cwd,
            shell: useShell,
            windowsHide: true,
            detached: process.platform !== 'win32',
            stdio: ['pipe', 'pipe', 'pipe'],
            env: spawnEnv
        });

        this._currentProcess = child;

        const translator = new AgyEventTranslator(callbacks.onData);
        let stdoutBuffer = '';
        let stderrBuffer = '';
        let stderrCollected = '';
        let receivedStdoutLine = false;
        let authFailed = false;
        let settled = false;

        const payload = JSON.stringify({
            event: 'user',
            message: {
                role: 'user',
                content: options.message.replace(/\u0000/g, '')
            }
        }) + '\n';

        if (child.stdin) {
            child.stdin.on('error', (err: Error) => {
                debugError('AgyProcessService', 'Failed writing to agy stdin', { error: err.message });
            });
            child.stdin.write(payload, 'utf8');
            child.stdin.end();
        }

        child.stdout?.setEncoding('utf8');
        child.stdout?.on('data', (chunk: string) => {
            stdoutBuffer += chunk;
            const lines = stdoutBuffer.split('\n');
            stdoutBuffer = lines.pop() ?? '';
            for (const line of lines) {
                const trimmed = line.trim();
                if (!trimmed) {
                    continue;
                }
                receivedStdoutLine = true;
                translator.feed(trimmed);
            }
        });

        child.stderr?.setEncoding('utf8');
        child.stderr?.on('data', (chunk: string) => {
            stderrCollected += chunk;
            stderrBuffer += chunk;
            const lines = stderrBuffer.split('\n');
            stderrBuffer = lines.pop() ?? '';
            for (const line of lines) {
                const trimmed = line.trim();
                if (!trimmed) {
                    continue;
                }
                if (detectAuthFailure(trimmed)) {
                    authFailed = true;
                }
                callbacks.onError(trimmed);
            }
        });

        child.on('error', (error: Error) => {
            if (settled) {
                return;
            }
            settled = true;
            if (this._currentProcess === child) {
                this._currentProcess = undefined;
            }
            const msg = `Process error: ${error.message}`;
            debugError('AgyProcessService', msg);
            callbacks.onError(msg);
            callbacks.onData({ type: 'error', error: msg });
            callbacks.onClose(1);
        });

        child.on('close', (code: number | null) => {
            if (settled) {
                return;
            }

            if (stdoutBuffer.trim()) {
                receivedStdoutLine = true;
                translator.feed(stdoutBuffer.trim());
                stdoutBuffer = '';
            }
            if (stderrBuffer.trim()) {
                const trimmed = stderrBuffer.trim();
                if (detectAuthFailure(trimmed)) {
                    authFailed = true;
                }
                callbacks.onError(trimmed);
                stderrBuffer = '';
            }

            // Effort self-heal: if agy exited non-zero within 3s with no stdout
            // and stderr mentions effort, retry once without --effort.
            if (
                !omitEffort &&
                options.effort &&
                code !== 0 &&
                !receivedStdoutLine &&
                Date.now() - startedAt < EFFORT_RETRY_WINDOW_MS &&
                /effort/i.test(stderrCollected)
            ) {
                settled = true;
                if (this._currentProcess === child) {
                    this._currentProcess = undefined;
                }
                debugLog('AgyProcessService', 'Effort rejected by agy; retrying once without --effort', {
                    model: options.model,
                    effort: options.effort,
                    code
                });
                this._spawnAttempt(exePath, options, callbacks, true);
                return;
            }

            settled = true;
            if (this._currentProcess === child) {
                this._currentProcess = undefined;
            }

            if (authFailed) {
                callbacks.onData({
                    type: 'error',
                    error: 'Antigravity is not signed in or the credentials expired. Run `agy` in a terminal to sign in, then retry.'
                });
            }

            callbacks.onClose(code);
        });
    }

    /**
     * Terminates the running `agy` process and its entire child tree.
     */
    public async stopProcess(): Promise<void> {
        const proc = this._currentProcess;
        this._currentProcess = undefined;
        if (!proc) {
            return;
        }

        const pid = proc.pid;
        debugLog('AgyProcessService', 'Stopping agy process', { pid });

        if (pid !== undefined) {
            if (process.platform === 'win32') {
                try {
                    await this._windowsCompatibility.killProcess(pid);
                    return;
                } catch (error) {
                    debugError('AgyProcessService', 'taskkill failed, falling back to SIGTERM', error);
                }
            } else {
                try {
                    process.kill(-pid, 'SIGTERM');
                    setTimeout(() => {
                        try {
                            process.kill(-pid, 'SIGKILL');
                        } catch {
                            // Process group already exited
                        }
                    }, 3_000).unref();
                    return;
                } catch {
                    // Fall through to direct child.kill
                }
            }
        }

        try {
            proc.kill('SIGTERM');
        } catch {
            // Process already exited
        }
    }

    /**
     * Cleans up any active `agy` process when the webview or extension disposes.
     */
    public dispose(): void {
        void this.stopProcess();
    }
}
