/**
 * Translates Antigravity (`agy --output-format stream-json`) NDJSON events
 * into the Claude CLI stream-json event shapes expected by `MessageProcessor`.
 */

import { debugLog } from './DebugLogger';
import { AgyUsageTokens, estimateAgyCostUsd } from './AgyPricing';

const FAILURE_BANNER_RE = /^⚠?\s*(UNAUTHENTICATED \(code 401\)|INTERNAL \(code 500\)|UNAVAILABLE \(code 503\)|DEADLINE_EXCEEDED \(code 504\)|NOT_FOUND \(code 404\)|There was a network issue connecting to the server|Our servers are experiencing high traffic|Model produced invalid output)/i;
const EXIT_CODE_RE = /Command exited with code (\d+)\./;
const COMMAND_OUTPUT_SPLIT_RE = /Command output:\r?\n/;

interface PendingTextStep {
    stepIndex: number;
    text: string;
}

interface PendingThinkingStep {
    stepIndex: number;
    text: string;
}

interface MappedTool {
    name: string;
    input: Record<string, any>;
}

/**
 * Strips a leading `cwd` prefix from an absolute path using `init.cwd`,
 * without assuming Windows drive-letter casing.
 */
function stripCwdPrefix(value: unknown, cwd?: string): unknown {
    if (typeof value !== 'string' || !cwd) {
        return value;
    }
    const normCwd = cwd.replace(/[\\/]+$/, '');
    if (!normCwd) {
        return value;
    }
    const lowerVal = value.toLowerCase();
    const lowerCwd = normCwd.toLowerCase();
    if (lowerVal.startsWith(lowerCwd) && (value.length === normCwd.length || value[normCwd.length] === '\\' || value[normCwd.length] === '/')) {
        const rest = value.slice(normCwd.length).replace(/^[\\/]+/, '');
        return rest || '.';
    }
    return value;
}

function omitUndefined(obj: Record<string, any>): Record<string, any> {
    const clean: Record<string, any> = {};
    for (const [key, val] of Object.entries(obj)) {
        if (val !== undefined) {
            clean[key] = val;
        }
    }
    return clean;
}

/**
 * Maps an `agy` native tool name and parameters into the Claude tool name
 * and parameter keys recognized by `MessageProcessor` and the chat UI cards.
 */
export function mapAgyTool(toolName: string, rawParams: any, cwd?: string): MappedTool {
    const params = rawParams && typeof rawParams === 'object' ? rawParams : {};

    switch (toolName) {
        case 'read_file':
        case 'view_file': {
            const filePath = stripCwdPrefix(params.Path ?? params.AbsolutePath ?? params.file_path, cwd);
            const offset = params.StartLine ?? params.offset;
            return {
                name: 'Read',
                input: omitUndefined({
                    file_path: filePath,
                    offset,
                    __agyRaw: true
                })
            };
        }

        case 'write_file':
        case 'write_to_file': {
            const filePath = stripCwdPrefix(params.Path ?? params.TargetFile ?? params.file_path, cwd);
            return {
                name: 'Write',
                input: omitUndefined({ file_path: filePath })
            };
        }

        case 'replace_file_content':
        case 'edit_file':
        case 'sed_file': {
            const filePath = stripCwdPrefix(params.Path ?? params.TargetFile ?? params.file_path, cwd);
            return {
                name: 'Edit',
                input: omitUndefined({ file_path: filePath })
            };
        }

        case 'multi_replace_file_content': {
            const filePath = stripCwdPrefix(params.TargetFile ?? params.Path ?? params.file_path, cwd);
            return {
                name: 'MultiEdit',
                input: omitUndefined({ file_path: filePath })
            };
        }

        case 'run_command': {
            const command = params.CommandLine ?? params.command;
            const description = params.toolSummary ?? params.description;
            return {
                name: 'Bash',
                input: omitUndefined({
                    command,
                    description,
                    __agyRaw: true
                })
            };
        }

        case 'grep_search': {
            const pattern = params.Query ?? params.pattern;
            const searchPath = stripCwdPrefix(params.SearchPath ?? params.path, cwd);
            return {
                name: 'Grep',
                input: omitUndefined({
                    pattern,
                    path: searchPath
                })
            };
        }

        case 'find_by_name': {
            const pattern = params.Pattern ?? params.pattern;
            const searchDir = stripCwdPrefix(params.SearchDirectory ?? params.path, cwd);
            return {
                name: 'Glob',
                input: omitUndefined({
                    pattern,
                    path: searchDir
                })
            };
        }

        case 'list_dir': {
            const dirPath = stripCwdPrefix(params.DirectoryPath ?? params.path, cwd);
            return {
                name: 'LS',
                input: omitUndefined({ path: dirPath })
            };
        }

        case 'search_web': {
            return {
                name: 'WebSearch',
                input: omitUndefined({ query: params.query ?? params.Query })
            };
        }

        case 'read_url_content': {
            return {
                name: 'WebFetch',
                input: omitUndefined({ url: params.Url ?? params.url })
            };
        }

        case 'invoke_subagent':
        case 'browser_subagent': {
            return {
                name: 'Agent',
                input: omitUndefined({
                    description: params.Role ?? params.description,
                    prompt: params.Prompt ?? params.prompt
                })
            };
        }

        case 'update_steps':
        case 'todo_write':
        case 'manage_task': {
            const rawList = Array.isArray(params.steps)
                ? params.steps
                : Array.isArray(params.todos)
                    ? params.todos
                    : null;
            if (rawList) {
                const todos = rawList.map((item: any) => {
                    const content = item?.title ?? item?.content ?? item?.description ?? String(item ?? '');
                    const rawStatus = String(item?.status ?? '').toLowerCase();
                    const status = rawStatus === 'done' || rawStatus === 'completed'
                        ? 'completed'
                        : rawStatus === 'in_progress'
                            ? 'in_progress'
                            : 'pending';
                    return { content, status };
                });
                return {
                    name: 'TodoWrite',
                    input: { todos }
                };
            }
            return { name: toolName, input: omitUndefined(params) };
        }

        case 'call_mcp_tool': {
            const server = params.ServerName ?? params.serverName;
            const tool = params.ToolName ?? params.toolName;
            const mappedName = server && tool ? `mcp__${server}__${tool}` : toolName;
            const args = params.Arguments && typeof params.Arguments === 'object'
                ? params.Arguments
                : params;
            return {
                name: mappedName,
                input: omitUndefined(args)
            };
        }

        default: {
            const normalized = { ...params };
            if (normalized.file_path !== undefined) {
                normalized.file_path = stripCwdPrefix(normalized.file_path, cwd);
            }
            if (normalized.path !== undefined) {
                normalized.path = stripCwdPrefix(normalized.path, cwd);
            }
            return {
                name: toolName,
                input: omitUndefined(normalized)
            };
        }
    }
}

/**
 * Checks whether an `agy` SUCCESS response is actually a 1–2 line upstream failure banner.
 */
export function isAgyFailureBanner(response: string): boolean {
    const trimmed = response.trim();
    if (!trimmed) {
        return false;
    }
    const lineCount = trimmed.split(/\r?\n/).filter(l => l.trim().length > 0).length;
    if (lineCount > 2) {
        return false;
    }
    return FAILURE_BANNER_RE.test(trimmed);
}

/**
 * Stateful per-turn translator from `agy --output-format stream-json` NDJSON lines
 * to Claude-compatible `MessageProcessor` JSON events.
 */
export class AgyEventTranslator {
    private _conversationId: string | undefined;
    private _cwd: string | undefined;
    private _model: string | undefined;
    private _pendingResponse: PendingTextStep | undefined;
    private _pendingThinking: PendingThinkingStep | undefined;
    private _emittedToolSteps = new Set<number>();
    private _emittedCheckpointSteps = new Set<number>();
    private _emittedAnyText = false;
    private _seq = 0;
    // Sum of per-step usage, used to price the turn when `result.usage` is absent
    private _turnUsage: Required<AgyUsageTokens> = { input_tokens: 0, output_tokens: 0, thinking_tokens: 0, cache_read_tokens: 0 };

    constructor(private readonly _emit: (claudeEvent: any) => void) {}

    /**
     * Feeds one line of stdout from `agy`. Non-JSON lines are forwarded as plain text events.
     */
    public feed(rawLine: string): void {
        const line = rawLine.trim();
        if (!line) {
            return;
        }

        let obj: any;
        try {
            obj = JSON.parse(line);
        } catch {
            this._emit({ type: 'text', data: rawLine });
            return;
        }

        if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
            return;
        }

        const eventName = typeof obj.event === 'string'
            ? obj.event
            : typeof obj.type === 'string'
                ? obj.type
                : '';

        if (eventName === 'init' || eventName === 'initialized') {
            this._handleInit(obj);
        } else if (eventName === 'step_update' || eventName === 'step' || eventName === 'stepUpdate') {
            this._handleStepUpdate(obj);
        } else if (eventName === 'result' || eventName === 'done' || eventName === 'final') {
            this._handleResult(obj);
        } else {
            debugLog('AgyEventTranslator', 'Ignoring unknown agy event', { event: eventName });
        }
    }

    private _handleInit(obj: any): void {
        const inner = obj.init && typeof obj.init === 'object' ? obj.init : {};
        const cid = obj.conversation_id ?? inner.conversation_id;
        if (typeof cid === 'string' && cid) {
            this._conversationId = cid;
        }
        const model = inner.model ?? obj.model;
        if (typeof model === 'string' && model) {
            this._model = model;
        }
        const cwd = inner.cwd ?? obj.cwd;
        if (typeof cwd === 'string' && cwd) {
            this._cwd = cwd;
        }

        this._emit(omitUndefined({
            type: 'system',
            subtype: 'init',
            session_id: this._conversationId,
            model: this._model,
            tools: Array.isArray(inner.tools) ? inner.tools : undefined,
            cwd: this._cwd
        }));
    }

    private _handleStepUpdate(obj: any): void {
        const su = obj.step_update && typeof obj.step_update === 'object'
            ? obj.step_update
            : obj.stepUpdate && typeof obj.stepUpdate === 'object'
                ? obj.stepUpdate
                : obj;

        const cid = obj.conversation_id ?? su.conversation_id;
        if (typeof cid === 'string' && cid && !this._conversationId) {
            this._conversationId = cid;
        }

        const rawIdx = su.step_index ?? su.stepIndex;
        const stepIndex = typeof rawIdx === 'number' ? rawIdx : ++this._seq;
        const state = typeof su.state === 'string' ? su.state.toUpperCase() : '';
        const stepType = typeof su.step_type === 'string'
            ? su.step_type.toLowerCase()
            : typeof su.stepType === 'string'
                ? su.stepType.toLowerCase()
                : '';

        // Flush an earlier pending agent_response/thinking if a newer step index arrives
        if (this._pendingResponse && stepIndex > this._pendingResponse.stepIndex) {
            this._flushPendingResponse();
        }
        if (this._pendingThinking && stepIndex > this._pendingThinking.stepIndex) {
            this._flushPendingThinking();
        }

        if (
            stepType === 'user_input' ||
            stepType === 'title' ||
            stepType === 'system_message' ||
            stepType === 'error_message'
        ) {
            return;
        }

        if (stepType === 'checkpoint') {
            this._handleCheckpointStep(stepIndex, state, su);
            return;
        }

        if (stepType === 'thinking' || stepType === 'thought' || stepType === 'reasoning') {
            this._handleThinkingStep(stepIndex, state, su);
            return;
        }

        if (stepType === 'agent_response' || stepType === 'agent_text' || stepType === 'text') {
            this._handleAgentResponseStep(stepIndex, state, su);
            return;
        }

        if (stepType === 'tool' || stepType === 'tool_call' || stepType === 'tool_use') {
            this._handleToolStep(stepIndex, state, su);
            return;
        }

        debugLog('AgyEventTranslator', 'Ignoring unknown agy step_type', { stepType, stepIndex, state });
    }

    private _handleThinkingStep(stepIndex: number, state: string, su: any): void {
        const delta = typeof su.text_delta === 'string'
            ? su.text_delta
            : typeof su.text === 'string'
                ? su.text
                : '';
        if (!this._pendingThinking || this._pendingThinking.stepIndex !== stepIndex) {
            this._pendingThinking = { stepIndex, text: delta };
        } else {
            this._pendingThinking.text += delta;
        }
        if (state === 'DONE') {
            this._flushPendingThinking();
        }
    }

    private _flushPendingThinking(): void {
        const pending = this._pendingThinking;
        this._pendingThinking = undefined;
        if (!pending || !pending.text) {
            return;
        }
        this._emit({
            type: 'assistant',
            message: omitUndefined({
                id: `agy_thinking_${pending.stepIndex}`,
                role: 'assistant',
                model: this._model,
                content: [{ type: 'thinking', text: pending.text, thinking: pending.text }]
            })
        });
    }

    private _handleAgentResponseStep(stepIndex: number, state: string, su: any): void {
        const delta = typeof su.text_delta === 'string'
            ? su.text_delta
            : typeof su.text === 'string'
                ? su.text
                : '';

        if (!this._pendingResponse || this._pendingResponse.stepIndex !== stepIndex) {
            this._pendingResponse = { stepIndex, text: delta };
        } else {
            this._pendingResponse.text += delta;
        }

        if (state === 'DONE') {
            const usage = this._translateStepUsage(su.usage);
            this._flushPendingResponse(usage);
        }
    }

    /**
     * Translates an `agy` auto-compaction `checkpoint` step into Claude's
     * `system / compact_boundary` event so the UI renders the compaction divider.
     * Pre-compaction usage is folded into `_turnUsage` for cost estimation but NOT
     * emitted as an assistant message (the next `agent_response` reports post-compact occupancy).
     */
    private _handleCheckpointStep(stepIndex: number, state: string, su: any): void {
        if (state !== 'DONE' || this._emittedCheckpointSteps.has(stepIndex)) {
            return;
        }
        this._emittedCheckpointSteps.add(stepIndex);

        const usage = this._translateStepUsage(su.usage);
        const preTokens = usage
            ? (usage.input_tokens || 0) + (usage.cache_read_input_tokens || 0)
            : 0;

        debugLog('AgyEventTranslator', 'Translated agy checkpoint to compact_boundary', {
            stepIndex,
            preTokens
        });

        this._emit({
            type: 'system',
            subtype: 'compact_boundary',
            compact_metadata: {
                trigger: 'auto',
                pre_tokens: preTokens
            }
        });
    }

    private _flushPendingResponse(usage?: Record<string, number>): void {
        const pending = this._pendingResponse;
        this._pendingResponse = undefined;
        const stepIndex = pending ? pending.stepIndex : ++this._seq;
        const text = pending ? pending.text : '';

        if (!text && !usage) {
            return;
        }
        if (text) {
            this._emittedAnyText = true;
        }

        this._emit({
            type: 'assistant',
            message: omitUndefined({
                id: `agy_step_${stepIndex}`,
                role: 'assistant',
                model: this._model,
                content: text ? [{ type: 'text', text }] : [],
                usage
            })
        });
    }

    private _translateStepUsage(rawUsage: any): Record<string, number> | undefined {
        if (!rawUsage || typeof rawUsage !== 'object') {
            return undefined;
        }
        const inputTokens = typeof rawUsage.input_tokens === 'number' ? rawUsage.input_tokens : 0;
        const outputTokens = typeof rawUsage.output_tokens === 'number' ? rawUsage.output_tokens : 0;
        const thinkingTokens = typeof rawUsage.thinking_tokens === 'number' ? rawUsage.thinking_tokens : 0;
        const cacheReadTokens = typeof rawUsage.cache_read_tokens === 'number' ? rawUsage.cache_read_tokens : 0;
        this._turnUsage.input_tokens += inputTokens;
        this._turnUsage.output_tokens += outputTokens;
        this._turnUsage.thinking_tokens += thinkingTokens;
        this._turnUsage.cache_read_tokens += cacheReadTokens;
        return {
            input_tokens: inputTokens,
            // Claude's output_tokens include thinking; agy reports it separately, so fold it in
            output_tokens: outputTokens + thinkingTokens,
            cache_read_input_tokens: cacheReadTokens,
            cache_creation_input_tokens: 0
        };
    }

    /** Whole-turn usage: agy's `result.usage` (cumulative) when present, else the step sum. */
    private _resolveTurnUsage(resultUsage: any): AgyUsageTokens {
        if (resultUsage && typeof resultUsage === 'object'
            && typeof resultUsage.input_tokens === 'number'
            && typeof resultUsage.output_tokens === 'number') {
            return {
                input_tokens: resultUsage.input_tokens,
                output_tokens: resultUsage.output_tokens,
                thinking_tokens: typeof resultUsage.thinking_tokens === 'number' ? resultUsage.thinking_tokens : 0,
                cache_read_tokens: typeof resultUsage.cache_read_tokens === 'number' ? resultUsage.cache_read_tokens : 0
            };
        }
        return { ...this._turnUsage };
    }

    private _handleToolStep(stepIndex: number, state: string, su: any): void {
        const toolInfo = su.tool_info && typeof su.tool_info === 'object' ? su.tool_info : {};
        const rawToolName = typeof su.tool_name === 'string' && su.tool_name
            ? su.tool_name
            : typeof toolInfo.name === 'string' && toolInfo.name
                ? toolInfo.name
                : 'unknown_tool';
        const rawParams = toolInfo.parameters ?? toolInfo.input ?? toolInfo.args ?? {};
        const toolUseId = `agy_step_${stepIndex}`;

        const emitToolUseIfNeeded = () => {
            if (this._emittedToolSteps.has(stepIndex)) {
                return;
            }
            this._emittedToolSteps.add(stepIndex);
            const mapped = mapAgyTool(rawToolName, rawParams, this._cwd);
            this._emit({
                type: 'assistant',
                message: omitUndefined({
                    id: `agy_tool_${stepIndex}`,
                    role: 'assistant',
                    model: this._model,
                    content: [{
                        type: 'tool_use',
                        id: toolUseId,
                        name: mapped.name,
                        input: mapped.input
                    }]
                })
            });
        };

        if (state === 'ACTIVE' || state === 'RUNNING') {
            emitToolUseIfNeeded();
            return;
        }

        if (state === 'DONE' || state === 'ERROR' || state === 'CANCELLED' || state === 'CANCELED') {
            emitToolUseIfNeeded();

            let isError = state !== 'DONE';
            let content: string;

            if (isError) {
                const errObj = toolInfo.error;
                if (typeof errObj === 'string' && errObj) {
                    content = errObj;
                } else if (errObj && typeof errObj === 'object' && typeof errObj.message === 'string' && errObj.message) {
                    content = errObj.message;
                } else {
                    content = state === 'ERROR' ? 'Tool execution failed' : 'Tool execution cancelled';
                }
            } else {
                const rawOut = toolInfo.output;
                content = typeof rawOut === 'string'
                    ? rawOut
                    : rawOut !== undefined && rawOut !== null
                        ? JSON.stringify(rawOut, null, 2)
                        : '';

                if (rawToolName === 'run_command' && content) {
                    const exitMatch = content.match(EXIT_CODE_RE);
                    if (exitMatch && parseInt(exitMatch[1], 10) !== 0) {
                        isError = true;
                    }
                    const splitMatch = COMMAND_OUTPUT_SPLIT_RE.exec(content);
                    if (splitMatch) {
                        content = content.slice(splitMatch.index + splitMatch[0].length);
                    }
                }
            }

            this._emit({
                type: 'user',
                message: {
                    role: 'user',
                    content: [{
                        type: 'tool_result',
                        tool_use_id: toolUseId,
                        content,
                        is_error: isError
                    }]
                }
            });
        }
    }

    private _handleResult(obj: any): void {
        this._flushPendingThinking();
        this._flushPendingResponse();

        const r = obj.result && typeof obj.result === 'object' ? obj.result : obj;
        const cid = typeof r.conversation_id === 'string' && r.conversation_id
            ? r.conversation_id
            : this._conversationId;
        if (cid) {
            this._conversationId = cid;
        }

        const status = typeof r.status === 'string' ? r.status.toUpperCase() : 'SUCCESS';
        const response = typeof r.response === 'string' ? r.response : '';
        const durationSeconds = typeof r.duration_seconds === 'number' ? r.duration_seconds : 0;
        const numTurns = typeof r.num_turns === 'number' ? r.num_turns : 1;
        const deniedActions = Array.isArray(r.denied_actions) ? r.denied_actions : [];
        const isBanner = status === 'SUCCESS' && isAgyFailureBanner(response);

        if (!this._emittedAnyText && response && !isBanner) {
            this._emittedAnyText = true;
            this._emit({
                type: 'assistant',
                message: omitUndefined({
                    id: 'agy_result_text',
                    role: 'assistant',
                    model: this._model,
                    content: [{ type: 'text', text: response }]
                })
            });
        }

        if (deniedActions.length > 0) {
            const labels = deniedActions.map((a: any) => {
                const display = typeof a?.display_name === 'string' ? a.display_name : '';
                const action = typeof a?.action === 'string' ? a.action : '';
                if (display && action && display.toLowerCase() !== action.toLowerCase()) {
                    return `${display} (${action})`;
                }
                return display || action || 'unknown action';
            });
            const deniedMessage = `⛔ Antigravity blocked: ${labels.join(', ')}. Headless mode cannot prompt for tool permissions — set "claudeCodeChatUI.agy.permissionMode" to "skip" in Settings, or add an allow-rule under permissions.allow in ~/.gemini/antigravity-cli/settings.json.`;
            this._emit({
                type: 'assistant',
                message: omitUndefined({
                    id: 'agy_denied',
                    role: 'assistant',
                    model: this._model,
                    content: [{ type: 'text', text: deniedMessage }]
                })
            });
        }

        if (isBanner) {
            this._emit({
                type: 'error',
                error: response.trim()
            });
        }

        const isError = status !== 'SUCCESS';
        if (isError && !isBanner) {
            const rawError = typeof r.error === 'string' && r.error.trim()
                ? r.error.trim()
                : typeof r.error_message === 'string' && r.error_message.trim()
                    ? r.error_message.trim()
                    : typeof r.message === 'string' && r.message.trim()
                        ? r.message.trim()
                        : response.trim() || `Antigravity request failed (status: ${status})`;
            this._emit({
                type: 'error',
                error: rawError
            });
        }
        // Priced at the model's public API list price (see AgyPricing); undefined for unknown models
        const turnUsage = this._resolveTurnUsage(r.usage);
        const totalCostUsd = estimateAgyCostUsd(this._model, turnUsage);
        if (totalCostUsd === undefined && this._model) {
            debugLog('AgyEventTranslator', 'No price entry for agy model; cost omitted', { model: this._model });
        }
        this._emit(omitUndefined({
            type: 'result',
            subtype: isError ? 'error' : 'success',
            session_id: this._conversationId,
            duration_ms: Math.round(durationSeconds * 1000),
            num_turns: numTurns,
            is_error: isError,
            total_cost_usd: totalCostUsd,
            usage: {
                input_tokens: turnUsage.input_tokens ?? 0,
                output_tokens: (turnUsage.output_tokens ?? 0) + (turnUsage.thinking_tokens ?? 0),
                cache_read_input_tokens: turnUsage.cache_read_tokens ?? 0,
                cache_creation_input_tokens: 0
            }
        }));
    }
}
