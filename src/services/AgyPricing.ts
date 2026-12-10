/**
 * AgyPricing - estimated USD cost of an Antigravity (agy) turn.
 *
 * `agy` runs on the Antigravity subscription and reports no cost, only token
 * usage. To keep the per-request stats line comparable with Claude Code, the
 * turn is priced at the public API list price of the model that served it
 * (Google AI Studio / Vertex "Model Garden" pricing page, standard paid tier,
 * global endpoint, 2026-12-06; Gemini 4 Carbon uses the post-2026-12-01 rate).
 *
 * agy usage semantics (verified on 1.5.25):
 *   - `output_tokens` excludes `thinking_tokens` (`total_tokens = input + output`),
 *     while Google bills thinking as output -> both are charged at the output price;
 *   - `cache_read_tokens` is the cached part of the prompt that is NOT included in
 *     `input_tokens` (Claude-style), charged at the cache-read price;
 *   - there is no cache-write field.
 */

export interface AgyModelPrice {
    /** USD per 1M uncached input tokens */
    input: number;
    /** USD per 1M output tokens (thinking included) */
    output: number;
    /** USD per 1M cached input tokens */
    cacheRead: number;
}

export interface AgyUsageTokens {
    input_tokens?: number;
    output_tokens?: number;
    thinking_tokens?: number;
    cache_read_tokens?: number;
}

/**
 * Longest prefix first: `agy models` slugs may carry an effort suffix
 * (`gemini-4-neon-high`) and `init.model` may report the bare id.
 * Claude rows mirror ClaudeChatProvider.MODEL_PRICING / CACHE_READ_MULTIPLIERS
 * so a Claude model costs the same whichever engine ran it.
 */
const AGY_MODEL_PRICING: ReadonlyArray<readonly [string, AgyModelPrice]> = [
    ['gemini-4-hydrogen', { input: 1.50, output: 7.50, cacheRead: 0.075 }],
    ['gemini-4-carbon', { input: 4.00, output: 20.00, cacheRead: 0.20 }],
    ['gemini-4-neon', { input: 3.00, output: 15.00, cacheRead: 0.15 }],
    ['claude-opus-5-5', { input: 4.00, output: 20.00, cacheRead: 0.20 }],
    ['claude-sonnet-5-5', { input: 2.00, output: 10.00, cacheRead: 0.10 }],
    ['claude-opus-4-6', { input: 5.00, output: 25.00, cacheRead: 0.50 }],
    ['claude-sonnet-4-6', { input: 3.00, output: 15.00, cacheRead: 0.30 }],
];

/**
 * Returns the list price for an agy model id, or undefined when the model is unknown
 * (the caller then shows no cost rather than a wrong one).
 */
export function getAgyModelPrice(modelId: string | undefined): AgyModelPrice | undefined {
    if (!modelId) {
        return undefined;
    }
    const normalized = modelId.trim().toLowerCase();
    for (const [prefix, price] of AGY_MODEL_PRICING) {
        if (normalized === prefix || normalized.startsWith(prefix + '-')) {
            return price;
        }
    }
    return undefined;
}

function num(value: unknown): number {
    return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

/**
 * Estimated USD cost of one turn, or undefined when the model has no price entry.
 */
export function estimateAgyCostUsd(modelId: string | undefined, usage: AgyUsageTokens | undefined): number | undefined {
    const price = getAgyModelPrice(modelId);
    if (!price || !usage) {
        return undefined;
    }
    const input = num(usage.input_tokens);
    const output = num(usage.output_tokens) + num(usage.thinking_tokens);
    const cacheRead = num(usage.cache_read_tokens);
    return (input * price.input + output * price.output + cacheRead * price.cacheRead) / 1_000_000;
}
