/**
 * Antigravity (`agy usage`) quota parsing, model-group mapping,
 * globalState caching, and throttled refresh.
 */

import * as vscode from 'vscode';
import { RateLimitWindowState } from '../utils/constants';
import { runAgyCommand } from './AgyCli';
import { debugLog } from './DebugLogger';

export type AgyQuotaGroup = 'gemini' | 'claude_gpt';

export interface AgyGroupUsage {
    fiveHour?: RateLimitWindowState;
    sevenDay?: RateLimitWindowState;
}

export interface AgyUsageSnapshot {
    gemini: AgyGroupUsage;
    claude_gpt: AgyGroupUsage;
    updatedAt: number;
}

export type AgyUsageRefreshReason = 'panel' | 'turn-end' | 'manual';

const CACHE_KEY = 'agy.rateLimitByGroup';
const MANUAL_THROTTLE_MS = 15_000;
const PANEL_THROTTLE_MS = 120_000;
const EPOCH_PLACEHOLDER_MAX_SEC = 86_400; // Treat 1970-01-01T00:00:00Z as unset

/**
 * Parses `agy usage` TSV output into an `AgyUsageSnapshot`.
 * `agy usage` reports remaining percentage; this converts it to `utilization`
 * (0–1 used fraction) so it matches Claude's `RateLimitWindowState`.
 */
export function parseUsageOutput(stdout: string, now = Date.now()): AgyUsageSnapshot | null {
    const gemini: AgyGroupUsage = {};
    const claudeGpt: AgyGroupUsage = {};
    let parsedCount = 0;

    for (const rawLine of stdout.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line) {
            continue;
        }
        const cols = line.split('\t');
        if (cols.length < 4) {
            continue;
        }

        const [groupRaw, windowRaw, pctRaw, isoRaw] = cols;
        let target: AgyGroupUsage | null = null;
        if (/gemini/i.test(groupRaw)) {
            target = gemini;
        } else if (/claude|gpt/i.test(groupRaw)) {
            target = claudeGpt;
        } else {
            continue;
        }

        let windowKey: 'sevenDay' | 'fiveHour' | null = null;
        if (/weekly/i.test(windowRaw)) {
            windowKey = 'sevenDay';
        } else if (/five\s*hour/i.test(windowRaw)) {
            windowKey = 'fiveHour';
        } else {
            continue;
        }

        const parsedPct = parseInt(pctRaw.trim(), 10);
        if (Number.isNaN(parsedPct)) {
            continue;
        }
        const remaining = Math.max(0, Math.min(100, parsedPct));
        const utilization = (100 - remaining) / 100;

        const parsedMs = Date.parse(isoRaw.trim());
        const resetSec = Math.floor(parsedMs / 1000);
        const resetsAt = Number.isFinite(resetSec) && resetSec > EPOCH_PLACEHOLDER_MAX_SEC
            ? resetSec
            : undefined;

        const status = remaining === 0
            ? 'rejected'
            : remaining <= 15
                ? 'allowed_warning'
                : 'allowed';

        const state: RateLimitWindowState = {
            utilization,
            status,
            ...(resetsAt !== undefined ? { resetsAt } : {}),
            updatedAt: now
        };
        target[windowKey] = state;
        parsedCount++;
    }

    if (parsedCount === 0) {
        return null;
    }

    return {
        gemini,
        claude_gpt: claudeGpt,
        updatedAt: now
    };
}

/**
 * Fetches and caches Antigravity subscription quota via the official `agy usage` CLI command.
 */
export class AgyUsageService {
    private _inFlightRefresh: Promise<AgyUsageSnapshot | undefined> | undefined;
    private _lastAttemptAt = 0;

    constructor(private readonly _globalState: vscode.Memento) {}

    /**
     * Returns the last cached usage snapshot from globalState.
     */
    public getCached(): AgyUsageSnapshot | undefined {
        return this._globalState.get<AgyUsageSnapshot>(CACHE_KEY);
    }

    /**
     * Refreshes usage via `agy usage`, honoring per-reason throttling and single-flight coalescing.
     * Never throws; returns the existing cache on throttle or failure.
     */
    public async refresh(reason: AgyUsageRefreshReason): Promise<AgyUsageSnapshot | undefined> {
        const cached = this.getCached();
        const now = Date.now();
        const lastTimestamp = Math.max(this._lastAttemptAt, cached?.updatedAt ?? 0);

        if (reason === 'manual' && now - this._lastAttemptAt < MANUAL_THROTTLE_MS) {
            debugLog('AgyUsageService', 'Throttled manual agy usage refresh');
            return cached;
        }
        if (reason === 'panel' && cached && now - lastTimestamp < PANEL_THROTTLE_MS) {
            debugLog('AgyUsageService', 'Using fresh cached agy usage for panel open');
            return cached;
        }

        if (this._inFlightRefresh) {
            return this._inFlightRefresh;
        }

        this._lastAttemptAt = now;
        this._inFlightRefresh = this._doRefresh(reason).finally(() => {
            this._inFlightRefresh = undefined;
        });
        return this._inFlightRefresh;
    }

    private async _doRefresh(reason: AgyUsageRefreshReason): Promise<AgyUsageSnapshot | undefined> {
        try {
            const res = await runAgyCommand(['usage'], 15_000);
            if (res.timedOut || res.code !== 0) {
                debugLog('AgyUsageService', 'agy usage command failed', {
                    reason,
                    code: res.code,
                    timedOut: res.timedOut,
                    stderr: res.stderr.slice(0, 300)
                });
                return this.getCached();
            }

            const snapshot = parseUsageOutput(res.stdout);
            if (!snapshot) {
                debugLog('AgyUsageService', 'agy usage returned unparseable output', {
                    reason,
                    stdout: res.stdout.slice(0, 300)
                });
                return this.getCached();
            }

            await this._globalState.update(CACHE_KEY, snapshot);
            debugLog('AgyUsageService', 'Updated agy usage snapshot', {
                reason,
                gemini5h: snapshot.gemini.fiveHour?.utilization,
                gemini7d: snapshot.gemini.sevenDay?.utilization,
                claude5h: snapshot.claude_gpt.fiveHour?.utilization,
                claude7d: snapshot.claude_gpt.sevenDay?.utilization
            });
            return snapshot;
        } catch (error) {
            debugLog('AgyUsageService', 'agy usage refresh error', {
                reason,
                error: error instanceof Error ? error.message : String(error)
            });
            return this.getCached();
        }
    }

    /**
     * Maps a model ID to its Antigravity quota group.
     */
    public static groupForModel(modelId: string): AgyQuotaGroup {
        return /^(claude|gpt)/i.test(modelId) ? 'claude_gpt' : 'gemini';
    }

    /**
     * Picks the cached usage group corresponding to a model ID.
     */
    public pickForModel(modelId: string): AgyGroupUsage | undefined {
        const cached = this.getCached();
        if (!cached) {
            return undefined;
        }
        return cached[AgyUsageService.groupForModel(modelId)];
    }
}
