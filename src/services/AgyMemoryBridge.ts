/**
 * AgyMemoryBridge - shares Claude Code's per-project auto-memory directory
 * (`~/.claude/projects/<project>/memory/`) with Antigravity (`agy`).
 *
 * Unlike ad-hoc per-repo Python SessionStart hooks, this runs natively inside
 * the extension with zero external dependencies and zero extra files in the
 * user's repository:
 *   - Hot layer: prepends a bounded slice of `MEMORY.md` to the first turn of
 *     an Antigravity conversation (skipped if the workspace already defines
 *     its own SessionStart memory hook in `.agents/hooks.json`).
 *   - Cold layer & bidirectional write-back: supplies the resolved memory
 *     directory path to the managed rule block (`AGENTS.md` / `GEMINI.md`) so
 *     `agy` can search topic `.md` files on demand and write new memories back
 *     in Claude Code's native Markdown + YAML frontmatter format.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { debugError, debugLog } from './DebugLogger';

export const SHARED_MEMORY_MAX_LINES = 80;
export const SHARED_MEMORY_MAX_CHARS = 6_000;

export interface ClaudeMemoryLocation {
    /** Resolved directory storing `MEMORY.md` and topic `.md` files */
    memoryDir: string;
    /** Full path to `MEMORY.md` */
    indexPath: string;
    /** Whether `memoryDir` already exists on disk */
    exists: boolean;
    /** Whether `MEMORY.md` exists and is non-empty */
    hasIndex: boolean;
    /** Count of topic `.md` files (excluding `MEMORY.md`) currently in `memoryDir` */
    topicCount: number;
}

export interface ResolveMemoryOptions {
    homeDir?: string;
    env?: NodeJS.ProcessEnv;
    platform?: NodeJS.Platform;
}

export interface HotMemoryPromptResult {
    /** Prompt block to prepend (empty string when nothing should be injected) */
    prefix: string;
    /** Why injection was skipped, if any */
    skippedReason?: 'no-index' | 'empty-index' | 'workspace-hook' | 'read-error';
    /** Resolved memory directory location */
    location: ClaudeMemoryLocation;
}

function expandHome(rawPath: string, homeDir: string): string {
    if (rawPath === '~') {
        return homeDir;
    }
    if (rawPath.startsWith('~/') || rawPath.startsWith('~\\')) {
        return path.join(homeDir, rawPath.slice(2));
    }
    return rawPath;
}

function readAutoMemoryDirectorySetting(settingsFile: string): string | undefined {
    try {
        if (!fs.existsSync(settingsFile)) {
            return undefined;
        }
        const parsed = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
        if (parsed && typeof parsed === 'object' && typeof parsed.autoMemoryDirectory === 'string') {
            const trimmed = parsed.autoMemoryDirectory.trim();
            if (trimmed) {
                return trimmed;
            }
        }
    } catch {
        // Ignore malformed settings files
    }
    return undefined;
}

/**
 * Finds the git main repository root (resolving worktrees back to the main repo,
 * matching Claude Code's shared-across-worktrees auto-memory rule). Falls back
 * to `workspacePath` when not inside a git repository.
 */
export function resolveGitMainRoot(workspacePath: string): string {
    let dir = path.resolve(workspacePath);
    while (true) {
        const dotGit = path.join(dir, '.git');
        try {
            if (fs.existsSync(dotGit)) {
                const stat = fs.statSync(dotGit);
                if (stat.isDirectory()) {
                    return dir;
                }
                if (stat.isFile()) {
                    const content = fs.readFileSync(dotGit, 'utf8');
                    const match = content.match(/^\s*gitdir:\s*(.+?)\s*$/m);
                    if (match) {
                        const resolvedGitDir = path.resolve(dir, match[1]);
                        const worktreeSplit = resolvedGitDir.split(/[\\/]worktrees[\\/]/i);
                        if (worktreeSplit.length > 1 && worktreeSplit[0]) {
                            return path.dirname(worktreeSplit[0]);
                        }
                    }
                    return dir;
                }
            }
        } catch {
            // Stop walking on permission errors
            return path.resolve(workspacePath);
        }

        const parent = path.dirname(dir);
        if (parent === dir) {
            return path.resolve(workspacePath);
        }
        dir = parent;
    }
}

/**
 * Encodes a filesystem path into Claude Code's `~/.claude/projects/<encoded>` folder name.
 * Replaces every character outside `[a-zA-Z0-9-]` with `-`.
 */
export function encodeClaudeProjectDirName(projectRoot: string): string {
    return path.resolve(projectRoot).replace(/[^a-zA-Z0-9-]/g, '-');
}

function countTopicFiles(memoryDir: string): number {
    try {
        return fs.readdirSync(memoryDir)
            .filter(name => /\.md$/i.test(name) && name.toLowerCase() !== 'memory.md')
            .length;
    } catch {
        return 0;
    }
}

function buildLocation(memoryDir: string): ClaudeMemoryLocation {
    const resolvedDir = path.resolve(memoryDir);
    const indexPath = path.join(resolvedDir, 'MEMORY.md');
    const exists = fs.existsSync(resolvedDir);
    let hasIndex = false;
    if (exists && fs.existsSync(indexPath)) {
        try {
            hasIndex = fs.readFileSync(indexPath, 'utf8').trim().length > 0;
        } catch {
            hasIndex = false;
        }
    }
    const topicCount = exists ? countTopicFiles(resolvedDir) : 0;
    return {
        memoryDir: resolvedDir,
        indexPath,
        exists,
        hasIndex,
        topicCount
    };
}

/**
 * Resolves the Claude Code auto-memory directory for a workspace.
 * Checks (in precedence order):
 *   1. `CLAUDE_CODE_PROJECT_DIR_NAME` + `CLAUDE_CONFIG_DIR`
 *   2. `autoMemoryDirectory` in workspace `.claude/settings.local.json`,
 *      `.claude/settings.json`, or user `~/.claude/settings.json`
 *   3. `<claudeConfigDir>/projects/<encoded-git-main-root>/memory`
 */
export function resolveClaudeProjectMemoryDir(
    workspacePath: string,
    options: ResolveMemoryOptions = {}
): ClaudeMemoryLocation {
    const homeDir = options.homeDir ?? os.homedir();
    const env = options.env ?? process.env;
    const platform = options.platform ?? process.platform;
    const claudeConfigDir = env.CLAUDE_CONFIG_DIR
        ? expandHome(env.CLAUDE_CONFIG_DIR, homeDir)
        : path.join(homeDir, '.claude');

    // 1. Explicit custom project dir override (Claude Code v2.1.234+)
    if (env.CLAUDE_CODE_PROJECT_DIR_NAME && env.CLAUDE_CONFIG_DIR) {
        return buildLocation(path.join(claudeConfigDir, 'projects', env.CLAUDE_CODE_PROJECT_DIR_NAME, 'memory'));
    }

    // 2. autoMemoryDirectory in project-local, project, or user settings.json
    const settingsCandidates = [
        path.join(workspacePath, '.claude', 'settings.local.json'),
        path.join(workspacePath, '.claude', 'settings.json'),
        path.join(claudeConfigDir, 'settings.json')
    ];
    for (const settingsFile of settingsCandidates) {
        const customDir = readAutoMemoryDirectorySetting(settingsFile);
        if (customDir) {
            return buildLocation(expandHome(customDir, homeDir));
        }
    }

    // 3. Standard encoded git main root under ~/.claude/projects/
    const projectRoot = resolveGitMainRoot(workspacePath);
    const encoded = encodeClaudeProjectDirName(projectRoot);
    const projectsRoot = path.join(claudeConfigDir, 'projects');

    // On Windows, Claude Code may have used either `c--...` or `C--...` depending on
    // the host's drive-letter casing. Prefer an existing case-insensitive match.
    let folderName = encoded;
    if (platform === 'win32' && fs.existsSync(projectsRoot)) {
        try {
            const lowerTarget = encoded.toLowerCase();
            const matched = fs.readdirSync(projectsRoot)
                .find(entry => entry.toLowerCase() === lowerTarget);
            if (matched) {
                folderName = matched;
            }
        } catch {
            // Fall back to encoded name
        }
    }

    return buildLocation(path.join(projectsRoot, folderName, 'memory'));
}

/**
 * Checks whether the workspace already configures its own Antigravity SessionStart
 * hook for shared MEMORY.md injection (e.g., `.agents/hooks.json`), so the plugin
 * does not inject a duplicate copy into the first turn.
 */
export function workspaceHasMemorySessionHook(workspacePath: string): boolean {
    const candidates = [
        path.join(workspacePath, '.agents', 'hooks.json'),
        path.join(workspacePath, '.agent', 'hooks.json')
    ];
    for (const hookFile of candidates) {
        try {
            if (!fs.existsSync(hookFile)) {
                continue;
            }
            const raw = fs.readFileSync(hookFile, 'utf8');
            if (/SessionStart/i.test(raw) && /(session_start_memory|MEMORY\.md|shared-memory)/i.test(raw)) {
                return true;
            }
        } catch {
            // Ignore unreadable hook files
        }
    }
    return false;
}

/**
 * Builds the hot-layer shared memory prompt block to prepend on the first message
 * of an Antigravity conversation when `agy.shareClaudeMemory` is enabled.
 */
export function buildSharedMemoryPromptPrefix(
    workspacePath: string,
    options: ResolveMemoryOptions & { maxLines?: number; maxChars?: number } = {}
): HotMemoryPromptResult {
    const location = resolveClaudeProjectMemoryDir(workspacePath, options);

    if (workspaceHasMemorySessionHook(workspacePath)) {
        debugLog('AgyMemoryBridge', 'Workspace already defines a SessionStart memory hook; skipping duplicate hot injection', {
            workspacePath,
            memoryDir: location.memoryDir
        });
        return { prefix: '', skippedReason: 'workspace-hook', location };
    }

    if (!location.hasIndex) {
        return { prefix: '', skippedReason: location.exists ? 'empty-index' : 'no-index', location };
    }

    try {
        const raw = fs.readFileSync(location.indexPath, 'utf8');
        const nonEmptyLines = raw
            .split(/\r?\n/)
            .map(ln => ln.trimEnd())
            .filter(ln => ln.trim().length > 0);

        if (nonEmptyLines.length === 0) {
            return { prefix: '', skippedReason: 'empty-index', location };
        }

        const maxLines = options.maxLines ?? SHARED_MEMORY_MAX_LINES;
        const maxChars = options.maxChars ?? SHARED_MEMORY_MAX_CHARS;

        let truncated = nonEmptyLines.length > maxLines;
        let body = nonEmptyLines.slice(0, maxLines).join('\n');
        if (body.length > maxChars) {
            body = body.slice(0, maxChars);
            truncated = true;
        }
        if (truncated) {
            body += `\n...(truncated; read full index at "${location.indexPath}" or search topic files in "${location.memoryDir}")`;
        }

        const topicNote = location.topicCount > 0
            ? ` (${location.topicCount} topic file(s) available on demand)`
            : '';

        const prefix =
            `[SHARED CLAUDE PROJECT MEMORY — Hot index from "${location.indexPath}"${topicNote}:\n` +
            `${body}\n` +
            `For deeper historical details, read topic .md files in "${location.memoryDir}". Save durable learnings back to that directory in Claude Code format and update MEMORY.md.]\n\n`;

        debugLog('AgyMemoryBridge', 'Injected shared Claude MEMORY.md hot index for Antigravity turn', {
            indexPath: location.indexPath,
            linesIncluded: Math.min(nonEmptyLines.length, maxLines),
            totalLines: nonEmptyLines.length,
            topicCount: location.topicCount,
            truncated
        });

        return { prefix, location };
    } catch (error) {
        debugError('AgyMemoryBridge', 'Failed reading shared Claude MEMORY.md', error);
        return { prefix: '', skippedReason: 'read-error', location };
    }
}
