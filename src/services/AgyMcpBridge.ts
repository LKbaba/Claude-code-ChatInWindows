/**
 * AgyMcpBridge - exposes the plugin's MCP servers to the Antigravity CLI (agy).
 *
 * Facts verified on agy 1.5.25 (2026-12-06):
 *   - agy reads MCP servers only from the global `~/.gemini/config/mcp_config.json`
 *     (`--settings` rejects `mcpServers`, there is no per-session flag);
 *   - MCP server processes inherit the agy process environment, also when the
 *     server entry has its own `env` block (merged, not replaced);
 *   - `${VAR}` placeholders in `env` values are NOT expanded.
 *
 * Therefore the secret values behind `${CHATUI_SECRET_*}` placeholders are never
 * written to the file: the placeholder entry is dropped from the server's `env`
 * and the real value is returned in `spawnEnv` under its real name (XAI_API_KEY ...)
 * so the caller can put it into that turn's agy process env only.
 *
 * The global file belongs to the user. Only the server names recorded in the
 * side-car manifest (`claude-code-chatui-mcp.json`) are ever added or removed;
 * a user-defined server with the same name wins and ours is skipped.
 */

import * as fs from 'fs';
import * as path from 'path';
import { agyConfigDir } from './AgySkillsBridge';
import { debugError, debugLog, debugWarn } from './DebugLogger';

const MANAGED_MANIFEST_NAME = 'claude-code-chatui-mcp.json';
const SECRET_PLACEHOLDER = /^\$\{(CHATUI_SECRET_[A-Za-z0-9_]+)\}$/;

interface McpConfigJson {
    mcpServers?: Record<string, any>;
    [key: string]: unknown;
}

interface ManagedManifest {
    /** Server names in mcp_config.json that were written by this plugin */
    names: string[];
}

export interface AgyMcpSyncInput {
    /** `mcpServers` map as produced by McpConfigManager.buildMcpConfig() (placeholders included) */
    servers: Record<string, any>;
    /** Placeholder env name -> real secret value */
    secretEnv: Record<string, string>;
}

export interface AgyMcpSyncResult {
    enabled: boolean;
    /** Server names now present in mcp_config.json for agy */
    names: string[];
    /** Names skipped because the user already has a server with that name */
    skipped: string[];
    /** Real-name secret env for the agy process of this turn (never persisted) */
    spawnEnv: Record<string, string>;
    error?: string;
}

function readJson(filePath: string): McpConfigJson | null | 'invalid' {
    if (!fs.existsSync(filePath)) {
        return null;
    }
    try {
        const text = fs.readFileSync(filePath, 'utf-8');
        if (text.trim() === '') {
            return null;  // agy ships an empty mcp_config.json by default
        }
        const parsed = JSON.parse(text);
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as McpConfigJson : 'invalid';
    } catch {
        return 'invalid';
    }
}

function readManifest(filePath: string): string[] {
    try {
        if (!fs.existsSync(filePath)) {
            return [];
        }
        const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as ManagedManifest;
        return Array.isArray(parsed?.names) ? parsed.names.filter(n => typeof n === 'string') : [];
    } catch {
        return [];
    }
}

function writeJson(filePath: string, data: unknown): void {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n', 'utf-8');
}

/**
 * Converts one Claude-style server entry into agy's schema and splits secrets out.
 * Returns null when the entry cannot be represented (e.g. legacy SSE transport).
 */
function toAgyServer(
    name: string,
    server: any,
    secretEnv: Record<string, string>,
    spawnEnv: Record<string, string>
): Record<string, any> | null {
    if (!server || typeof server !== 'object') {
        return null;
    }
    if (server.url) {
        if (server.type === 'sse') {
            debugWarn('AgyMcpBridge', `Skipping '${name}': agy does not support the legacy SSE transport`);
            return null;
        }
        const out: Record<string, any> = { url: server.url };
        if (server.headers && typeof server.headers === 'object') {
            out.headers = { ...server.headers };
        }
        return out;
    }
    if (!server.command) {
        return null;
    }
    const out: Record<string, any> = { command: server.command };
    if (Array.isArray(server.args) && server.args.length > 0) {
        out.args = [...server.args];
    }
    if (server.env && typeof server.env === 'object') {
        const env: Record<string, string> = {};
        for (const [key, raw] of Object.entries(server.env)) {
            const value = String(raw);
            const match = SECRET_PLACEHOLDER.exec(value);
            if (match) {
                // Secret: hand the real value to the agy process env under the server's expected name
                const real = secretEnv[match[1]];
                if (real !== undefined) {
                    spawnEnv[key] = real;
                }
                continue;
            }
            // buildMcpConfig() backfills host vars (PATH, APPDATA, proxies, ...) because the
            // Claude CLI does not merge process.env for MCP children. agy does inherit it,
            // so keep the global agy file free of that machine snapshot: skip any entry that
            // just mirrors the current host value.
            if (process.env[key] === value) {
                continue;
            }
            env[key] = value;
        }
        if (Object.keys(env).length > 0) {
            out.env = env;
        }
    }
    return out;
}

/**
 * Applies the "share plugin MCP servers with Antigravity" switch to disk.
 * Idempotent; safe to call before every agy turn.
 */
export function syncPluginMcpToAgy(enabled: boolean, input?: AgyMcpSyncInput): AgyMcpSyncResult {
    const configDir = agyConfigDir();
    const configPath = path.join(configDir, 'mcp_config.json');
    const manifestPath = path.join(configDir, MANAGED_MANIFEST_NAME);
    const spawnEnv: Record<string, string> = {};

    const current = readJson(configPath);
    if (current === 'invalid') {
        const error = `${configPath} is not valid JSON - left untouched`;
        debugError('AgyMcpBridge', error);
        return { enabled, names: [], skipped: [], spawnEnv, error };
    }

    const previouslyManaged = readManifest(manifestPath);

    try {
        const next: McpConfigJson = current ?? {};
        const servers: Record<string, any> = (next.mcpServers && typeof next.mcpServers === 'object') ? next.mcpServers : {};

        // Always start by removing what we wrote last time, so renamed / removed
        // plugin servers do not linger in the user's file.
        for (const name of previouslyManaged) {
            delete servers[name];
        }

        const names: string[] = [];
        const skipped: string[] = [];
        if (enabled && input) {
            for (const [name, server] of Object.entries(input.servers)) {
                if (Object.prototype.hasOwnProperty.call(servers, name)) {
                    skipped.push(name);  // user's own server with this name wins
                    continue;
                }
                const converted = toAgyServer(name, server, input.secretEnv, spawnEnv);
                if (converted) {
                    servers[name] = converted;
                    names.push(name);
                }
            }
        }

        if (Object.keys(servers).length > 0) {
            next.mcpServers = servers;
        } else {
            delete next.mcpServers;
        }

        const changed = enabled
            || previouslyManaged.length > 0;
        if (changed) {
            if (Object.keys(next).length === 0) {
                // Leave the file as agy created it: present but empty
                fs.writeFileSync(configPath, '', 'utf-8');
            } else {
                writeJson(configPath, next);
            }
        }

        if (names.length > 0) {
            writeJson(manifestPath, { names } satisfies ManagedManifest);
        } else if (fs.existsSync(manifestPath)) {
            fs.unlinkSync(manifestPath);
        }

        if (enabled) {
            debugLog('AgyMcpBridge', 'Plugin MCP servers exposed to agy', {
                names,
                skipped,
                spawnEnvKeys: Object.keys(spawnEnv)
            });
        } else if (previouslyManaged.length > 0) {
            debugLog('AgyMcpBridge', 'Plugin MCP servers removed from agy config', { removed: previouslyManaged });
        }
        return { enabled, names, skipped, spawnEnv };
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        debugError('AgyMcpBridge', 'Failed to update agy MCP config', error);
        return { enabled, names: [], skipped: [], spawnEnv: {}, error: message };
    }
}
