/**
 * Constants for Claude Code Chat VS Code Extension
 */

/**
 * Valid model names for Claude
 */
export const VALID_MODELS = [
    // 'opus' / 'sonnet' aliases were removed in v4.1.8; saved selections migrate to 'default'
    'default',
    'opusplan',                       // Opus Plan hybrid mode
    'claude-fable-5-2',               // Fable 5.2 - Latest flagship (Mythos-class), 1M context; requires CLI >= 2.1.321
    'claude-fable-5-1',               // Fable 5.1 - Previous flagship (Mythos-class), 1M context; requires CLI >= 2.1.257 per docs (2.1.251 observed in a real error)
    'claude-fable-5',                 // Fable 5 - 5th-gen flagship (Mythos-class), 1M context; requires CLI >= 2.1.170
    'claude-opus-5-5',                // Opus 5.5 - Latest Opus flagship, 1M context; requires CLI >= 2.1.280
    'claude-opus-5',                  // Opus 5 - Legacy Opus flagship, 1M context; requires CLI >= 2.1.219
    'claude-opus-4-8',                // Opus 4.8 - Latest flagship with adaptive thinking & enhanced reliability
    'claude-opus-4-7',                // Opus 4.7 - Legacy (back in the picker since v4.1.8)
    'claude-opus-4-6',                // Opus 4.6 - Previous flagship with Adaptive Thinking
    'claude-opus-4-5-20251101',       // Opus 4.5 - Legacy (in the picker since v4.1.8, hidden by default)
    'claude-sonnet-5-5',              // Sonnet 5.5 - Latest Sonnet, 1M context; requires CLI >= 2.1.284
    'claude-sonnet-5',                // Sonnet 5 - Previous Sonnet, new tokenizer; requires CLI >= 2.1.197
    'claude-sonnet-4-6',              // Sonnet 4.6 - Latest intelligent model
    'claude-sonnet-4-5-20250929',     // Sonnet 4.5 - Legacy (in the picker since v4.1.8, hidden by default)
    'claude-haiku-5-5',               // Haiku 5.5 - Latest Haiku, 1M context, tiered pricing; requires CLI >= 2.1.293
    'claude-haiku-4-5-20251001'       // Haiku 4.5
] as const;
export type ValidModel = typeof VALID_MODELS[number];

/**
 * Active backend CLI engine
 */
export type ChatEngine = 'claude' | 'agy';

/**
 * Last known usage of one subscription limit window (5-hour or weekly),
 * shared by Claude CLI rate_limit_event and Antigravity `agy usage`.
 */
export interface RateLimitWindowState {
    utilization: number;            // 0-1 share of the window's limit already used
    status: string;                 // allowed | allowed_warning | rejected
    resetsAt?: number;              // Unix seconds; past it the webview shows 0%
    updatedAt: number;              // ms timestamp of the event
}

/**
 * Model ID to display name mapping (single source of truth)
 */
export const MODEL_DISPLAY_NAMES: Record<string, string> = {
    'opus': 'Opus',
    'claude-fable-5-2': 'Fable 5.2',
    'claude-fable-5-1': 'Fable 5.1',
    'claude-fable-5': 'Fable 5',
    'claude-opus-5-5': 'Opus 5.5',
    'claude-opus-5': 'Opus 5',
    'claude-opus-4-8': 'Opus 4.8',
    'claude-opus-4-7': 'Opus 4.7',
    'claude-opus-4-6': 'Opus 4.6',
    'claude-opus-4-5-20251101': 'Opus 4.5',           // Kept for historical session display
    'claude-opus-4-20250514': 'Opus 4',
    'claude-3-opus-20240229': 'Claude 3 Opus',
    'opusplan': 'Opus Plan',
    'sonnet': 'Sonnet',
    'claude-sonnet-5-5': 'Sonnet 5.5',
    'claude-sonnet-5': 'Sonnet 5',
    'claude-sonnet-4-6': 'Sonnet 4.6',
    'claude-sonnet-4-5-20250929': 'Sonnet 4.5',
    'claude-sonnet-4-20250514': 'Sonnet 4',
    'claude-3-5-sonnet-20241022': 'Sonnet 3.5',
    'claude-haiku-5-5': 'Haiku 5.5',
    'claude-haiku-4-5-20251001': 'Haiku 4.5',
    'default': 'Default'
};

/**
 * Effort levels accepted by `claude --effort` (ultracode is intentionally not offered)
 */
export const EFFORT_LEVELS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
export type EffortLevel = typeof EFFORT_LEVELS[number];

/**
 * Effort support per model (docs/md/claude-code/model-config.md, "Adjust effort level"):
 * - 'all':      low / medium / high / xhigh / max
 * - 'no-xhigh': Opus 4.6 and Sonnet 4.6 have no xhigh (the CLI would run it as high)
 * - 'none':     the model does not support effort (Haiku 4.5, Opus 4.5, Sonnet 4.5)
 * - 'cli':      the actual model is unknown to the plugin; effort is left to the CLI's /effort setting
 */
export type EffortSupport = 'all' | 'no-xhigh' | 'none' | 'cli';

export interface PickerModelInfo {
    id: string;
    effort: EffortSupport;
    /** Model default when no level is set; null when it depends on the resolved model */
    defaultEffort: EffortLevel | null;
    /** Hidden from the picker until the user turns it on in Config (older models) */
    defaultHidden?: boolean;
}

/**
 * Models offered in the model picker, in display order. Must match the radio list in
 * getBodyContent.ts. Fable 5.2, Opus 5.5, Sonnet 5.5 and Haiku 5.5 default to medium, Opus 4.7 to xhigh,
 * every other effort-capable model to high.
 */
export const PICKER_MODELS: readonly PickerModelInfo[] = [
    { id: 'claude-fable-5-2', effort: 'all', defaultEffort: 'medium' },
    { id: 'claude-fable-5-1', effort: 'all', defaultEffort: 'high' },
    { id: 'claude-fable-5', effort: 'all', defaultEffort: 'high', defaultHidden: true },
    { id: 'claude-opus-5-5', effort: 'all', defaultEffort: 'medium' },
    { id: 'claude-opus-5', effort: 'all', defaultEffort: 'high' },
    { id: 'claude-opus-4-8', effort: 'all', defaultEffort: 'high' },
    { id: 'claude-opus-4-7', effort: 'all', defaultEffort: 'xhigh' },
    { id: 'claude-opus-4-6', effort: 'no-xhigh', defaultEffort: 'high' },
    { id: 'claude-opus-4-5-20251101', effort: 'none', defaultEffort: null, defaultHidden: true },
    { id: 'opusplan', effort: 'all', defaultEffort: null },            // Opus + Sonnet phases share one level
    { id: 'claude-sonnet-5-5', effort: 'all', defaultEffort: 'medium' },
    { id: 'claude-sonnet-5', effort: 'all', defaultEffort: 'high' },
    { id: 'claude-sonnet-4-6', effort: 'no-xhigh', defaultEffort: 'high' },
    { id: 'claude-sonnet-4-5-20250929', effort: 'none', defaultEffort: null, defaultHidden: true },
    { id: 'claude-haiku-5-5', effort: 'all', defaultEffort: 'medium' },
    { id: 'claude-haiku-4-5-20251001', effort: 'none', defaultEffort: null },
    { id: 'default', effort: 'cli', defaultEffort: null }
];

/**
 * Whether the plugin may pass `--effort <level>` for this model
 */
/**
 * Antigravity (agy CLI) model metadata.
 * `effort` is kept as 'all' for PickerModelInfo compatibility; actual allowed levels
 * are governed by `efforts` (null = fixed model, no --effort flag).
 */
export interface AgyModelInfo extends PickerModelInfo {
    group: 'gemini' | 'claude_gpt';
    label: string;
    efforts: EffortLevel[] | null;
}

/**
 * Fallback Antigravity model catalog when `agy models` has not been fetched yet or fails.
 * Source: local `agy models` output on agy 1.5.25 (2026-12-06).
 */
export const AGY_FALLBACK_MODELS: readonly AgyModelInfo[] = [
    { id: 'gemini-4-neon', label: 'Gemini 4 Neon', group: 'gemini', effort: 'all', efforts: ['low', 'medium', 'high', 'xhigh'], defaultEffort: 'high' },
    { id: 'gemini-4-carbon', label: 'Gemini 4 Carbon', group: 'gemini', effort: 'all', efforts: ['low', 'medium', 'high'], defaultEffort: 'medium' },
    { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen', group: 'gemini', effort: 'all', efforts: ['low', 'medium', 'high', 'xhigh'], defaultEffort: 'high' },
    { id: 'claude-opus-5-5', label: 'Claude Opus 5.5', group: 'claude_gpt', effort: 'all', efforts: ['low', 'medium', 'high'], defaultEffort: 'medium' },
    { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', group: 'claude_gpt', effort: 'all', efforts: ['low', 'medium', 'high'], defaultEffort: 'medium' },
    { id: 'gemini-pro-orchestrator-neon', label: 'Orchestrator (Neon)', group: 'gemini', effort: 'all', efforts: null, defaultEffort: null, defaultHidden: true },
    { id: 'gemini-pro-orchestrator', label: 'Orchestrator (Carbon)', group: 'gemini', effort: 'all', efforts: null, defaultEffort: null, defaultHidden: true },
    { id: 'gemini-pro-orchestrator-argon', label: 'Orchestrator (Argon)', group: 'gemini', effort: 'all', efforts: null, defaultEffort: null, defaultHidden: true }
];

function isEffortLevelSupportedIn(
    models: readonly PickerModelInfo[],
    modelId: string,
    level: string
): level is EffortLevel {
    if (!(EFFORT_LEVELS as readonly string[]).includes(level)) {
        return false;
    }
    const info = models.find(m => m.id === modelId);
    if (!info || info.effort === 'none' || info.effort === 'cli') {
        return false;
    }
    return !(info.effort === 'no-xhigh' && level === 'xhigh');
}

/**
 * Whether the plugin may pass `--effort <level>` for this Claude model
 */
export function isEffortLevelSupported(modelId: string, level: string): level is EffortLevel {
    return isEffortLevelSupportedIn(PICKER_MODELS, modelId, level);
}

/**
 * Whether the plugin may pass `--effort <level>` for an Antigravity (agy) model.
 * Uses the model's explicit `efforts` array (null means no effort flag is accepted).
 */
export function isAgyEffortSupported(
    models: readonly AgyModelInfo[],
    modelId: string,
    level: string
): level is EffortLevel {
    if (!(EFFORT_LEVELS as readonly string[]).includes(level)) {
        return false;
    }
    const info = models.find(m => m.id === modelId);
    if (!info || !info.efforts) {
        return false;
    }
    return info.efforts.includes(level as EffortLevel);
}

/**
 * Tool status mapping for displaying human-readable status messages
 */
export const TOOL_STATUS_MAP: Record<string, string> = {
    // Core tools (v2.1.72+)
    'Agent': 'Launching subagent',
    'Task': 'Launching subagent',              // Legacy alias for Agent
    'Bash': 'Executing command',
    'Read': 'Reading file',
    'Edit': 'Editing file',
    'Write': 'Writing file',
    'Grep': 'Searching files',
    'Glob': 'Finding files',
    'TodoWrite': 'Updating tasks',
    'WebFetch': 'Fetching web content',
    'WebSearch': 'Searching web',
    'NotebookEdit': 'Editing notebook',
    'ToolSearch': 'Loading tool definitions',
    'PowerShell': 'Executing PowerShell',
    'LSP': 'Querying language server',
    'Monitor': 'Monitoring output',
    'Workflow': 'Running workflow',
    // Task list (replaces TodoWrite unless CLAUDE_CODE_ENABLE_TASKS=0)
    'TaskCreate': 'Creating task',
    'TaskUpdate': 'Updating task',
    'TaskList': 'Listing tasks',
    'TaskGet': 'Reading task',
    // Background tasks & agents
    'TaskStop': 'Stopping task',
    'SendMessage': 'Messaging agent',
    'ListAgents': 'Listing agents',
    // Scheduling & notifications
    'CronCreate': 'Scheduling task',
    'CronDelete': 'Cancelling scheduled task',
    'CronList': 'Listing scheduled tasks',
    'ScheduleWakeup': 'Scheduling next run',
    'PushNotification': 'Sending notification',
    'SendUserFile': 'Sending file',
    // MCP helpers
    'WaitForMcpServers': 'Waiting for MCP servers',
    'ListMcpResourcesTool': 'Listing MCP resources',
    'ReadMcpResourceTool': 'Reading MCP resource',
    // User interaction
    'AskUserQuestion': 'Waiting for user input',
    'Skill': 'Executing skill',
    // Plan mode
    'EnterPlanMode': 'Entering plan mode',
    'ExitPlanMode': 'Exiting plan mode',
    // Worktree isolation
    'EnterWorktree': 'Creating worktree',
    'ExitWorktree': 'Exiting worktree',
    // Legacy tools (may still appear in older sessions)
    'TaskOutput': 'Getting task output',        // Removed in CLI 2.1.277
    'MultiEdit': 'Editing multiple files',
    'KillShell': 'Stopping background task',
    'NotebookRead': 'Reading notebook',
    'LS': 'Listing directory',
    // MCP tools
    'mcp__context7__resolve-library-id': 'Resolving library via Context7',
    'mcp__context7__query-docs': 'Querying docs via Context7',
    // Antigravity (agy 1.5.25) native tool names (fallback when not mapped to a Claude tool name)
    'view_file': 'Reading file',
    'read_file': 'Reading file',
    'write_to_file': 'Writing file',
    'write_file': 'Writing file',
    'replace_file_content': 'Editing file',
    'multi_replace_file_content': 'Editing file',
    'sed_file': 'Editing file',
    'run_command': 'Executing command',
    'grep_search': 'Searching',
    'find_by_name': 'Finding files',
    'list_dir': 'Listing directory',
    'search_web': 'Searching web',
    'read_url_content': 'Fetching URL',
    'invoke_subagent': 'Launching subagent',
    'browser_subagent': 'Launching subagent',
    'manage_task': 'Updating tasks',
    'call_mcp_tool': 'Calling MCP tool',
    'notebook_edit': 'Editing notebook',
    'generate_image': 'Generating image',
    'schedule': 'Scheduling'
};

/**
 * Default tool status when no specific mapping exists
 */
export const DEFAULT_TOOL_STATUS = 'Processing';

/**
 * Read tool default limits to prevent large file errors
 */
export const READ_TOOL_DEFAULTS = {
    DEFAULT_OFFSET: 0,
    DEFAULT_LIMIT: 2000,
    CONSERVATIVE_LIMIT: 500
} as const;

/**
 * File size limits
 */
export const FILE_SIZE_LIMITS = {
    WARNING_THRESHOLD: 1024 * 1024, // 1MB
    MAX_DISPLAY_SIZE: 1024 * 1024   // 1MB
} as const;

/**
 * Per-model context window sizes (tokens).
 *
 * Data source: official model docs as of 2026-07 (manually maintained,
 * no online fetching by design — see PRD updatePRDv18 §6).
 * Keys are normalized model IDs (no date suffix, no "[1m]" suffix);
 * lookups fall back to prefix matching via getModelContextWindow().
 */
export const MODEL_CONTEXT_WINDOWS: Record<string, number> = {
    // 1M-context models
    'claude-fable-5-2': 1_000_000,
    'claude-fable-5-1': 1_000_000,
    'claude-fable-5': 1_000_000,
    // NOTE: '-5-5' keys must stay before their '-5' siblings — prefix fallback iterates insertion order
    'claude-sonnet-5-5': 1_000_000,
    'claude-sonnet-5': 1_000_000,
    'claude-haiku-5-5': 1_000_000,
    'claude-opus-5-5': 1_000_000,
    'claude-opus-5': 1_000_000,
    'claude-opus-4-8': 1_000_000,
    'claude-opus-4-7': 1_000_000,
    'claude-opus-4-6': 1_000_000,
    'claude-sonnet-4-6': 1_000_000,
    // 200K-context models
    'claude-opus-4-5': 200_000,
    'claude-sonnet-4-5': 200_000,
    'claude-haiku-4-5': 200_000,
    // Antigravity Gemini 4 models (agy 1.5.25, 2026-12-06)
    'gemini-4-neon': 1_000_000,
    'gemini-4-carbon': 1_000_000,
    'gemini-4-hydrogen': 1_000_000,
    'gemini-pro-orchestrator': 1_000_000
};

/**
 * Fallback context window for unknown models (tokens)
 */
export const DEFAULT_CONTEXT_WINDOW = 200_000;

/**
 * Normalize a model ID for table lookups:
 * - strips a trailing "[1m]" context suffix (defensive — window lookups
 *   normally happen before suffix injection)
 * - strips a trailing date suffix like "-20251001"
 */
export function normalizeModelId(modelId: string): string {
    return modelId
        .replace(/\[1m\]$/i, '')
        .replace(/-\d{8}$/, '')
        .replace(/-(low|medium|high|xhigh)$/, '');
}

/**
 * Resolve the context window size (tokens) for a model ID.
 * Lookup order: exact match → normalized match → prefix match
 * (table key is a prefix of the normalized ID) → DEFAULT_CONTEXT_WINDOW.
 */
export function getModelContextWindow(modelId: string): number {
    const exact = MODEL_CONTEXT_WINDOWS[modelId];
    if (exact !== undefined) {
        return exact;
    }

    const normalized = normalizeModelId(modelId);
    const normalizedMatch = MODEL_CONTEXT_WINDOWS[normalized];
    if (normalizedMatch !== undefined) {
        return normalizedMatch;
    }

    for (const [key, window] of Object.entries(MODEL_CONTEXT_WINDOWS)) {
        if (normalized.startsWith(key)) {
            return window;
        }
    }

    return DEFAULT_CONTEXT_WINDOW;
}

/**
 * Whether the model supports a 1M-token context window
 * (used to decide "[1m]" suffix injection at CLI spawn time)
 */
export function isOneMillionContextModel(modelId: string): boolean {
    return getModelContextWindow(modelId) === 1_000_000;
}