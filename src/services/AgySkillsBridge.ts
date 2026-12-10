/**
 * AgySkillsBridge - exposes Claude Code skills to the Antigravity CLI (agy).
 *
 * Antigravity discovers skills through `~/.gemini/config/skills.json`, whose
 * `entries` / `inherits` lists point at directories laid out as
 * `<dir>/<skill>/SKILL.md` - the same layout Claude Code uses. Verified on
 * agy 1.5.25 (2026-12-06):
 *   - absolute paths must use forward slashes (`C:/Users/...`); `~/` is not expanded on Windows
 *   - directory junctions are not followed, so real paths are required
 *   - workspace-level `.agents/skills.json` only accepts paths inside the repo,
 *     therefore the global file is the only option for `~/.claude/skills`
 *
 * To keep ownership clear, this module never edits the user's `entries`. It writes
 * its own manifest (`claude-code-chatui-skills.json`) and adds / removes a single
 * `inherits` item in `skills.json` that points at it.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { debugError, debugLog } from './DebugLogger';

const MANAGED_MANIFEST_NAME = 'claude-code-chatui-skills.json';

interface SkillsJsonPathEntry {
    path: string;
    include_only?: string[];
    exclude?: string[];
}

interface SkillsJson {
    entries?: SkillsJsonPathEntry[];
    inherits?: SkillsJsonPathEntry[];
    [key: string]: unknown;
}

export interface AgySkillsSyncResult {
    enabled: boolean;
    /** Skill directories currently exposed to agy (empty when disabled) */
    directories: string[];
    error?: string;
}

/** `~/.gemini/config` - Antigravity's global customization root */
export function agyConfigDir(): string {
    return path.join(os.homedir(), '.gemini', 'config');
}

/** agy only resolves forward-slash absolute paths, even on Windows */
function toAgyPath(p: string): string {
    return path.resolve(p).replace(/\\/g, '/');
}

function samePath(a: string, b: string): boolean {
    return toAgyPath(a).toLowerCase() === toAgyPath(b).toLowerCase();
}

function isDirectory(p: string): boolean {
    try {
        return fs.statSync(p).isDirectory();
    } catch {
        return false;
    }
}

/**
 * Collects every Claude Code skill directory that is machine-wide:
 * `~/.claude/skills` plus each plugin's `skills/` folder in the plugin cache.
 * Workspace skills (`<repo>/.claude/skills`) are deliberately excluded because
 * the agy config is global and several windows may have different workspaces open.
 */
export function collectClaudeSkillDirs(): string[] {
    const homeDir = os.homedir();
    const dirs: string[] = [];

    const userSkills = path.join(homeDir, '.claude', 'skills');
    if (isDirectory(userSkills)) {
        dirs.push(userSkills);
    }

    // ~/.claude/plugins/cache/<marketplace>/<plugin>/<version>/skills
    const cacheDir = path.join(homeDir, '.claude', 'plugins', 'cache');
    if (isDirectory(cacheDir)) {
        try {
            for (const marketplace of fs.readdirSync(cacheDir)) {
                const marketplacePath = path.join(cacheDir, marketplace);
                if (!isDirectory(marketplacePath)) { continue; }
                for (const plugin of fs.readdirSync(marketplacePath)) {
                    const pluginPath = path.join(marketplacePath, plugin);
                    if (!isDirectory(pluginPath)) { continue; }
                    for (const version of fs.readdirSync(pluginPath)) {
                        const skillsDir = path.join(pluginPath, version, 'skills');
                        if (isDirectory(skillsDir)) {
                            dirs.push(skillsDir);
                        }
                    }
                }
            }
        } catch (error) {
            debugError('AgySkillsBridge', `Failed to scan plugin cache: ${cacheDir}`, error);
        }
    }

    return dirs;
}

function readSkillsJson(filePath: string): SkillsJson | null | 'invalid' {
    if (!fs.existsSync(filePath)) {
        return null;
    }
    try {
        const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as SkillsJson : 'invalid';
    } catch {
        return 'invalid';
    }
}

function writeJson(filePath: string, data: unknown): void {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n', 'utf-8');
}

/**
 * Applies the "share Claude skills with Antigravity" switch to disk.
 * Idempotent: safe to call on every engine switch / setting change.
 */
export function syncClaudeSkillsToAgy(enabled: boolean): AgySkillsSyncResult {
    const configDir = agyConfigDir();
    const skillsJsonPath = path.join(configDir, 'skills.json');
    const manifestPath = path.join(configDir, MANAGED_MANIFEST_NAME);

    const current = readSkillsJson(skillsJsonPath);
    if (current === 'invalid') {
        const error = `${skillsJsonPath} is not valid JSON - left untouched`;
        debugError('AgySkillsBridge', error);
        return { enabled, directories: [], error };
    }

    try {
        if (enabled) {
            const directories = collectClaudeSkillDirs();
            writeJson(manifestPath, { entries: directories.map(d => ({ path: toAgyPath(d) })) });

            const next: SkillsJson = current ?? {};
            const inherits = Array.isArray(next.inherits) ? next.inherits : [];
            if (!inherits.some(item => item && typeof item.path === 'string' && samePath(item.path, manifestPath))) {
                inherits.push({ path: toAgyPath(manifestPath) });
            }
            next.inherits = inherits;
            writeJson(skillsJsonPath, next);

            debugLog('AgySkillsBridge', 'Claude skills exposed to agy', { manifestPath, directories });
            return { enabled, directories };
        }

        // Disabled: remove our inherits item and manifest, never touch anything else
        if (fs.existsSync(manifestPath)) {
            fs.unlinkSync(manifestPath);
        }
        if (current) {
            const before = Array.isArray(current.inherits) ? current.inherits : [];
            const remaining = before
                .filter(item => !(item && typeof item.path === 'string' && samePath(item.path, manifestPath)));
            // Only rewrite the user's file when our item was actually present
            if (remaining.length !== before.length) {
                if (remaining.length > 0) {
                    current.inherits = remaining;
                } else {
                    delete current.inherits;
                }
                if (Object.keys(current).length === 0) {
                    fs.unlinkSync(skillsJsonPath);
                } else {
                    writeJson(skillsJsonPath, current);
                }
            }
        }
        debugLog('AgySkillsBridge', 'Claude skills no longer exposed to agy');
        return { enabled, directories: [] };
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        debugError('AgySkillsBridge', 'Failed to update agy skills config', error);
        return { enabled, directories: [], error: message };
    }
}
