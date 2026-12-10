/**
 * Integration probe for Milestone 1 Antigravity (`agy` CLI) backend modules.
 * Usage: npm run compile && node scripts/probe-agy.js
 */

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const cp = require('child_process');
const Module = require('module');

// Intercept `vscode` before loading compiled extension modules.
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
    if (request === 'vscode') {
        return {
            workspace: {
                getConfiguration: () => ({
                    get: (key, defaultValue) => {
                        const envKey = 'PROBE_' + String(key).toUpperCase().replace(/[^A-Z0-9]/g, '_');
                        if (process.env[envKey] !== undefined) {
                            return process.env[envKey];
                        }
                        return defaultValue;
                    }
                }),
                workspaceFolders: []
            },
            window: {
                createOutputChannel: () => ({
                    appendLine: () => {},
                    show: () => {},
                    dispose: () => {}
                })
            }
        };
    }
    return originalLoad.apply(this, arguments);
};

const {
    getModelContextWindow,
    normalizeModelId,
    isEffortLevelSupported
} = require('../out/utils/constants');
const { resolveAgyExecutable, resetAgyExecutableCache } = require('../out/services/AgyCli');
const { AgyModelCatalog, isUnauthenticatedFallback } = require('../out/services/AgyModelCatalog');
const { AgyUsageService, parseUsageOutput } = require('../out/services/AgyUsageService');
const { AgyEventTranslator } = require('../out/services/AgyEventTranslator');
const { AgyProcessService } = require('../out/services/AgyProcessService');

function createMockMemento() {
    const store = new Map();
    return {
        get: (key, defaultValue) => (store.has(key) ? store.get(key) : defaultValue),
        update: async (key, value) => {
            if (value === undefined) {
                store.delete(key);
            } else {
                store.set(key, value);
            }
        },
        keys: () => Array.from(store.keys())
    };
}

const mockWindowsCompat = {
    killProcess: (pid) => new Promise((resolve) => {
        if (process.platform === 'win32') {
            cp.exec(`taskkill /pid ${pid} /t /f`, () => resolve());
        } else {
            try { process.kill(pid, 'SIGKILL'); } catch { /* ignore */ }
            resolve();
        }
    })
};

function assert(cond, msg) {
    if (!cond) {
        throw new Error(msg);
    }
}

function runTurn(service, options, timeoutMs = 120_000) {
    return new Promise((resolve, reject) => {
        const events = [];
        const errors = [];
        let done = false;

        const timer = setTimeout(async () => {
            if (done) { return; }
            done = true;
            await service.stopProcess();
            reject(new Error(`Timed out after ${timeoutMs}ms`));
        }, timeoutMs);

        service.startProcess(options, {
            onData: (ev) => events.push(ev),
            onError: (err) => errors.push(err),
            onClose: (code) => {
                if (done) { return; }
                done = true;
                clearTimeout(timer);
                resolve({ events, errors, code });
            }
        }).catch((err) => {
            if (done) { return; }
            done = true;
            clearTimeout(timer);
            reject(err);
        });
    });
}

async function main() {
    let failures = 0;

    async function runCase(name, fn) {
        try {
            const detail = await fn();
            console.log(`PASS [${name}]${detail ? ' — ' + detail : ''}`);
        } catch (err) {
            failures++;
            console.error(`FAIL [${name}] — ${err && err.message ? err.message : String(err)}`);
        }
    }

    // Sanity check Task 1 constants before running the 6 main cases
    assert(getModelContextWindow('gemini-4-neon-high') === 1_000_000, 'gemini-4-neon-high window != 1M');
    assert(getModelContextWindow('claude-opus-4-5-20251101') === 200_000, 'claude-opus-4-5 window != 200K');
    assert(normalizeModelId('claude-sonnet-4-6') === 'claude-sonnet-4-6', 'normalizeModelId broke claude-sonnet-4-6');
    assert(isEffortLevelSupported('claude-opus-4-6', 'xhigh') === false, 'claude-opus-4-6 xhigh should be false');

    // Case 1: resolve
    await runCase('1. resolve', async () => {
        resetAgyExecutableCache();
        const exe = resolveAgyExecutable();
        assert(exe !== null, 'resolveAgyExecutable() returned null');
        assert(fs.existsSync(exe.path), `resolved path does not exist: ${exe.path}`);
        return `path=${exe.path}, source=${exe.source}`;
    });

    // Case 2: models
    await runCase('2. models', async () => {
        const memento = createMockMemento();
        const catalog = new AgyModelCatalog(memento);
        const snap = await catalog.refresh(true);
        assert(snap.source === 'discovered', `expected discovered, got ${snap.source}`);
        const neon = snap.models.find(m => m.id === 'gemini-4-neon');
        assert(neon, 'gemini-4-neon missing');
        assert(
            JSON.stringify(neon.efforts) === JSON.stringify(['low', 'medium', 'high', 'xhigh']),
            `unexpected neon efforts: ${JSON.stringify(neon.efforts)}`
        );
        const orchs = snap.models.filter(m => m.id.startsWith('gemini-pro-orchestrator'));
        assert(orchs.length >= 3, `expected >= 3 orchestrators, got ${orchs.length}`);
        for (const o of orchs) {
            assert(o.efforts === null, `orchestrator ${o.id} should have efforts === null`);
        }
        assert(isUnauthenticatedFallback('', 'Please sign in first') === true, 'auth fallback check failed');
        return `count=${snap.models.length}, version=${snap.agyVersion || 'unknown'}`;
    });

    // Case 3: usage
    await runCase('3. usage', async () => {
        const sample = [
            'Gemini Models\tWeekly Limit Remaining\t98%\t2026-12-13T00:23:35Z',
            'Gemini Models\tFive Hour Limit Remaining\t99%\t2026-12-06T11:30:41Z',
            'Claude and GPT models\tWeekly Limit Remaining\t100%\t1970-01-01T00:00:00Z',
            'Claude and GPT models\tFive Hour Limit Remaining\t100%\t1970-01-01T00:00:00Z'
        ].join('\n');
        const parsed = parseUsageOutput(sample);
        assert(parsed !== null, 'parseUsageOutput returned null');
        assert(parsed.gemini.sevenDay.utilization === 0.02, 'gemini 7d util mismatch');
        assert(parsed.gemini.fiveHour.utilization === 0.01, 'gemini 5h util mismatch');
        assert(parsed.claude_gpt.sevenDay.resetsAt === undefined, '1970 resetsAt should be undefined');
        assert(parsed.claude_gpt.fiveHour.status === 'allowed', 'status should be allowed');

        const memento = createMockMemento();
        const usageSvc = new AgyUsageService(memento);
        const snap = await usageSvc.refresh('manual');
        assert(snap && snap.gemini.sevenDay, 'live gemini.sevenDay missing');
        assert(snap && snap.claude_gpt.fiveHour, 'live claude_gpt.fiveHour missing');
        return `gemini7d=${snap.gemini.sevenDay.utilization}, resetsAt=${snap.gemini.sevenDay.resetsAt}, claude5h=${snap.claude_gpt.fiveHour.utilization}`;
    });

    // Case 4: translator offline (13-line probe sequence + error/denied checks)
    await runCase('4. translator offline', async () => {
        const lines = [
            JSON.stringify({ event: 'init', conversation_id: 'cid-1', init: { model: 'gemini-4-hydrogen-low', cwd: 'C:\\tmp\\probe', tools: ['view_file', 'run_command'], permission_mode: 'always-proceed' } }),
            JSON.stringify({ event: 'step_update', step_update: { conversation_id: 'cid-1', step_index: 0, state: 'DONE', step_type: 'user_input' } }),
            JSON.stringify({ event: 'step_update', step_update: { conversation_id: 'cid-1', step_index: 1, state: 'DONE', step_type: 'agent_response', usage: { input_tokens: 13320, output_tokens: 101, thinking_tokens: 29, cache_read_tokens: 0, total_tokens: 13421 } } }),
            JSON.stringify({ event: 'step_update', step_update: { step_index: 2, state: 'ACTIVE', step_type: 'tool', tool_name: 'read_file', tool_info: { name: 'read_file', parameters: { Path: 'C:\\tmp\\probe\\a.txt' } } } }),
            JSON.stringify({ event: 'step_update', step_update: { step_index: 2, state: 'DONE', step_type: 'tool', tool_name: 'read_file', duration_seconds: 0.07, tool_info: { name: 'read_file', parameters: { Path: 'C:\\tmp\\probe\\a.txt' }, output: '2 lines, 11 bytes' } } }),
            JSON.stringify({ event: 'step_update', step_update: { step_index: 3, state: 'ACTIVE', step_type: 'tool', tool_name: 'run_command', tool_info: { name: 'run_command', parameters: { CommandLine: 'echo probe-ok' } } } }),
            JSON.stringify({ event: 'step_update', step_update: { step_index: 3, state: 'DONE', step_type: 'tool', tool_name: 'run_command', tool_info: { name: 'run_command', parameters: { CommandLine: 'echo probe-ok' }, output: 'Duration: 1s\nCommand exited with code 0.\n\nCommand output:\nprobe-ok\r\n' } } }),
            JSON.stringify({ event: 'step_update', step_update: { step_index: 4, state: 'DONE', step_type: 'agent_response', text_delta: 'Step 4 text.', usage: { input_tokens: 2381, output_tokens: 20, cache_read_tokens: 11000, total_tokens: 2401 } } }),
            JSON.stringify({ event: 'step_update', step_update: { step_index: 5, state: 'DONE', step_type: 'system_message', duration_seconds: 0.001 } }),
            JSON.stringify({ event: 'step_update', step_update: { step_index: 6, state: 'ACTIVE', step_type: 'agent_response', text_delta: 'a.txt contains ' } }),
            JSON.stringify({ event: 'step_update', step_update: { step_index: 6, state: 'DONE', step_type: 'agent_response', text_delta: 'alpha.\n', usage: { input_tokens: 2347, output_tokens: 25, cache_read_tokens: 13000, total_tokens: 2372 } } }),
            JSON.stringify({ event: 'step_update', step_update: { step_index: 7, state: 'DONE', step_type: 'title' } }),
            JSON.stringify({ event: 'result', result: { conversation_id: 'cid-1', status: 'SUCCESS', response: 'a.txt contains alpha.\n', duration_seconds: 12.3, num_turns: 1, usage: { input_tokens: 18048, output_tokens: 146, cache_read_tokens: 24000, total_tokens: 18194 } } })
        ];

        const emitted = [];
        const translator = new AgyEventTranslator((ev) => emitted.push(ev));
        for (const l of lines) { translator.feed(l); }

        assert(emitted.length === 9, `expected 9 events, got ${emitted.length}: ${emitted.map(e => e.type).join(',')}`);
        assert(emitted[0].type === 'system' && emitted[0].subtype === 'init', 'ev[0] not system/init');
        // output_tokens folds agy's separate thinking_tokens in (101 + 29), matching Claude semantics
        assert(emitted[1].type === 'assistant' && emitted[1].message.content.length === 0 && emitted[1].message.usage.input_tokens === 13320 && emitted[1].message.usage.output_tokens === 130, 'ev[1] usage-only mismatch');
        assert(emitted[2].message.content[0].type === 'tool_use' && emitted[2].message.content[0].name === 'Read' && emitted[2].message.content[0].input.file_path === 'a.txt', 'ev[2] Read mismatch');
        assert(emitted[3].type === 'user' && emitted[3].message.content[0].type === 'tool_result', 'ev[3] Read tool_result mismatch');
        assert(emitted[4].message.content[0].type === 'tool_use' && emitted[4].message.content[0].name === 'Bash', 'ev[4] Bash mismatch');
        assert(emitted[5].type === 'user' && emitted[5].message.content[0].content.trim() === 'probe-ok' && emitted[5].message.content[0].is_error === false, 'ev[5] Bash tool_result mismatch');
        assert(emitted[6].message.content[0].text === 'Step 4 text.' && emitted[6].message.usage.input_tokens === 2381, 'ev[6] text+usage mismatch');
        assert(emitted[7].message.content[0].text === 'a.txt contains alpha.\n' && emitted[7].message.usage.input_tokens === 2347, 'ev[7] text+usage mismatch');
        // Priced from result.usage at gemini-4-hydrogen list price ($1.50 in / $7.50 out / $0.075 cache):
        // (18048*1.5 + 146*7.5 + 24000*0.075) / 1e6 = 0.029967
        assert(emitted[8].type === 'result' && Math.abs(emitted[8].total_cost_usd - 0.029967) < 1e-9, `ev[8] cost mismatch: ${emitted[8].total_cost_usd}`);
        assert(emitted[8].usage && emitted[8].usage.input_tokens === 18048 && emitted[8].usage.output_tokens === 146 && emitted[8].usage.cache_read_input_tokens === 24000, 'ev[8] usage mismatch');

        // Non-zero exit code, denied_actions, checkpoint (auto-compact), and result.error checks
        const errEmitted = [];
        const t2 = new AgyEventTranslator((ev) => errEmitted.push(ev));
        t2.feed(JSON.stringify({ event: 'step_update', step_update: { step_index: 1, state: 'DONE', step_type: 'tool', tool_name: 'run_command', tool_info: { name: 'run_command', parameters: { CommandLine: 'exit 1' }, output: 'Duration: 1s\nCommand exited with code 1.\n\nCommand output:\nboom' } } }));
        t2.feed(JSON.stringify({ event: 'step_update', step_update: { step_index: 2, state: 'ACTIVE', step_type: 'checkpoint' } }));
        t2.feed(JSON.stringify({ event: 'step_update', step_update: { step_index: 2, state: 'DONE', step_type: 'checkpoint', duration_seconds: 4.5, usage: { input_tokens: 23619, output_tokens: 516, thinking_tokens: 0, cache_read_tokens: 26553, total_tokens: 24135 } } }));
        t2.feed(JSON.stringify({ event: 'step_update', step_update: { step_index: 2, state: 'DONE', step_type: 'checkpoint', usage: { input_tokens: 23619, output_tokens: 516, cache_read_tokens: 26553 } } }));
        t2.feed(JSON.stringify({ event: 'result', result: { conversation_id: 'cid-2', status: 'SUCCESS', response: '', duration_seconds: 1, num_turns: 1, denied_actions: [{ action: 'command', display_name: 'Bash' }] } }));
        const cmdRes = errEmitted.find(e => e.type === 'user')?.message.content[0];
        assert(cmdRes && cmdRes.is_error === true, 'non-zero exit code did not set is_error');
        const compactEvs = errEmitted.filter(e => e.type === 'system' && e.subtype === 'compact_boundary');
        assert(compactEvs.length === 1, `expected 1 deduplicated compact_boundary, got ${compactEvs.length}`);
        assert(compactEvs[0].compact_metadata.trigger === 'auto' && compactEvs[0].compact_metadata.pre_tokens === 50172, `compact_boundary pre_tokens mismatch: ${JSON.stringify(compactEvs[0])}`);
        const deniedEv = errEmitted.find(e => e.type === 'assistant' && e.message.id === 'agy_denied');
        assert(deniedEv && deniedEv.message.content[0].text.startsWith('⛔ Antigravity blocked:'), 'denied_actions notice missing prefix');

        // result.status === ERROR with result.error must emit an error event (not be swallowed)
        const failEmitted = [];
        const t3 = new AgyEventTranslator((ev) => failEmitted.push(ev));
        t3.feed(JSON.stringify({ event: 'step_update', step_update: { step_index: 1, state: 'DONE', step_type: 'error_message' } }));
        t3.feed(JSON.stringify({ event: 'result', result: { conversation_id: 'cid-3', status: 'ERROR', response: '', error: 'no messages fit within the context token budget', duration_seconds: 0, num_turns: 1 } }));
        const errEv = failEmitted.find(e => e.type === 'error');
        assert(errEv && errEv.error.includes('context token budget'), `expected error event from result.error, got: ${JSON.stringify(failEmitted)}`);

        return `9 events verified + exit-code/checkpoint/result.error/denied checks passed`;
    });

    // Cases 5 & 6: live turn + resume
    const tmpDir = path.join(os.tmpdir(), 'agy-probe-' + crypto.randomBytes(4).toString('hex'));
    fs.mkdirSync(tmpDir, { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'a.txt'), 'alpha\n', 'utf8');

    const service = new AgyProcessService(mockWindowsCompat);
    let sessionId = null;

    try {
        await runCase('5. turn', async () => {
            const { events, code } = await runTurn(service, {
                message: 'Read a.txt, run echo probe-ok, then reply in one sentence.',
                cwd: tmpDir,
                model: 'gemini-4-hydrogen',
                effort: 'low',
                permissionMode: 'skip'
            });
            assert(code === 0, `agy exited with code ${code}`);
            const toolUses = events
                .filter(e => e.type === 'assistant' && Array.isArray(e.message?.content))
                .flatMap(e => e.message.content.filter(c => c.type === 'tool_use'));
            const toolResults = events
                .filter(e => e.type === 'user' && Array.isArray(e.message?.content))
                .flatMap(e => e.message.content.filter(c => c.type === 'tool_result'));
            const resultEv = events.find(e => e.type === 'result');

            assert(toolUses.some(t => t.name === 'Read'), `missing Read tool_use (got: ${toolUses.map(t => t.name).join(',')})`);
            assert(toolUses.some(t => t.name === 'Bash'), `missing Bash tool_use (got: ${toolUses.map(t => t.name).join(',')})`);
            assert(toolResults.some(r => String(r.content).includes('probe-ok')), 'missing tool_result containing probe-ok');
            assert(resultEv && resultEv.session_id, 'missing result.session_id');
            sessionId = resultEv.session_id;
            return `session_id=${sessionId}, tools=${toolUses.map(t => t.name).join(',')}`;
        });

        await runCase('6. resume', async () => {
            assert(sessionId, 'skipped because Case 5 did not produce session_id');
            const { events, code } = await runTurn(service, {
                message: 'What file did you read just now? Answer with the filename only.',
                cwd: tmpDir,
                sessionId,
                model: 'gemini-4-hydrogen',
                effort: 'low',
                permissionMode: 'skip'
            });
            assert(code === 0, `agy resume exited with code ${code}`);
            const text = events
                .filter(e => e.type === 'assistant' && Array.isArray(e.message?.content))
                .flatMap(e => e.message.content.filter(c => c.type === 'text').map(c => c.text))
                .join('\n');
            assert(text.includes('a.txt'), `expected reply to mention a.txt, got: ${JSON.stringify(text)}`);
            return `reply=${JSON.stringify(text.trim())}`;
        });
    } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }

    console.log(`\nSummary: ${6 - failures}/6 passed, ${failures} failed.`);
    process.exit(failures);
}

main().catch((err) => {
    console.error('Probe crashed:', err);
    process.exit(1);
});
