import * as vscode from 'vscode';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { EffortLevel, PICKER_MODELS, PickerModelInfo, isEffortLevelSupported } from '../utils/constants';
import { debugLog } from '../services/DebugLogger';

/**
 * Where a CLAUDE_CODE_EFFORT_LEVEL value comes from. The CLI lets this variable
 * override --effort, so the webview warns about it and the process service clears it.
 */
export interface EffortEnvOverride {
    value: string;
    source: string;
}

/**
 * Snapshot sent to the webview (message type 'modelConfig')
 */
export interface ModelConfigSnapshot {
    models: readonly PickerModelInfo[];
    effortByModel: Record<string, EffortLevel>;
    hiddenModels: string[];
    effortEnvOverride?: EffortEnvOverride;
}

export interface ModelPreferencesOptions {
    keyPrefix: 'claude' | 'agy';
    getModels: () => readonly PickerModelInfo[];
    isEffortSupported: (modelId: string, level: string) => level is EffortLevel;
    alwaysVisible?: string;
}

const CLAUDE_DEFAULT_OPTIONS: ModelPreferencesOptions = {
    keyPrefix: 'claude',
    getModels: () => PICKER_MODELS,
    isEffortSupported: isEffortLevelSupported,
    alwaysVisible: 'default'
};

/**
 * Per-model preferences from the model picker's Config panel:
 * - effort level per model ("Auto" = no entry, so the CLI decides)
 * - which models are hidden from the picker
 *
 * Stored in globalState so the choices are shared by every workspace and window,
 * matching how the CLI itself saves effort per model.
 */
export class ModelPreferencesManager {
    private readonly _effortKey: string;
    private readonly _hiddenKey: string;
    // Default-hidden models (defaultHidden in model catalog) the user turned on
    private readonly _shownKey: string;

    constructor(
        private readonly _globalState: vscode.Memento,
        private readonly _options: ModelPreferencesOptions = CLAUDE_DEFAULT_OPTIONS
    ) {
        this._effortKey = `${this._options.keyPrefix}.effortByModel`;
        this._hiddenKey = `${this._options.keyPrefix}.hiddenModels`;
        this._shownKey = `${this._options.keyPrefix}.shownModels`;
    }

    /**
     * Saved effort levels, dropping entries that are no longer valid for their model
     */
    public getEffortMap(): Record<string, EffortLevel> {
        const raw = this._globalState.get<Record<string, string>>(this._effortKey) || {};
        const result: Record<string, EffortLevel> = {};
        for (const [modelId, level] of Object.entries(raw)) {
            if (this._options.isEffortSupported(modelId, level)) {
                result[modelId] = level;
            }
        }
        return result;
    }

    /**
     * Models hidden by the user, plus default-hidden models the user has not turned on
     */
    public getHiddenModels(): string[] {
        const hidden = new Set(this._globalState.get<string[]>(this._hiddenKey) || []);
        const shown = new Set(this._globalState.get<string[]>(this._shownKey) || []);
        return this._options.getModels()
            .filter(m => !this._options.alwaysVisible || m.id !== this._options.alwaysVisible)
            .filter(m => hidden.has(m.id) || (m.defaultHidden && !shown.has(m.id)))
            .map(m => m.id);
    }

    /**
     * Level to pass as `--effort`, or undefined to let the CLI decide (Auto)
     */
    public getEffectiveEffort(modelId: string): EffortLevel | undefined {
        return this.getEffortMap()[modelId];
    }

    /**
     * Default effort advertised by the model catalog, or null when fixed/unspecified
     */
    public getDefaultEffort(modelId: string): EffortLevel | null {
        const info = this._options.getModels().find(m => m.id === modelId);
        return info ? info.defaultEffort : null;
    }

    /**
     * @param level 'auto' clears the saved level
     * @returns false when the model/level combination is not allowed
     */
    public async setEffort(modelId: string, level: string): Promise<boolean> {
        const map = this.getEffortMap();
        if (level === 'auto') {
            delete map[modelId];
        } else if (this._options.isEffortSupported(modelId, level)) {
            map[modelId] = level;
        } else {
            return false;
        }
        await this._globalState.update(this._effortKey, map);
        debugLog('ModelPreferencesManager', 'Effort level saved', { prefix: this._options.keyPrefix, modelId, level });
        return true;
    }

    /**
     * @param selectedModel the model currently in use, which cannot be hidden
     * @returns false when the model cannot be hidden
     */
    public async setHidden(modelId: string, hidden: boolean, selectedModel: string): Promise<boolean> {
        const models = this._options.getModels();
        if (!models.some(m => m.id === modelId)) {
            return false;
        }
        if (hidden && ((this._options.alwaysVisible && modelId === this._options.alwaysVisible) || modelId === selectedModel)) {
            return false;
        }
        const hiddenSet = new Set(this._globalState.get<string[]>(this._hiddenKey) || []);
        const shownSet = new Set(this._globalState.get<string[]>(this._shownKey) || []);
        const defaultHidden = models.some(m => m.id === modelId && m.defaultHidden);
        if (hidden) {
            hiddenSet.add(modelId);
            shownSet.delete(modelId);
        } else {
            hiddenSet.delete(modelId);
            if (defaultHidden) {
                shownSet.add(modelId);
            }
        }
        await this._globalState.update(this._hiddenKey, Array.from(hiddenSet));
        await this._globalState.update(this._shownKey, Array.from(shownSet));
        debugLog('ModelPreferencesManager', 'Model visibility saved', { prefix: this._options.keyPrefix, modelId, hidden });
        return true;
    }

    public async reset(): Promise<void> {
        await this._globalState.update(this._effortKey, undefined);
        await this._globalState.update(this._hiddenKey, undefined);
        await this._globalState.update(this._shownKey, undefined);
        debugLog('ModelPreferencesManager', 'Model preferences reset', { prefix: this._options.keyPrefix });
    }

    /**
     * @param workspaceRoot used to find project-level settings files
     */
    public getSnapshot(workspaceRoot?: string): ModelConfigSnapshot {
        return {
            models: this._options.getModels(),
            effortByModel: this.getEffortMap(),
            hiddenModels: this.getHiddenModels(),
            effortEnvOverride: this._options.keyPrefix === 'claude'
                ? ModelPreferencesManager.detectEffortEnvOverride(workspaceRoot)
                : undefined
        };
    }

    /**
     * Find a non-empty CLAUDE_CODE_EFFORT_LEVEL the CLI would apply, checking sources
     * from highest to lowest precedence: settings `env` blocks override the process
     * environment, and local > project > user settings. Managed settings are not checked.
     */
    public static detectEffortEnvOverride(workspaceRoot?: string): EffortEnvOverride | undefined {
        const candidates: Array<{ file: string; source: string }> = [];
        if (workspaceRoot) {
            candidates.push(
                { file: path.join(workspaceRoot, '.claude', 'settings.local.json'), source: '.claude/settings.local.json' },
                { file: path.join(workspaceRoot, '.claude', 'settings.json'), source: '.claude/settings.json' }
            );
        }
        candidates.push({ file: path.join(os.homedir(), '.claude', 'settings.json'), source: '~/.claude/settings.json' });

        for (const { file, source } of candidates) {
            try {
                const json = JSON.parse(fs.readFileSync(file, 'utf8'));
                const value = json?.env?.CLAUDE_CODE_EFFORT_LEVEL;
                if (typeof value === 'string' && value.trim()) {
                    return { value: value.trim(), source };
                }
            } catch {
                // Missing or unreadable file: the CLI would skip it too
            }
        }

        const envValue = process.env.CLAUDE_CODE_EFFORT_LEVEL;
        if (envValue && envValue.trim()) {
            return { value: envValue.trim(), source: 'environment variable' };
        }
        return undefined;
    }
}
