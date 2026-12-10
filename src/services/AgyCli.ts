/**
 * Shared Antigravity (`agy` CLI) executable discovery, Windows auto-update
 * flash preemption, short command execution, and auth-failure detection.
 */

import * as cp from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { debugError, debugLog } from './DebugLogger';

export interface AgyExecutable {
    path: string;
    source: 'setting' | 'path' | 'default';
}

export interface AgyCommandResult {
    stdout: string;
    stderr: string;
    code: number | null;
    timedOut: boolean;
}

const RESOLVE_CACHE_TTL_MS = 60_000;
const AUTH_FAILURE_RE = /please sign in|not signed in|not logged in|authentication required|silent auth failed|auth mode is unspecified|UNAUTHENTICATED|invalid_grant/i;

let cachedResolution: {
    configuredPath: string;
    result: AgyExecutable | null;
    expiresAt: number;
} | undefined;

/**
 * Returns the Antigravity CLI home directory (`~/.gemini/antigravity-cli`).
 */
export function agyHomeDir(): string {
    return path.join(os.homedir(), '.gemini', 'antigravity-cli');
}

/**
 * Clears the cached `agy` executable resolution so the next lookup re-probes disk.
 */
export function resetAgyExecutableCache(): void {
    cachedResolution = undefined;
}

function getEnvPath(): string {
    if (process.platform !== 'win32') {
        return process.env.PATH || '';
    }
    for (const [key, value] of Object.entries(process.env)) {
        if (key.toLowerCase() === 'path' && value) {
            return value;
        }
    }
    return '';
}

function isCmdShim(filePath: string): boolean {
    return /\.(cmd|bat)$/i.test(filePath);
}

function defaultAgyCandidates(): string[] {
    const home = os.homedir();
    if (process.platform === 'win32') {
        const localAppData = process.env.LOCALAPPDATA || '';
        const candidates: string[] = [
            path.join(home, '.gemini', 'bin', 'agy.exe')
        ];
        if (localAppData) {
            candidates.push(
                path.join(localAppData, 'agy', 'bin', 'agy.exe'),
                path.join(localAppData, 'Programs', 'agy', 'agy.exe'),
                path.join(localAppData, 'Programs', 'agy', 'bin', 'agy.exe')
            );
        }
        candidates.push(path.join(home, '.local', 'bin', 'agy.exe'));
        if (localAppData) {
            candidates.push(path.join(localAppData, 'Microsoft', 'WinGet', 'Links', 'agy.exe'));
        }
        return candidates;
    }

    return [
        path.join(home, '.gemini', 'bin', 'agy'),
        path.join(home, '.local', 'bin', 'agy'),
        '/opt/homebrew/bin/agy',
        '/usr/local/bin/agy'
    ];
}

/**
 * Resolves the Antigravity (`agy`) executable path in priority order:
 * 1. Explicit `claudeCodeChatUI.agy.executablePath` setting (returns null if invalid, no silent fallback)
 * 2. Current process PATH (preferring real executables over Windows .cmd/.bat shims)
 * 3. Platform default install directories (including `~/.gemini/bin/agy.exe` on Windows)
 *
 * Results are cached for 60 seconds; call `resetAgyExecutableCache()` to invalidate.
 */
export function resolveAgyExecutable(): AgyExecutable | null {
    const config = vscode.workspace.getConfiguration('claudeCodeChatUI');
    const configuredPath = (config.get<string>('agy.executablePath', '') || '').trim();

    const now = Date.now();
    if (
        cachedResolution &&
        cachedResolution.configuredPath === configuredPath &&
        now < cachedResolution.expiresAt
    ) {
        return cachedResolution.result;
    }

    const cacheAndReturn = (result: AgyExecutable | null): AgyExecutable | null => {
        cachedResolution = {
            configuredPath,
            result,
            expiresAt: now + RESOLVE_CACHE_TTL_MS
        };
        return result;
    };

    // 1. Explicit setting takes strict precedence
    if (configuredPath) {
        if (fs.existsSync(configuredPath)) {
            debugLog('AgyCli', 'Resolved agy executable from setting', { path: configuredPath });
            return cacheAndReturn({ path: configuredPath, source: 'setting' });
        }
        debugError('AgyCli', 'Configured agy.executablePath does not exist', { path: configuredPath });
        return cacheAndReturn(null);
    }

    // 2. Search PATH (prefer real binary over .cmd/.bat shims on Windows)
    const pathEnv = getEnvPath();
    const pathNames = process.platform === 'win32' ? ['agy.exe', 'agy.cmd', 'agy.bat'] : ['agy'];
    let firstShimHit: string | null = null;
    for (const dir of pathEnv.split(path.delimiter).filter(Boolean)) {
        for (const name of pathNames) {
            const candidate = path.join(dir, name);
            if (!fs.existsSync(candidate)) {
                continue;
            }
            if (!isCmdShim(candidate)) {
                debugLog('AgyCli', 'Resolved agy executable from PATH', { path: candidate });
                return cacheAndReturn({ path: candidate, source: 'path' });
            }
            if (!firstShimHit) {
                firstShimHit = candidate;
            }
        }
    }
    if (firstShimHit) {
        debugLog('AgyCli', 'Resolved agy shim from PATH', { path: firstShimHit });
        return cacheAndReturn({ path: firstShimHit, source: 'path' });
    }

    // 3. Platform default install locations
    for (const candidate of defaultAgyCandidates()) {
        if (fs.existsSync(candidate)) {
            debugLog('AgyCli', 'Resolved agy executable from default location', { path: candidate });
            return cacheAndReturn({ path: candidate, source: 'default' });
        }
    }

    debugLog('AgyCli', 'agy executable not found on PATH or default locations');
    return cacheAndReturn(null);
}

/**
 * Returns an actionable English message explaining how to install or configure `agy`.
 */
export function describeAgyNotFound(): string {
    const config = vscode.workspace.getConfiguration('claudeCodeChatUI');
    const configuredPath = (config.get<string>('agy.executablePath', '') || '').trim();
    if (configuredPath) {
        return `Antigravity CLI (agy) was not found at the configured path: ${configuredPath}. Check the "claudeCodeChatUI.agy.executablePath" setting or clear it to enable auto-detection.`;
    }
    const installCmd = process.platform === 'win32'
        ? 'irm https://antigravity.google/cli/install.ps1 | iex'
        : 'curl -fsSL https://antigravity.google/cli/install.sh | sh';
    return `Antigravity CLI (agy) was not found. Install it with \`${installCmd}\` (then run \`agy\` once to sign in), or set "claudeCodeChatUI.agy.executablePath" in Settings.`;
}

/**
 * Preempts `agy`'s 15-minute background auto-updater check on Windows by refreshing
 * `last_check.timestamp` mtimes so `--bg-updater` does not flash a console window.
 * Best-effort: swallows all filesystem errors and does not affect manual `agy update`.
 */
export function preemptAgyAutoUpdate(): void {
    if (process.platform !== 'win32') {
        return;
    }
    const config = vscode.workspace.getConfiguration('claudeCodeChatUI');
    if (config.get<boolean>('agy.suppressAutoUpdateFlash', true) === false) {
        return;
    }

    const baseDir = agyHomeDir();
    const targets = [
        path.join(baseDir, 'last_check.timestamp'),
        path.join(baseDir, 'updater', 'last_check.timestamp')
    ];
    const now = new Date();

    for (const filePath of targets) {
        try {
            if (!fs.existsSync(path.dirname(filePath))) {
                continue;
            }
            if (fs.existsSync(filePath)) {
                fs.utimesSync(filePath, now, now);
            } else {
                fs.writeFileSync(filePath, '');
            }
        } catch (error) {
            debugLog('AgyCli', 'Failed to refresh agy auto-update timestamp', {
                filePath,
                error: error instanceof Error ? error.message : String(error)
            });
        }
    }
}

/**
 * Runs a short `agy` subcommand (such as `--version`, `models`, or `usage`)
 * and collects its stdout/stderr with a timeout.
 */
export async function runAgyCommand(args: string[], timeoutMs = 15_000): Promise<AgyCommandResult> {
    const exe = resolveAgyExecutable();
    if (!exe) {
        throw new Error(describeAgyNotFound());
    }

    preemptAgyAutoUpdate();

    return new Promise<AgyCommandResult>((resolve, reject) => {
        const useShell = isCmdShim(exe.path);
        let settled = false;
        let timedOut = false;
        let stdout = '';
        let stderr = '';

        const child = cp.spawn(exe.path, args, {
            shell: useShell,
            windowsHide: true,
            stdio: ['ignore', 'pipe', 'pipe'],
            env: process.env
        });

        const timer = setTimeout(() => {
            timedOut = true;
            if (child.pid !== undefined) {
                if (process.platform === 'win32') {
                    cp.exec(`taskkill /pid ${child.pid} /t /f`, () => {});
                } else {
                    try {
                        child.kill('SIGKILL');
                    } catch {
                        // Ignore kill errors on already-exited processes
                    }
                }
            }
        }, timeoutMs);

        child.stdout?.setEncoding('utf8');
        child.stderr?.setEncoding('utf8');
        child.stdout?.on('data', (chunk: string) => {
            stdout += chunk;
        });
        child.stderr?.on('data', (chunk: string) => {
            stderr += chunk;
        });

        child.on('error', (error: Error) => {
            if (settled) {
                return;
            }
            settled = true;
            clearTimeout(timer);
            reject(error);
        });

        child.on('close', (code: number | null) => {
            if (settled) {
                return;
            }
            settled = true;
            clearTimeout(timer);
            resolve({ stdout, stderr, code, timedOut });
        });
    });
}

/**
 * Detects authentication or sign-in failure indicators in `agy` stdout/stderr.
 */
export function detectAuthFailure(text: string): boolean {
    return AUTH_FAILURE_RE.test(text);
}
