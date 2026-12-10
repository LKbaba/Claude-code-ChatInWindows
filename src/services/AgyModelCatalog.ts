/**
 * Antigravity (`agy models`) model discovery, effort folding,
 * unauthenticated-fallback detection, and globalState caching.
 */

import * as vscode from 'vscode';
import { AGY_FALLBACK_MODELS, AgyModelInfo, EffortLevel } from '../utils/constants';
import { detectAuthFailure, runAgyCommand } from './AgyCli';
import { debugLog } from './DebugLogger';

export interface RawAgyModelRow {
    slug: string;
    label: string;
}

export interface AgyCatalogSnapshot {
    models: AgyModelInfo[];
    source: 'discovered' | 'fallback';
    agyVersion?: string;
    discoveredAt?: number;
    authRequired?: boolean;
}

interface StoredCatalogCache {
    models: AgyModelInfo[];
    agyVersion?: string;
    discoveredAt: number;
}

const CACHE_KEY = 'agy.modelCatalogCache';
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const SKIP_LINE_RE = /^(fetching|error|failed|warning|please sign in|tip:)/i;
const EFFORT_SUFFIX_RE = /-(low|medium|high|xhigh)$/;
const EFFORT_LABEL_SUFFIX_RE = /\s*\((?:low|medium|high|xhigh)\)\s*$/i;
const EFFORT_ORDER: readonly EffortLevel[] = ['low', 'medium', 'high', 'xhigh'];
const CLAUDE_GPT_GROUP_RE = /^(claude|gpt)/i;

/**
 * Parses `agy models` stdout (two-column TSV: `<slug>\t<label>`).
 * Skips blank lines and status/warning banner lines.
 */
export function parseModelsOutput(stdout: string): RawAgyModelRow[] {
    const rows: RawAgyModelRow[] = [];
    const seen = new Set<string>();

    for (const rawLine of stdout.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || SKIP_LINE_RE.test(line)) {
            continue;
        }
        const tabIdx = line.indexOf('\t');
        let slug: string;
        let label: string;
        if (tabIdx !== -1) {
            slug = line.slice(0, tabIdx).trim();
            label = line.slice(tabIdx + 1).trim();
        } else {
            const match = line.match(/^(\S+)\s{2,}(.+)$/);
            if (match) {
                slug = match[1].trim();
                label = match[2].trim();
            } else {
                continue;
            }
        }
        if (!slug || seen.has(slug)) {
            continue;
        }
        seen.add(slug);
        rows.push({ slug, label: label || slug });
    }

    return rows;
}

/**
 * Folds tiered `agy models` slugs (e.g. `gemini-4-neon-high`, `-xhigh`, `-medium`, `-low`)
 * into base model entries with sorted effort arrays.
 * Output order: `gemini` group in first-seen order, followed by `claude_gpt` group.
 */
export function foldEfforts(rows: readonly RawAgyModelRow[]): AgyModelInfo[] {
    const fallbackById = new Map<string, AgyModelInfo>(
        AGY_FALLBACK_MODELS.map(m => [m.id, m])
    );

    const foldedMap = new Map<string, {
        id: string;
        label: string;
        efforts: Set<EffortLevel> | null;
        order: number;
    }>();

    rows.forEach((row, idx) => {
        const suffixMatch = row.slug.match(EFFORT_SUFFIX_RE);
        if (suffixMatch) {
            const baseId = row.slug.slice(0, -suffixMatch[0].length);
            const effort = suffixMatch[1] as EffortLevel;
            const existing = foldedMap.get(baseId);
            if (existing) {
                if (!existing.efforts) {
                    existing.efforts = new Set<EffortLevel>();
                }
                existing.efforts.add(effort);
            } else {
                const baseLabel = row.label.replace(EFFORT_LABEL_SUFFIX_RE, '').trim() || baseId;
                foldedMap.set(baseId, {
                    id: baseId,
                    label: baseLabel,
                    efforts: new Set<EffortLevel>([effort]),
                    order: idx
                });
            }
        } else {
            if (!foldedMap.has(row.slug)) {
                foldedMap.set(row.slug, {
                    id: row.slug,
                    label: row.label || row.slug,
                    efforts: null,
                    order: idx
                });
            }
        }
    });

    const entries: Array<{ info: AgyModelInfo; order: number }> = [];
    for (const item of foldedMap.values()) {
        const fallback = fallbackById.get(item.id);
        const sortedEfforts: EffortLevel[] | null = item.efforts
            ? EFFORT_ORDER.filter(level => item.efforts!.has(level))
            : null;
        const group: 'gemini' | 'claude_gpt' = CLAUDE_GPT_GROUP_RE.test(item.id)
            ? 'claude_gpt'
            : 'gemini';

        let defaultEffort: EffortLevel | null;
        if (fallback) {
            defaultEffort = fallback.defaultEffort;
        } else if (sortedEfforts && sortedEfforts.length > 0) {
            defaultEffort = sortedEfforts.includes('high')
                ? 'high'
                : sortedEfforts[sortedEfforts.length - 1];
        } else {
            defaultEffort = null;
        }

        const info: AgyModelInfo = {
            id: item.id,
            label: item.label,
            group,
            effort: 'all',
            efforts: sortedEfforts,
            defaultEffort,
            ...(fallback?.defaultHidden ? { defaultHidden: true } : {})
        };
        entries.push({ info, order: item.order });
    }

    const gemini = entries
        .filter(e => e.info.group === 'gemini')
        .sort((a, b) => a.order - b.order)
        .map(e => e.info);
    const claudeGpt = entries
        .filter(e => e.info.group === 'claude_gpt')
        .sort((a, b) => a.order - b.order)
        .map(e => e.info);

    return [...gemini, ...claudeGpt];
}

/**
 * Detects when `agy models` exited 0 only because it emitted a stale built-in
 * unauthenticated fallback catalog (contains legacy Claude 4.6 entries and no Gemini 4).
 */
export function isUnauthenticatedFallback(stdout: string, stderr: string): boolean {
    if (detectAuthFailure(`${stdout}\n${stderr}`)) {
        return true;
    }
    const rows = parseModelsOutput(stdout);
    if (rows.length === 0) {
        return false;
    }
    const hasGemini4 = rows.some(r => r.slug.startsWith('gemini-4-'));
    const hasLegacyClaude46 = rows.some(
        r => r.slug.startsWith('claude-sonnet-4-6') || r.slug.startsWith('claude-opus-4-6')
    );
    return !hasGemini4 && hasLegacyClaude46;
}

/**
 * Manages Antigravity model catalog discovery and caching in VS Code globalState.
 */
export class AgyModelCatalog {
    private _inFlightRefresh: Promise<AgyCatalogSnapshot> | undefined;
    private _lastAuthRequired = false;

    constructor(private readonly _globalState: vscode.Memento) {}

    /**
     * Synchronously returns the cached catalog if fresh (within 6h),
     * otherwise returns the static fallback catalog. Never performs IO.
     */
    public getCached(): AgyCatalogSnapshot {
        const stored = this._globalState.get<StoredCatalogCache>(CACHE_KEY);
        if (
            stored &&
            Array.isArray(stored.models) &&
            stored.models.length > 0 &&
            typeof stored.discoveredAt === 'number' &&
            Date.now() - stored.discoveredAt < CACHE_TTL_MS
        ) {
            return {
                models: stored.models,
                source: 'discovered',
                agyVersion: stored.agyVersion,
                discoveredAt: stored.discoveredAt,
                authRequired: this._lastAuthRequired
            };
        }

        return {
            models: [...AGY_FALLBACK_MODELS],
            source: 'fallback',
            agyVersion: stored?.agyVersion,
            discoveredAt: stored?.discoveredAt,
            authRequired: this._lastAuthRequired
        };
    }

    /**
     * Refreshes the catalog by running `agy models`.
     * Coalesces concurrent calls, never throws, and never overwrites a valid cache on failure.
     */
    public async refresh(force = false): Promise<AgyCatalogSnapshot> {
        if (!force) {
            const cached = this.getCached();
            if (cached.source === 'discovered' && !this._lastAuthRequired) {
                return cached;
            }
        }

        if (this._inFlightRefresh) {
            return this._inFlightRefresh;
        }

        this._inFlightRefresh = this._doRefresh().finally(() => {
            this._inFlightRefresh = undefined;
        });
        return this._inFlightRefresh;
    }

    private async _doRefresh(): Promise<AgyCatalogSnapshot> {
        try {
            const res = await runAgyCommand(['models'], 15_000);
            const authFallback = isUnauthenticatedFallback(res.stdout, res.stderr);
            if (res.timedOut || res.code !== 0 || authFallback) {
                debugLog('AgyModelCatalog', 'agy models discovery failed or unauthenticated', {
                    code: res.code,
                    timedOut: res.timedOut,
                    authFallback
                });
                this._lastAuthRequired = true;
                return {
                    ...this.getCached(),
                    authRequired: true
                };
            }

            const rows = parseModelsOutput(res.stdout);
            const models = foldEfforts(rows);
            if (models.length === 0) {
                debugLog('AgyModelCatalog', 'agy models returned no parseable models');
                return this.getCached();
            }

            let agyVersion: string | undefined;
            try {
                const verRes = await runAgyCommand(['--version'], 5_000);
                if (!verRes.timedOut && verRes.code === 0) {
                    const firstLine = verRes.stdout.trim().split(/\r?\n/)[0]?.trim();
                    if (firstLine) {
                        agyVersion = firstLine;
                    }
                }
            } catch {
                // Version fetch is best-effort
            }

            const discoveredAt = Date.now();
            const cacheEntry: StoredCatalogCache = {
                models,
                ...(agyVersion ? { agyVersion } : {}),
                discoveredAt
            };
            await this._globalState.update(CACHE_KEY, cacheEntry);
            this._lastAuthRequired = false;

            debugLog('AgyModelCatalog', 'Discovered agy models', {
                count: models.length,
                agyVersion
            });

            return {
                models,
                source: 'discovered',
                agyVersion,
                discoveredAt,
                authRequired: false
            };
        } catch (error) {
            debugLog('AgyModelCatalog', 'agy models refresh error (falling back to cache/static)', {
                error: error instanceof Error ? error.message : String(error)
            });
            return {
                ...this.getCached(),
                source: this.getCached().source
            };
        }
    }

    /**
     * Convenience accessor for `ModelPreferencesManager.getModels`.
     */
    public getModels(): readonly AgyModelInfo[] {
        return this.getCached().models;
    }

    /**
     * Looks up a model entry by base ID in the current catalog.
     */
    public findModel(id: string): AgyModelInfo | undefined {
        return this.getModels().find(m => m.id === id);
    }
}
