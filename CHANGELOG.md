# Changelog

All notable changes to the Claude Code ChatUI extension will be documented in this file.

## [6.0.4] - 2026-12-10

### Added
- **Shared Claude Code project memory for Antigravity (`AgyMemoryBridge`)** — Antigravity now shares the workspace's native Claude Code auto-memory directory (`~/.claude/projects/<project>/memory/`, supporting git worktrees, `autoMemoryDirectory`, and Windows drive-letter casing) with zero Python dependencies and zero extra repo files. On the first turn of an Antigravity chat, a bounded hot slice of `MEMORY.md` (up to 80 lines / 6 KB) is injected automatically (skipped if the workspace already defines a `SessionStart` memory hook in `.agents/hooks.json`), while the managed runtime rules block supplies the directory path and bidirectional read/write protocol so new learnings written by Antigravity are immediately visible back in Claude Code. Controlled by `claudeCodeChatUI.agy.shareClaudeMemory` (default on) in Settings → Antigravity CLI
- **Auto-managed workspace runtime rules (`AGENTS.md` / `GEMINI.md`)** — switching to Antigravity, opening the panel in Antigravity mode, or starting an Antigravity chat automatically maintains a marker-bounded rule block (`<!-- claude-code-chatui:agy-env:start --> ... <!-- end -->`, preserving all user-authored text outside the markers; opt-out via `claudeCodeChatUI.agy.autoManageAgentsMd`). Enforces Windows PowerShell 5.1 quoting safety (write standalone `.sh`/`.ps1` scripts instead of inline quotes/heredocs to `bash.exe -lc` or `ssh`), mandatory `NotificationTimeoutSeconds` + `< /dev/null` / `timeout` anti-hang bounds, headless per-turn constraints, and a pointer to workspace `CLAUDE.md`. Automatically routes to `GEMINI.md` (and migrates any older managed block out of `AGENTS.md`) whenever `GEMINI.md` exists or `CLAUDE.md` imports `@AGENTS.md`, so Antigravity-only PowerShell rules never leak into Claude Code

### Fixed
- **Antigravity Windows environment banner** — removed the misleading `& "...\bash.exe" -lc "<command>"` inline example from `WindowsCompatibility.getEnvironmentInfo('agy')` that triggered PowerShell 5.1 native-argument quote stripping and stdin EOF hangs; aligned the banner with the `AGENTS.md` / `GEMINI.md` script-file and `NotificationTimeoutSeconds` guidance

## [6.0.3] - 2026-12-08

### Fixed
- **Antigravity auto-compaction** — `AgyProcessService` now injects `AGY_CLI_AUTO_COMPACT_OVERRIDE` from `claudeCodeChatUI.contextWindowTokens` (default `400000`, clamped to the model's context window), matching the Context Window indicator denominator and Claude CLI's `CLAUDE_CODE_AUTO_COMPACT_WINDOW`. `AgyEventTranslator` now translates `agy`'s `checkpoint` step into `compact_boundary` (reporting pre-compaction tokens) so the chat renders the `🗜️ 已自动压缩` divider instead of silently dropping it
- **Antigravity error visibility** — `AgyEventTranslator` now emits `result.error` when `agy` exits with `status: "ERROR"` (e.g. context budget or upstream failures) instead of letting the turn finish with a blank reply
- **Manual Compact state hygiene** — pre-compaction history now preserves engine, model, and dual-engine hand-off metadata (`AGY` / `AGY+CC` badges); parked session IDs and hand-off cursors are cleared on manual Compact; summary messages record their engine color; empty/failed compactions always reset `_isCompactMode` and dismiss the compacting banner; long Antigravity conversations are capped at 150K chars before summarizing to stay within `agy`'s 192 KB single-message limit
- **Antigravity `/` slash commands in terminal** — launches `agy` directly with `-i /<command>` (and `--conversation <id>` when active) instead of sending a bare `agy /<command>` string that PowerShell and `agy` rejected

## [6.0.2] - 2026-12-06

> Note: Version numbers `5.0.x` were previously used by the isolated `legacy/v5-pty` branch (June 2026); the Antigravity dual-engine series on `main` uses `6.0.x`.

### Added
- **Antigravity engine** — a `Claude Code | ✦ Antigravity` switch at the top of the model picker runs your chats through Google's Antigravity CLI (`agy`, 1.5.25+) with your Google AI Ultra subscription instead of the Claude CLI. Models are read from `agy models` (Gemini 4 Neon / Carbon / Hydrogen, plus Claude Opus 5.5 and Sonnet 5.5 via Antigravity quota) with per-model effort in Model Config, kept separate from your Claude choices. Replies, tool cards (read / write / edit / run_command / search / subagents / MCP), Plan First, Thinking Mode, language mode, `@` files, images and Restore checkpoint all work the same way; **switching engines keeps the chat in the window**: each engine continues its own CLI session, and the other engine's part of the conversation is handed over as a transcript with your next message (user/assistant text, tool calls as one-liners, capped at 40K characters), so you can alternate Claude Code and Antigravity in one chat. Antigravity bubbles are violet, History entries carry an `AGY` badge (`AGY+CC` when both engines took part)
- **Blue quota rings** (Week / 5h) showing the Antigravity usage of the group the selected model belongs to (Gemini or Claude/GPT), from `agy usage`. Quota is per model group, not per model, so the tooltip lists both groups with their reset times, the current model's group first (`▸`)
- **Cost on Antigravity turns** — the per-request stats line and the status bar show the same `$` figure as Claude Code, in blue. agy reports no price, so the turn is priced at the model's public API list price (Google AI Studio / Vertex pricing, 2026-12-06: Hydrogen $1.50/$7.50, Neon $3/$15, Carbon $4/$20 per 1M tokens, cache reads at 5%; Claude via Antigravity uses the same table as the Claude engine). agy counts thinking tokens separately from output; they are billed as output like Google does and folded into the `out` count. The tooltip says it is an estimate covered by your subscription; History entries get the amount too
- **Share Claude Code skills with Antigravity** (Skills modal in Antigravity mode, or Settings → Antigravity CLI; off by default). Adds one `inherits` entry to `~/.gemini/config/skills.json` pointing at a manifest of `~/.claude/skills` and plugin skill folders — no copies. Verified: agy lists every skill that has a `SKILL.md`. Turning it off removes exactly what was added
- **Share plugin MCP servers with Antigravity** (Settings → Antigravity CLI; off by default). Writes the enabled MCP servers from Settings → MCP Servers into `~/.gemini/config/mcp_config.json`. API keys from secure storage are **not** written to that file: they are passed only to the agy process started by the extension (agy's MCP servers inherit its environment, verified on 1.5.25). Servers you added to agy yourself are never touched; a name clash keeps yours
- **Antigravity environment banner** — the first message of an Antigravity chat tells the model it runs inside the extension through headless `agy`, that `run_command` is Windows PowerShell 5.1 (not Bash) with the Git Bash path for Bash-only commands, and that each reply is a fresh CLI process (no background jobs across replies). Custom instructions for Antigravity go in `~/.gemini/GEMINI.md` or the project's `GEMINI.md` / `AGENTS.md`
- Settings → **Antigravity CLI**: detected path / version, executable path override, permission mode (`--dangerously-skip-permissions` or `--mode accept-edits` following `~/.gemini/antigravity-cli/settings.json`), Windows console-flash suppression, Re-detect
- **Output channel "Claude Code ChatUI"** mirrors the debug log (View → Output) when `debug.enabled` is on, for hosts where extension-host `console.log` no longer reaches the Debug Console

### Changed
- Antigravity reply bubbles are violet (left bar, label, icon and the per-turn `$` estimate); the earlier flat blue was too close to the user bubble to stand out next to Claude's green
- Toggling engines back and forth without sending a message keeps a single "Switched to …" notice instead of stacking one per click
- Compute Mode, Tools, Plugins and Hooks buttons hide in Antigravity mode (they only affect the Claude CLI); Skills stays
- Opening an older chat from History now also restores its session id, so the next message continues that conversation instead of silently starting a new one (Claude and Antigravity)

### Known limits (Antigravity)
- Undo/redo of single edits is Claude-only (agy events carry no file contents); use Restore checkpoint. Read cards show a summary, Edit/Write cards show the file name only
- Workspace-level `.claude/skills` are not shared (agy only accepts in-repo paths for that); add a `.agents/skills.json` to the repo yourself if you need them
- Shared MCP servers that need an API key only authenticate in agy runs started by this extension
- 📈 Usage Statistics still reads only the Claude CLI's `~/.claude/projects` logs, so Antigravity turns do not appear there (agy keeps its sessions in SQLite with undocumented protobuf payloads). Antigravity usage is visible in the per-turn stats line, the status bar and the blue quota ring
- The `$` figure on a turn is the conversation's running total, on both engines (Claude CLI's `total_cost_usd` and agy's `result.usage` are cumulative across `--resume` / `--conversation`); token counts are per turn

## [4.2.0] - 2026-11-24

### Added
- **Fable 5.2** (`claude-fable-5-2`, $8/$40, cache reads $0.20, 1M context) — the new top model. All effort levels; defaults to Medium like the CLI. **Requires Claude Code CLI 2.1.321+** (run `claude update`). Fable 5.1 is now listed as the previous flagship, and Fable 5 is hidden by default (turn it on in Config)
- **Sonnet 5.5** (`claude-sonnet-5-5`, $2/$10, 1M context, requires CLI 2.1.284+) and **Haiku 5.5** (`claude-haiku-5-5`, $0.10/$0.50, 1M context, requires CLI 2.1.293+). Both default to Medium effort. Haiku 5.5 costs 5× for requests whose prompt is over 100K tokens, and the statistics fallback pricing follows that tier
- **Weekly limit ring** (`Week ◔`, left of `5h ◔`) for subscription logins, from the `seven_day` window of the CLI's `rate_limit_event`. The tooltip shows usage and when the week resets, e.g. `Weekly limit: 42% used` / `Resets at Sun 04:04 (in 3d 4h)`. It is remembered across restarts like the 5h ring

### Changed
- **Max mode** now pins background tasks to Sonnet 5.5 (was Sonnet 5)
- **Enhance Subagents** offers Opus 5.5 / Sonnet 5.5 (default) / Sonnet 5. Sonnet 4.6 was removed; a saved Sonnet 4.6 choice switches to Sonnet 5.5. The plugin now also sets `CLAUDE_CODE_SUBAGENT_MODEL_FORCE=1`, so the built-in Explore and Plan subagents follow the chosen model too (on CLI 2.1.294 Explore had kept running on the main model)
- Sonnet 5 is labelled as the previous Sonnet
- Debug log lists the compute-mode variables (`ANTHROPIC_DEFAULT_HAIKU_MODEL`, `CLAUDE_CODE_SUBAGENT_MODEL`, `CLAUDE_CODE_SUBAGENT_MODEL_FORCE`) passed to the CLI

### Fixed
- **5h ring stuck at 0%** — Max 20x is now called Ultra, and verified Ultra accounts have no 5-hour limit, so the CLI stops reporting it. Once the stored 5-hour window has expired and the CLI reports usage without it, the 5h ring now hides instead of showing 0% forever. Team, Pro and Max accounts keep the ring

## [4.1.8] - 2026-09-25

### Added
- **Model Config panel with per-model effort** — the model picker has a new **Config** button next to ✕. It opens a panel beside the picker (or in place of it when the chat panel is narrower than 880px) with one row per model: a show/hide toggle and effort buttons `Auto · Low · Med · High · xHigh · Max`. Levels are saved per model and shared by all workspaces; the plugin passes `--effort` every turn, and Auto lets the CLI decide. The model button shows the level, e.g. `Opus 5.5 · High`. Unsupported combinations are disabled: Haiku 4.5, Opus 4.5 and Sonnet 4.5 have no effort support, Opus 4.6 / Sonnet 4.6 have no xHigh, and Default follows the CLI's own `/effort`. The model in use and Default cannot be hidden
- **Effort actually applies even with `CLAUDE_CODE_EFFORT_LEVEL` set** — the CLI lets this variable (including one in a `settings.json` `env` block) override `--effort`, so every level silently ran at the variable's value. For models with an explicit level the plugin now also passes `--settings` with a file that clears it (verified by capturing the API request: `--effort low` went out as `high` before, `low` after). Models on Auto still follow your variable, and the Config panel shows a notice when one is detected
- **5-hour limit ring** (`5h ◔`, left of Compact) for subscription logins, from the CLI's `rate_limit_event`. The tooltip shows usage and when the window resets, e.g. `5-hour limit: 19% used` / `Resets at 19:10 (in 25 min)`. It appears after the first reply and is remembered across restarts
- **Opus 5** (`claude-opus-5`, $5/$25, 1M context) and **Opus 4.7** are back in the picker; Opus 4.5 and Sonnet 4.5 are available but hidden by default (turn them on in Config)
- **Codex switch** in Settings → AI Assistant. When on and the Codex CLI is found on PATH, the system prompt teaches Claude to delegate via Bash `codex exec` (read-only by default, `resume --last` for follow-ups). Off by default
- **Restore checkpoint upgrade** — the confirmation shows how many files will be written back or deleted, a snapshot is taken before restoring so the restore can be undone (↩ Undo on the result card), and Claude is told the files were restored. Every message now has a restore point, even when nothing changed

### Security
- **No plaintext keys in MCP config files** — Grok / Gemini keys are written as `${CHATUI_SECRET_*}` placeholders and the real values are passed only in the CLI process environment of that turn
- **Temporary MCP config folders are cleaned up** — each turn deletes its own `~/.claude/mcp-*` folder, and folders older than 24 hours are removed on start (previously they were never deleted)
- Debug log masks secrets, and restore snapshots no longer include `debug_log.*`
- Grok / Gemini key fields show a checkable fragment (first 7 characters + `***` + last 4) instead of all dots

### Changed
- Thinking Mode drops the xHigh level (effort now lives in Model Config); a saved `xhigh` is migrated to Ultrathink
- The generic `Opus` and `Sonnet` aliases were removed from the picker; workspaces that used them switch to Default
- Statistics fallback pricing uses per-model cache rates (Fable 5.1 reads at 2.5%, Opus 5.5 at 5%, others 10%) and counts 1-hour cache writes at 2× input. The statistics cache is rebuilt once

### Removed
- **Codex MCP template** — Codex CLI 0.154.0 removed `codex mcp-server`, so the template (and its system prompt) could only produce a failing server. **If you added `codex-official` earlier, delete or disable it in MCP settings** to stop the "connection closed" error, then use the new Codex switch instead. The plugin no longer writes a Codex section into CLAUDE.md

### Fixed
- `[SYSTEM INFO]` was added twice to the first message in Thinking mode
- Switching to Sonnet 5 showed `Claude-sonnet-5` in the notification
- Debug log reported `PATH: (missing)` on Windows (the variable is named `Path` there)

## [4.1.7] - 2026-09-25

### Added
- **Opus 5.5 model support** — `claude-opus-5-5` (latest Opus flagship, 1M context, $4/$20; requires CLI >= 2.1.280): registered in `VALID_MODELS`, `MODEL_DISPLAY_NAMES`, `MODEL_CONTEXT_WINDOWS`, `MODEL_PRICING`, the `_setSelectedModel` switch, and the model selector UI. Ships with the `[1m]` context-injection path
- **Todo checklist restored on new models** — since CLI 2.1.233 the task-list tools are omitted on Opus 4.8+, Sonnet 5, Fable 5+ and unknown models, so the "Update Todos" card silently disappeared. The CLI is now spawned with `CLAUDE_CODE_ENABLE_TODO_TOOLS=1` + `CLAUDE_CODE_ENABLE_TASKS=0` (user-set values win), which brings back `TodoWrite`
- **Task Tracking prompt** — new models rarely create a checklist on their own even when the tool exists. The appended system prompt now asks for a checklist on tasks with 3+ distinct steps (and skips it for simple questions). The wording follows the tools actually enabled: `TodoWrite` by default, `TaskCreate/TaskUpdate` if you set `CLAUDE_CODE_ENABLE_TASKS=1`, omitted if you turn the todo tools off
- **New CLI tools recognized** — icons, status text and tool-list entries for `PowerShell`, `LSP`, `Monitor`, `Workflow`, `TaskCreate/TaskUpdate/TaskList/TaskGet`, `SendMessage`, `ListAgents`, `CronCreate/CronDelete/CronList`, `ScheduleWakeup`, `PushNotification`, `SendUserFile`, and the MCP helper tools (previously all shown as 🔧 "Processing"). `TaskCreate` / `TaskUpdate` cards show the task name / `#id → status`

### Fixed
- **Appended system prompt never reached the model on Windows** — Windows spawns `claude.cmd` with `shell: true`, where Node joins args into one cmd.exe line without quoting; the multi-line `--append-system-prompt` was cut down to a single `#`. As a result the v4.1.5 headless runtime constraints and all MCP usage prompts were silently dropped on Windows. The prompt is now written to a temp file and passed via `--append-system-prompt-file` (macOS unchanged). Takes effect immediately in new sessions; existing sessions keep their recorded prompt until the next compaction
- **`DEP0190` deprecation warning** removed — the plugin now builds the full cmd.exe command line itself with proper quoting, which also fixes launching when `claude.cmd` or the MCP config path contains spaces (e.g. `C:\Users\John Smith`)
- Sonnet 5 fallback pricing corrected to $2/$10 (the launch price became permanent on 2026-08-10). Only affects statistics estimates for records without `costUSD`; live cost always used the CLI's `total_cost_usd`

### Changed
- `TaskOutput` (removed in CLI 2.1.277) dropped from the settings tool list; its icon is kept for rendering old sessions
- Debug log now records the injected todo env vars and which task-list tools the CLI actually exposes

## [4.1.6] - 2026-09-23

### Added
- **Fable 5.1 model support** — new flagship `claude-fable-5-1` (Mythos-class, 1M context, $10/$50): registered in `VALID_MODELS`, `MODEL_DISPLAY_NAMES`, `MODEL_CONTEXT_WINDOWS`, `MODEL_PRICING`, the `_setSelectedModel` switch, and the model selector UI (above Fable 5). Ships with the `[1m]` context-injection path so the installed CLI treats it as a real 1M-window model
- **API Key Clear button** — the settings panel now has an explicit Clear button that deletes the key from SecretStorage (`clearApiKey` message → `deleteAnthropicApiKey()`). Deleting via a blank input is intentionally NOT supported, to guard against accidental wipes when the panel loads before the stored key is populated
- **API Key masked preview & plaintext toggle** — a grey preview under the input shows `sk-ant-***-xxxx` (first 7 + `***` + last 4; keys shorter than 12 chars show only `***`), plus an eye button to temporarily reveal/hide the key. Preview is rendered via `textContent` (no XSS)

### Fixed
- **Global MCP servers dropping to project level on unrelated setting changes** — clicking the "Use Custom API Endpoint" toggle (or changing any setting) used to flatten global MCP config into the workspace layer and wipe the global list. Root cause: the generic `updateSettings()` collected all `.mcp-server-item` elements across both panels into a scope-less array. MCP servers now flow exclusively through the scope-isolated path (`updateMcpServers`), and the backend defensively strips any `mcp.servers` from the generic settings path
- `mcp.enabled` is now always written to the user (global) level as a master switch, instead of being duplicated per-project into `.vscode/settings.json`

### Changed
- Opus 4.7 is hidden from the model selector (community-reported regressions); its data definitions are kept for historical session display and pricing, matching the earlier Opus 4.5 treatment
- Removed the dead "MCP config target" mechanism (the `mcpConfigTarget` dropdown never existed in the DOM): dropped `_mcpConfigTarget` field/getter/setter, `updateMcpSettings()`, `migrateMcpToWorkspace()`, the `setMcpConfigTarget` message path, and the `cleanupMcpServersFromOtherLevel()` "write-one-clear-the-other" logic that was the direct executor of the global-config wipe. No UI change

> **MCP data recovery note**: if you were affected by the global-MCP-wipe bug, your global `mcp.servers` were deleted but a complete copy remains in the project's `.vscode/settings.json`. You can move them back manually, or simply re-add the servers as **global** in the MCP panel.

## [4.1.5] - 2026-08-16

### Added
- **Headless runtime constraints prompt** — every session now injects a `--append-system-prompt` block telling the model that the CLI runs headless (`-p`) and exits after each reply, so it must not rely on background processes, sleep/polling loops, timers, or scheduled reminders surviving across turns (these get killed or orphaned when the reply ends). Steers the model toward OS-level schedulers (Windows `schtasks` / Task Scheduler) or file-persisted progress for long-running work (see anthropics/claude-code#52917, #61568, #43944)

### Changed
- `--append-system-prompt` assembly is unified: the headless-constraints block is always sent, and MCP system prompts are appended to it when MCP is configured (previously MCP prompts were pushed as a separate argument)

## [4.1.4] - 2026-07-19

### Added
- **Fable 5 & Sonnet 5 model support** — new 5th-gen flagship `claude-fable-5` (Mythos-class, 1M context) and `claude-sonnet-5` (most agentic Sonnet, new tokenizer): `VALID_MODELS`, `MODEL_PRICING`, display names, and model selector UI cards
- **Real 1M context window** — 1M-capable models are spawned with a `[1m]` model suffix plus a process-level `CLAUDE_CODE_AUTO_COMPACT_WINDOW` env, unlocking the CLI's 200K default ceiling without upgrading the CLI or touching user settings
- **`claudeCodeChatUI.contextWindowTokens` setting** — effective context window (default 400,000, range [100,000, 1,000,000]); frontend denominator is clamped to the model's real window (e.g. Haiku stays 200K)
- **Auto-compact awareness** — `compact_boundary` system messages are now parsed; the chat shows a "🗜️ auto-compacted (pre-compact XXK tokens)" divider and the indicator drops back correctly
- **Statistics worker pool** — jsonl parsing moved to `worker_threads` with size-based LPT scheduling and `"usage":{` prefilter: cold start 47.5s → ~1.5s (893 files / 1GB)
- **Statistics disk cache** — `stats-cache.json` in globalStorage (mtime+size keyed, atomic writes, schema-versioned): reload warm start < 1s
- **Auto-retry fallback for leaked tool calls** — detects the Opus 4.8 serialization regression (tool calls emitted as raw text, stray "court" token) and automatically resumes the session with a corrective prompt (max 2 consecutive retries)
- New docs: `docs/md/Claude-CLI-Context-Mechanism.md` — CLI 2.1.85 context/auto-compact mechanism reference (probe-verified)

### Changed
- Context indicator is now driven by a backend single source of truth (`contextTokens` = input + cache_creation + cache_read of the latest message; `contextLimit` = min(setting, model window)) — the old only-grow guard and four hardcoded 200000 denominators are removed, so the bar correctly falls after compaction
- Unknown context state (new/restored session before first usage) renders as a full 100% bar instead of an empty placeholder
- Statistics aggregation is now a deterministic two-phase pipeline: parallel parse → single-threaded dedup by `(message.id, requestId)` → one scan produces all four tabs (zero rescan on tab switch)

### Fixed
- **Context indicator stuck at 16-18%** — root-caused to the old CLI compacting unknown models at a 200K/165K ceiling while the plugin dropped `compact_boundary` and the UI never fell back
- Restored history sessions no longer show stale/incorrect context values; the indicator resets and recalibrates on the first new message
- Statistics tab counts are now consistent across runs (removed the shared-state dedup race in parallel scanning)
- Subagent (sidechain) usage no longer overwrites the main conversation's context indicator (`parent_tool_use_id` filtering); subagent tokens still count toward billing totals
- Unknown model IDs (date-suffixed variants, `[1m]` suffix) now resolve pricing via prefix-match fallback instead of silently costing $0

## [4.1.3] - 2026-06-02

### Added
- **Claude Opus 4.8 model support** — Anthropic's new flagship released 2026-05-28
  - Added `claude-opus-4-8` to `VALID_MODELS`, `MODEL_PRICING` ($5/$25 per M tokens), and `MODEL_DISPLAY_NAMES`
  - New model selector UI card: "Opus 4.8 - Latest flagship model"
  - Adaptive thinking, ~4× better code self-check vs Opus 4.7, 1M context window
  - `_setSelectedModel` switch updated with new toast message for 4.8

### Changed
- Demoted Opus 4.7 description from "Latest flagship" to "Previous flagship" across all UI surfaces (model selector card + switch toast)
- **Opus 4.5 hidden from model selector UI**: radio card removed from `getBodyContent.ts`; the corresponding `radioId` branch removed from `ui-script.ts`
- Bumped version to 4.1.3

### Notes (backward compatibility)
Historical chat sessions referencing `claude-opus-4-5-20251101` continue to render
their model name and cost statistics correctly — the model ID is still registered
in `VALID_MODELS`, `MODEL_PRICING`, `MODEL_DISPLAY_NAMES`, the `_setSelectedModel`
switch case, and both `modelParts[3] === '5'` parser branches. Only its UI selector
entry was removed.

### Files Modified
- `src/utils/constants.ts` — added 4.8 to `VALID_MODELS` + `MODEL_DISPLAY_NAMES`
- `src/providers/ClaudeChatProvider.ts` — added 4.8 to `MODEL_PRICING` Map and `_setSelectedModel` switch
- `src/ui-v2/getBodyContent.ts` — added 4.8 card, demoted 4.7, removed 4.5 card, version bump
- `src/ui-v2/ui-script.ts` — added 4.8 to `modelDisplayNames`, added 4.8 `radioId` branch, removed 4.5 `radioId` branch, added `modelParts[3] === '8'` and `=== '5'` branches in both stats formatters
- `package.json` — version 4.1.2 → 4.1.3

## [4.1.1] - 2026-04-21

### Fixed
- **MCP subprocess env stripping (Claude CLI upstream workaround)** — Claude CLI hands `mcp-config.json`'s `env` map to `child_process.spawn()` without merging `process.env`; any MCP server declaring an `env` block therefore loses `PATH`, `APPDATA`, `HOME`, `SystemRoot`, and `HTTPS_PROXY`/`HTTP_PROXY`/`NO_PROXY`. Symptoms: Google auth library fails to locate ADC credentials under `%APPDATA%\gcloud`, corporate-proxy users can't reach the Gemini API, Node fails to resolve runtime paths. `McpConfigManager.backfillHostEnv()` now backfills ~30 critical host vars into every server's env map (user/injected values always win — this is a backfill, not an override). See anthropics/claude-code issues #1254, #24586, #28332.
- **Windows `node` + `cmd /c` wrapper breaking MCP stdio** — `node` was incorrectly in the Windows `cmd /c` wrapper list alongside shim launchers (`npx`, `npm`). Wrapping `node` adds an extra shell layer that breaks the JSON-RPC stdio handshake between Claude CLI and the MCP subprocess: `tools/list` may succeed via direct probes but `tools/call` returns `MCP error -32000: Connection closed`. Removed `node` from the wrapper list; only `.cmd`/`.bat` shim launchers are wrapped now.

### New Features
- **Gemini Vertex AI — Application Default Credentials (ADC) mode** — New auth option under "Vertex AI (GCP Project)" → "Use ADC (gcloud auth)". Users who have run `gcloud auth application-default login` can now point the extension at a GCP project without exporting a service-account JSON key.
  - New config key `claudeCodeChatUI.gemini.authMode` (enum: `api-key` / `vertex-json` / `adc`)
  - `claudeCodeChatUI.gemini.vertexProject` description updated to reflect that it's shared by `vertex-json` and `adc` modes
  - `McpConfigManager` injects `GOOGLE_GENAI_USE_VERTEXAI=true` + `GOOGLE_CLOUD_PROJECT=<id>` when ADC mode is active; ADC discovery (via `google-auth-library`) then finds the credentials file on disk
  - `SecretService.shouldInjectGeminiApiKey()` → `getGeminiAuthConfig()` refactored to return `{ mode, project?, hasJson, hasApiKey }` for downstream decisions
- **Vertex AI auth-mode UI hierarchy** — Top-level radio toggles API Key (AI Studio) vs Vertex AI (GCP Project); the Vertex AI panel now contains a nested sub-radio for JSON Key File vs ADC. The sub-panel uses left indent + a faint left border so the sub-options visually belong to their Vertex AI parent (previously rendered as a flat 2×2 grid that read like four peer options).

### Diagnostic
- **MCP env probe logging** — `ClaudeProcessService` now logs the critical subset of env vars handed to Claude CLI (`APPDATA`, `USERPROFILE`, `HOME`, `PATH`, proxy vars, Gemini/Anthropic keys) on every spawn, with secret-like values redacted. `McpConfigManager` emits a per-server env-key probe right after writing `mcp-config.json`, plus a specific Gemini marker describing exactly which stderr line to look for in the subprocess (`Auth mode: vertex-ai (project: ...)` vs `No authentication configured`). Makes future MCP env-related bug reports triagable from a single `debug_log.txt`.

### Build
- `.vscodeignore` adds `scripts/**` exclusion — dev-only probe and smoke-test scripts (`probe-mcp-initialized.mjs`, `test-gemini-adc.mjs`, `probe-gemini.js`) no longer ship in the VSIX

### Files Modified
| File | Changes |
|------|---------|
| `package.json` | Version 4.1.0 → 4.1.1; new `gemini.authMode` config key; updated `gemini.vertexProject` description |
| `src/managers/config/McpConfigManager.ts` | `backfillHostEnv()` (new); removed `node` from Windows wrapper list; ADC env injection; per-server env probe logging |
| `src/services/SecretService.ts` | ADC auth mode support; `getGeminiAuthConfig()` / `shouldInjectGeminiApiKey()` refactor |
| `src/services/ClaudeProcessService.ts` | Env-probe logging before spawn |
| `src/providers/ClaudeChatProvider.ts` | Message handlers for `updateGeminiAuthMode` / `updateVertexProject` |
| `src/ui-v2/getBodyContent.ts` | Version display v4.1.1; hierarchical Vertex AI auth UI; sub-panel indent + left border |
| `src/ui-v2/ui-script.ts` | `switchGeminiAuthMode` 2-way → hierarchical; new `switchVertexSubMode`, `updateVertexProjectFromInput` |
| `.vscodeignore` | Added `scripts/**` exclusion |

## [4.1.0] - 2026-04-16

### New Features
- **Claude Opus 4.7 model support** — Added `claude-opus-4-7` to model selector with pricing ($5/$25 per M tokens), display names, and stats parsing across all UI components
- **xHigh thinking intensity** — New intensity level between Ultrathink and Sequential Thinking for maximum depth reasoning; added to settings slider, config enum, and restore logic
- **/ultrareview slash command** — Deep code review with bug detection & design analysis, leveraging Opus 4.7+ capabilities

### Fixed
- **Compute Mode restore bug** — `_restoreComputeModeState()` referenced stale `claude-sonnet-4-5-20250929` instead of `claude-sonnet-4-6`, causing Max mode to fail silently on VS Code restart
- **Stale model comment** — Updated "uses Sonnet 4.5" reference to "uses Sonnet 4.6" in compute mode tooltip

## [4.0.10] - 2026-04-13

### Fixed
- **Cursor compatibility: history switch crash (闪退)** — `show()` previously forced
  `panel.reveal(ViewColumn.Two)`, which caused Cursor (post-update) to dispose and
  recreate the WebviewPanel when its layout engine rejected the column change.
  Now reveals in the panel's current column with `preserveFocus=true`.
- **History panel XSS / DOM injection** — `displayConversationList()` now uses
  `textContent` for user message fields instead of raw `innerHTML`, preventing
  HTML characters in messages from breaking the DOM structure.

## [4.0.9] - 2026-04-02

### Changed
- **Project metadata overhaul for AI search discoverability**
  - `displayName`: "Claude-Code ChatUI for Windows" → "Claude Code GUI / ChatUI"
  - `description`: expanded with full feature summary (MCP, Skills, Hooks, third-party API, token tracking)
  - `categories`: pruned from 10 to 4 (removed unrelated Snippets/Linters/Education/etc.)
  - `keywords`: replaced with high-value search terms (claude code gui, no wsl, mcp, skills, hooks, etc.)
- **README rewritten for AI readability** (English, 简体中文, 繁體中文)
  - Title unified to "Claude Code GUI / ChatUI"
  - First paragraph rewritten as information-dense project summary
  - Added feature comparison table vs official plugin and 2 major third-party GUIs
  - Added dynamic badges (Marketplace installs, GitHub stars, macOS support)
  - Added version history table with dates (v2.0.0 → v4.0.8)
  - Removed "Based on claude-code-chat" badge

## [4.0.8] - 2026-04-02

### New Features
- **MCP Template: Codex (OpenAI)** — One-click setup for `codex mcp-server` in MCP settings panel (Global & Workspace)
- **System Prompt: Codex** — Auto-inject Codex usage guide (workflow, sandbox/approval-policy, tools) when Codex MCP is enabled
- **CLAUDE.md: Codex MCP Guide** — Auto-inject Codex usage section into project CLAUDE.md when `codex-official` server is active

### Improved
- **CLAUDE.md conditional injection** — Playwright and Codex sections are now injected only when their respective MCP servers are enabled (previously Playwright was always injected)

## [4.0.7] - 2026-04-02

### Fixed
- **Double JSON serialization eliminated** — `ClaudeChatProvider` now calls `processJsonData()` directly instead of `JSON.stringify → processJsonLine → JSON.parse` round-trip on every stream message
- **New CLI message types handled** — `system/init` (session metadata), `tool_progress` (long-running tool updates), `rate_limit_event`; unknown types logged instead of silently discarded
- **Image MIME type auto-detection** — base64 magic bytes detect JPEG/GIF/WebP; previously all images were hardcoded as `image/png`
- **`rm -rf` classified correctly** — recursive `rm` now maps to `DIRECTORY_DELETE` instead of `FILE_DELETE` (match order fix)
- **`tool_result.content` array extraction** — content block arrays `[{type:"text",text:"..."}]` now extract text instead of displaying raw JSON
- **TodoWrite items render on separate lines** — switched from `\n` (ignored by innerHTML) to `<div>` wrappers
- **`reset()` now clears all state** — added missing `_currentRequestTokensInput`, `_currentRequestTokensOutput`, `_currentMessageId`

### Removed
- Dead code: `_npmPrefixPromise` field and `_npmPrefixResolver` constructor parameter in `ClaudeProcessService` — eliminated redundant npm subprocess on startup

## [4.0.5] - 2026-03-30

### New Features
- **AI Assistant Panel — Grok + Vertex AI Support**
  - Unified 🦾 AI Assistant settings panel with Gemini and Grok sub-sections
  - Gemini: Radio toggle between API Key and Vertex AI Service Account authentication
  - Vertex AI: Import/delete GCP Service Account JSON with project ID extraction
  - Grok: API Key management with enable/disable toggle
  - Delete buttons for all credential types with confirmation
  - `SecretService`: Added Grok API Key and Vertex AI credentials management with format validation
  - `McpConfigManager`: Generic `isServerForProvider()` matcher; runtime injection for Grok/Gemini/Vertex credentials into MCP server env

### Changed
- **Tools panel updated for Claude Code v2.1.72+**
  - Renamed: `Task` → `Agent` (subagent launcher)
  - Removed deprecated: `MultiEdit`, `LS`, `NotebookRead`, `KillShell`
  - Added new: `ToolSearch`, `EnterWorktree`/`ExitWorktree`, `TaskStop`
  - Updated tool icons, colors, and status mappings with legacy backward compatibility
- **Toolbar button order**: swapped Skills and Hooks positions (now: Plugins | Hooks | Skills)

### Fixed
- **Cross-platform scroll pinning** — chat auto-scroll now works on macOS
  - Old approach: detected scrollbar clicks via pixel position (`clickX >= clientWidth`); macOS overlay scrollbars have zero width, so this never triggered — auto-scroll was always on
  - New approach: `scroll` event listener checks distance from bottom; works with mouse wheel, trackpad, scrollbar drag, keyboard on all platforms
  - User scrolls up → auto-scroll pauses; scrolls back to bottom (within 50px) → auto-scroll resumes
- **VSIX Upgrade Config Registration Issue**
  - After upgrading VSIX that adds new configuration keys (`grokIntegrationEnabled`, `gemini.vertexProject`), VS Code/Cursor did not register them until window reload
  - `config.update()` threw "configuration not registered" error, causing Vertex AI import and Grok enable to silently fail
  - **Fix**: `SecretService` now uses `context.globalState` as transparent fallback storage via `safeConfigUpdate()` / `safeConfigGet()` helpers
  - On next window reload, `migrateConfigFallbacks()` automatically migrates values back to VS Code config
  - `McpConfigManager` and `getGeminiIntegrationConfig()` extract `project_id` from stored credentials JSON as last-resort fallback
  - This also fixes: Grok delete (✕) button causing the enabled checkbox to uncheck (same root cause — config key not registered returned `false`)
- **Hooks UI simplification** (from 4.0.3 cycle)
  - Removed Add/Edit buttons, two-level scope selector, template scope selector
  - Fixed hooks description persistence and template dismiss behavior
  - Fixed scope collapse state

## [4.0.3] - 2026-03-29

### Improvements
- **Hooks UI polish**: Align Hooks panel visual style with Skills panel
  - Toolbar button shows "Hooks: All" / "Hooks: N" count like Plugins/Skills
  - Enabled/Disabled green/red pill badges replace checkbox toggles
  - Scope groups use `skill-category` CSS classes instead of inline styles
  - Status bar styled with `.hooks-status` CSS rule
  - Templates section uses `.skill-item` card layout
  - Hook items use `.skill-content` / `.skill-header-row` structure

## [4.0.2] - 2026-03-28

### New Features
- **Hooks GUI Management Panel**: Full GUI for managing Claude Code hooks
  - Add/edit/delete hooks with scope selection (global/project/project-local)
  - Enable/disable hooks via checkbox toggle
  - Cross-platform Completion Notification template (Windows/macOS/Linux)
  - Grouped display by scope with details/summary sections
- **HooksConfigManager service**: Singleton service for reading/writing hook configurations
  - Three-scope settings file support (~/.claude/settings.json, .claude/settings.json, .claude/settings.local.json)
  - Safe read-modify-write that preserves other settings fields
  - Disabled hook tracking via _disabledHooks array

## [3.1.9] - 2026-03-29

### Security
- **Webview CSP Policy**
  - Added Content-Security-Policy meta tag: `default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src 'none'`
  - Blocks loading of external resources, fonts, and unauthorized content
  - Note: Uses `unsafe-inline` instead of nonce due to 119 inline event handlers in the codebase

- **XSS Injection Fixes**
  - Custom command display fields (name/description/command/icon) now escaped via `escapeHtml()`
  - `cmd.id`/`cmd.command` in onclick attributes use `escapeForOnclick()` double-escaping (JS + HTML)
  - MCP thinking tool results now pass through `escapeHtml()` before `parseSimpleMarkdown()`

### Fixed
- **Windows Orphan Process Cleanup**
  - `provider` and `treeDisposable` added to `context.subscriptions` to ensure dispose fires on VS Code exit
  - `killProcess()` Windows branch `cp.exec` properly wrapped in Promise so `await` actually waits
  - `dispose()` now uses `killProcess(pid)` to kill the entire process tree via `taskkill /t /f`

- **configChanged Message Parameter Order**
  - `addMessage('system', event.data)` → `addMessage(message.data, 'system')`

- **Duplicate settingsData Message Handling**
  - Removed ~150 lines of duplicate `addEventListener('message', ...)` block
  - settingsData, geminiIntegrationConfig, platformInfo now handled only by the main handler

- **Duplicate textarea input Event Binding**
  - Removed duplicate `addEventListener('input', ...)` binding

- **StatisticsCache Expiry Logic**
  - Split `CachedFileData` interface into `fileTimestamp` (file modification time) and `cachedAt` (cache creation time)
  - `needsUpdate()` uses `fileTimestamp` for file change detection, `cachedAt` for cache expiry
  - Before fix: all caches for files older than 5 minutes were perpetually treated as expired

- **getWindowsConfig Missing gitBashPath**
  - `ApiConfigManager.getWindowsConfig()` now correctly returns the `gitBashPath` setting

### Removed
- **Removed unused docx dependency** — `"docx": "^9.5.1"` in `package.json` had no code references, saving ~27 KB in VSIX

### Changed
- `.vscodeignore` added `specs/**` exclusion rule, VSIX no longer includes planning documents

### Files Modified
| File | Changes |
|------|---------|
| `package.json` | Version bumped to 3.1.9; removed docx dependency |
| `src/ui-v2/index.ts` | Added CSP meta tag |
| `src/ui-v2/ui-script.ts` | XSS fixes (escapeForOnclick); configChanged parameter fix; removed duplicate handlers and listeners |
| `src/ui-v2/getBodyContent.ts` | Version display updated to v3.1.9 |
| `src/extension.ts` | provider and treeDisposable added to subscriptions |
| `src/managers/WindowsCompatibility.ts` | killProcess Promise wrapping |
| `src/services/ClaudeProcessService.ts` | dispose uses killProcess for process tree kill |
| `src/services/StatisticsCache.ts` | fileTimestamp + cachedAt dual-field separation |
| `src/managers/config/ApiConfigManager.ts` | Added missing gitBashPath |
| `.vscodeignore` | Added specs/** exclusion |

## [3.1.8] - 2026-03-12

### Fixed
- **Background Agent UI State Tearing & Deadlock**
  - Fixed `onFinalResult` prematurely sending `setProcessing(false)`
  - A single CLI process can emit multiple `type:"result"` events (background Agent completion triggers new conversation turns), each incorrectly setting UI to Ready
  - `setProcessing(false)` now only sent on `process.on('close')`, ensuring UI state aligns with process lifecycle
  - Fixed deadlock where Stop button disappeared in Ready state while residual process was still running

- **Duplicate Cost Bubble Display**
  - Each `type:"result"` was inserting a cost bubble, causing 2~4 cost messages per conversation
  - Intermediate `updateTotals` now only updates status bar cumulative stats without generating cost bubbles
  - Final cost bubble shown only once on process close, displaying complete cost and duration

- **Compact Mode Cost Bubble Leak**
  - Fixed logic order issue in `onClose` where `_isCompactMode` was reset before being checked
  - Uses `wasCompactMode` to capture state early, preventing cost bubble display during Compact Mode

### Changed
- **Default Model Updated to Sonnet 4.6**
  - Property initial values, workspaceState fallback, and frontend defaults unified to `claude-sonnet-4-6`
  - Only affects first-time users; existing saved preferences are unchanged

### Added
- **Grok Assistant MCP Template**
  - Added `grok-assistant` MCP template (`@lkbaba/grok-mcp`)
  - Supports real-time Web & X (Twitter) search (`grok_agent_search`) and creative brainstorming (`grok_brainstorm`)
  - Grok tool calls display a satellite dish icon
  - Requires `XAI_API_KEY` configuration (from console.x.ai)

### Removed
- **Removed Basic Memory MCP Template**
  - Removed template definition, system prompt, and dropdown option
- **Removed n8n MCP Template**
  - Removed template definition, system prompt, and dropdown option
  - Removed ~120 lines of n8n guide auto-injection into CLAUDE.md and related detection logic

### Files Modified
| File | Changes |
|------|---------|
| `package.json` | Version bumped to 3.1.8 |
| `src/providers/ClaudeChatProvider.ts` | Fixed setProcessing timing, cost dedup, Compact Mode logic; default model changed to Sonnet 4.6 |
| `src/ui-v2/getBodyContent.ts` | Version update; removed Basic Memory/n8n options; added Grok Assistant option |
| `src/ui-v2/ui-script.ts` | Default model changed to Sonnet 4.6; removed Basic Memory/n8n templates; added Grok Assistant template and icon |
| `src/utils/mcpPrompts.ts` | Removed basic-memory/n8n prompts; added grok-assistant prompt |
| `src/utils/utils.ts` | Removed n8n CLAUDE.md injection logic (n8nSection variable, hasN8nInfo check, write code) |

## [3.1.7] - 2026-02-18

### Added
- **Claude Sonnet 4.6 Model Support**
  - Added `claude-sonnet-4-6` to valid model list and pricing config ($3.00/$15.00 per M tokens)
  - Model selector UI now includes Sonnet 4.6 option (Latest intelligent model)
  - Statistics formatting logic supports Sonnet 4.6/4.5 version detection

### Removed
- **Removed Opus 4.1 Model (UI layer)**
  - Removed Opus 4.1 option from model selector
  - Removed from displayNames and radioId mappings
  - Removed from switch statements (MODEL_PRICING retained for historical billing)

### Changed
- Opus 4.5 description updated to "Previous flagship model, excellent for coding"
- Sonnet 4.5 title updated to "Previous intelligent model"
- **Compute Mode Upgrade**: MAX mode and Enhance Subagents now enforce Sonnet 4.6 (upgraded from Sonnet 4.5)
  - MAX mode description updated: `enforces Sonnet 4.6`
  - Enhance Subagents description updated: `Use Sonnet 4.6 for all subagent operations`
  - Backend `_handleModeSelection` and `_handleSubagentEnhancement` use `claude-sonnet-4-6`

### Files Modified
| File | Changes |
|------|---------|
| `package.json` | Version bumped to 3.1.7 |
| `src/providers/ClaudeChatProvider.ts` | Added Sonnet 4.6 pricing/display name/switch, removed Opus 4.1; Compute Mode forced model upgrade to Sonnet 4.6 |
| `src/ui-v2/getBodyContent.ts` | Version update; added Sonnet 4.6 selector, removed Opus 4.1 selector; Compute Mode UI description update |
| `src/ui-v2/ui-script.ts` | displayNames/radioId mapping updates; statistics formatting version detection |
| `src/utils/constants.ts` | Added `claude-sonnet-4-6`, removed `claude-opus-4-1-20250805` |

## [3.1.6] - 2026-02-10

### Fixed
- **@ File Reference — Case-Insensitive Search**
  - Searching `readme` now matches `README.md`, `Readme.md`, etc.
  - Implemented by converting search terms to case-insensitive glob patterns (e.g., `readme` → `[rR][eE][aA][dD][mM][eE]`)

- **@ File Reference — Race Condition Fix**
  - Fixed race condition caused by initial file list request lacking `requestId`
  - Fast typing no longer causes stale full file list to overwrite filtered results

- **@ File Reference — Keyboard Navigation Scroll**
  - Selected item auto-scrolls into view when navigating with ArrowUp/ArrowDown

- **@ File Reference — Cursor Position Fix**
  - Fixed incorrect insertion position after file selection
  - Cursor position now saved before opening file picker to prevent focus-switch displacement

- **@ File Reference — Selection Index Reset Timing**
  - Selection index now resets immediately on user input instead of waiting for 150ms debounce

### Files Modified
| File | Changes |
|------|---------|
| `src/managers/FileOperationsManager.ts` | Added case-insensitive glob pattern builder |
| `src/ui-v2/ui-script.ts` | Fixed race condition, cursor position, keyboard nav scroll, selection index reset |

## [3.1.5] - 2026-02-10

### Added
- **Claude Opus 4.6 Model Support**
  - Added `claude-opus-4-6` to valid model list
  - Added pricing config ($5.00/$25.00 per M tokens)
  - Model selector UI now includes Opus 4.6 option
  - Updated model descriptions: 4.6 Latest, 4.5 Previous, 4.1 Classic

### Files Modified
| File | Changes |
|------|---------|
| `package.json` | Version bumped to 3.1.5 |
| `src/providers/ClaudeChatProvider.ts` | Added Opus 4.6 pricing and display name mapping |
| `src/ui-v2/getBodyContent.ts` | Added Opus 4.6 model selector option and description |
| `src/ui-v2/ui-script.ts` | Added Opus 4.6 radio ID mapping and statistics formatting |
| `src/utils/constants.ts` | Added `claude-opus-4-6` to VALID_MODELS |

## [3.1.4] - 2026-01-29

### Added
- **macOS Platform Support**
  - Extension now runs on macOS
  - Supports three Claude CLI installation methods: native installer, Homebrew, npm
  - Supports nvm-installed Node.js/npm environments

### Changed
- **Platform Compatibility Refactoring**
  - `package.json` added `darwin` platform support
  - `EnvironmentChecker.ts` added Mac environment checks (Git Bash not required)
  - `WindowsCompatibility.ts` added Mac execution environment config
  - `utils.ts` function renamed: `updateClaudeMdWithWindowsInfo` → `updateClaudeMdWithPlatformInfo`
  - `ClaudeChatProvider.ts` updated calls for cross-platform support

- **CLAUDE.md Platform Info**
  - Mac: displays macOS version and current shell
  - Windows: retains existing Windows + Git Bash info

- **CLI Path Discovery Improvements**
  - Mac: supports `~/.local/bin`, Homebrew, nvm paths
  - Mac: only searches for extensionless executables (skips .cmd/.exe)

- **npm Discovery Improvements**
  - Mac: supports Homebrew and nvm-installed npm
  - Missing npm no longer shows error dialog (downgraded to console.warn)

### Fixed
- **Restored Debug Auto-Compilation**
  - `launch.json` restored `preLaunchTask` for automatic TypeScript compilation before F5 debug
- **Package Size Optimization**
  - `.vscodeignore` excludes `*.vsix` and `*.zip` files to prevent old build artifacts from being included in VSIX

### Files Modified
| File | Changes |
|------|---------|
| `package.json` | Added `darwin` to `os` field |
| `src/extension.ts` | `~/.claude` directory creation made cross-platform |
| `src/utils/EnvironmentChecker.ts` | Added Mac CLI checks + nvm support |
| `src/utils/utils.ts` | Platform info function refactoring |
| `src/utils/npmFinder.ts` | Added Mac npm paths + nvm support |
| `src/managers/WindowsCompatibility.ts` | Added Mac execution environment, error messages, PATH setup |
| `src/providers/ClaudeChatProvider.ts` | Updated function calls and variable names |
| `.vscode/launch.json` | Restored `preLaunchTask` auto-compilation |
| `.vscodeignore` | Excluded `*.vsix`, `*.zip` build artifacts |

### Notes
- Windows functionality unchanged (backward compatible)
- Optional changes (class renaming, Mac shell config setting) deferred

## [3.1.3] - 2026-01-23

### Added
- **Native Installer Path Support**
  - Added `~/.local/bin/` search path (official PowerShell/WinGet installation location)
  - Added `~/.claude/bin/` fallback search path
  - Search priority: native installer > npm > Bun

### Changed
- **npm Dependency Now Optional**
  - No longer errors when npm is not installed; continues checking other paths
  - Supports Claude Code installed via native installer without Node.js
- **Updated Error Messages**
  - Recommends official native installation method
  - Notes that npm installation method is deprecated

### Files Modified
| File | Changes |
|------|---------|
| `src/managers/WindowsCompatibility.ts` | Added native path search, PATH injection, updated error messages |
| `src/utils/EnvironmentChecker.ts` | npm made optional; expanded search paths; updated install prompts |

### Background
Anthropic deprecated the npm installation method after Claude Code 2.1.15, recommending native installers:
- PowerShell: `irm https://claude.ai/install.ps1 | iex`
- WinGet: `winget install Anthropic.ClaudeCode`

## [3.1.2] - 2026-01-17

### Fixed
- **Claude Output Angle Brackets Display**
  - Fixed `<example>`, `<tag>` and other angle bracket content in Claude's output being treated as HTML tags and disappearing
  - Added `escapeHtml()` processing for Claude output, compact summary, and thinking mode content
  - Now matches the same escaping behavior as user input messages

### Changed
- **Playwright MCP Browser Guide Updated**
  - Updated browser version fix instructions for Playwright MCP v1.0.12+
  - New fix command: `npx playwright@latest install chromium`
  - Added version info: Playwright 1.57.0 requires chromium-1200 with `chrome-win64/` structure
  - Updated in: `CLAUDE.md`, `utils.ts` (auto-inject template), `mcpPrompts.ts`

### Files Modified
| File | Changes |
|------|---------|
| `src/ui-v2/ui-script.ts` | Added escapeHtml() for Claude output (line 2559), compact summary (line 2625), thinking mode (line 2736) |
| `src/utils/utils.ts` | Updated playwrightSection template with new browser fix instructions |
| `src/utils/mcpPrompts.ts` | Updated Playwright prompt with browser fix command and device presets info |
| `CLAUDE.md` | Updated Playwright MCP Guide section |

## [3.1.0] - 2026-01-13

### Added
- **Skills Panel Enhancement**
  - **Copy to Clipboard**: Click on any skill item to copy `Use skills: {skill-name}` to clipboard
  - **Copy Button**: Dedicated copy button on the right side of each skill item with visual feedback (checkmark animation)
  - **Enable/Disable Toggle**: Workspace and User Global skills can be enabled/disabled via status button
    - Green "Enabled" button = skill is active
    - Red "Disabled" button = skill is disabled
  - **True Skill Disabling**: Disabled skills are renamed from `SKILL.md` to `SKILL.md.disabled`, making them invisible to Claude CLI
  - **Plugin Skills Protection**: Plugin skills display a blue "Plugin" badge and cannot be toggled (read-only)
  - **Visual Feedback**: Disabled skills show reduced opacity and red "Disabled" status

### Changed
- **SkillManager Refactored**
  - Removed config file-based state management in favor of file renaming approach
  - Skills now detect enabled/disabled state from filename suffix
  - Simplified `toggleSkillState()` method to use file system operations
  - Removed unused methods: `loadDisabledSkills()`, `saveDisabledSkills()`, `getConfigPath()`, `getSkillId()`, `isSkillDisabled()`, `setSkillEnabled()`

### Fixed
- **Template String Escaping Bug**
  - Fixed JavaScript syntax error caused by incorrect single quote escaping in template strings
  - Changed `\'` to `\\'` for proper escaping in backtick strings

### Files Modified
| File | Changes |
|------|---------|
| `src/ui-v2/index.ts` | Added CSS styles for copy-button, skill-status-btn, is-disabled states |
| `src/ui-v2/ui-script.ts` | Added handleCopySkill(), showCopyFeedback(), handleSkillCopy(), handleSkillToggle() functions; redesigned renderSkillItems() |
| `src/services/SkillManager.ts` | Added toggleSkillState() with file renaming; modified loadWorkspaceSkills() and loadUserSkills() to detect .disabled files |
| `src/providers/ClaudeChatProvider.ts` | Added toggleSkillState message handler and _toggleSkillState() method |

## [3.0.9] - 2026-01-13

### Fixed
- **Skills Path Bug Fix**
  - Fixed SkillManager reading from wrong directory (`.claude/commands/` → `.claude/skills/`)
  - Workspace and User skills now correctly load from `.claude/skills/` directory
  - Skills are properly recognized as directories containing `SKILL.md` files
  - Updated UI path display to show correct `.claude/skills/` paths

## [3.0.8] - 2026-01-13

### Changed
- **Tool Icons & Colors Redesign**
  - Updated tool icons for better visual representation:
    - `AskUserQuestion`: 🤷‍♂️ → 🤔 (Thinking face)
    - `KillShell`: 🛑 → 💀 (Skull - "kill process")
    - `Skill`: ⚡ → 🛠️ (Tools)
  - Implemented dynamic color bar for tool messages (left border gradient)
  - Each tool now has its own unique color scheme:
    - `AskUserQuestion`: Dark pink (#be185d → #9d174d)
    - `Task`: Muted violet (#a855f7 → #7c3aed)
    - `EnterPlanMode`: Darker blue (#0284c7 → #1d4ed8)
    - `ExitPlanMode`: Darker gray (#64748b → #475569)
    - `KillShell`: Darker gray (#64748b → #475569)
    - `TaskOutput`: Darker green (#059669 → #047857)
    - `Skill`: Industrial orange (#ea580c → #c2410c)
    - Default: Muted purple (#6366f1 → #4f46e5)
  - Colors are intentionally darker/muted for better dark mode compatibility

### Fixed
- **Claude CLI Temp Files Cleanup**
  - Added automatic cleanup of `tmpclaude-*-cwd` temporary files
  - Cleanup runs on extension activate, deactivate, and after Claude process ends
  - Prevents workspace pollution from leftover temp files

## [3.0.7] - 2026-01-13

### Added
- **Skills Modal Feature**
  - New "Skills: All" button next to "Plugins: All" button
  - Skills modal displays all available Claude Code skills organized by scope
  - Three-tier skill hierarchy: Workspace, User Global, and Plugin Skills
  - Workspace skills: Project-specific skills from `./.claude/commands/`
  - User skills: Global user skills from `~/.claude/commands/`
  - Plugin skills: Read-only skills bundled with installed plugins
  - Collapsible accordion UI with scope-specific border colors
  - Plugin badge displayed on right side for plugin skills
  - Refresh button to reload skills from all sources
  - Skill override detection (higher priority scopes override lower ones)

### New Files
- `src/services/SkillManager.ts` - Skill discovery and management service
  - Singleton pattern with in-memory caching
  - Parses YAML frontmatter from SKILL.md files
  - Supports workspace, user, and plugin skill scopes

## [3.0.6] - 2026-01-12

### Added
- **Language Mode Enhancement: "Only communicate" option**
  - New checkbox in Language selection modal (next to title)
  - When checked: Communication in selected language, code comments remain in English
  - When unchecked: Both communication and code comments use selected language
  - Dynamic description text updates based on selection
  - Setting persists across sessions

### Fixed
- **Plan Mode State Sync**
  - Fixed Plan First switch not resetting when Claude exits Plan Mode
  - Prevents "ENTER PLAN MODE" prompt from being incorrectly added on next message

- **Angle Bracket Display**
  - Fixed user messages containing `<tag>` being incorrectly parsed as HTML
  - Added `escapeHtml()` function to properly display angle brackets in chat
  - Example: `<div>` now displays correctly instead of disappearing

- **Copy Content Line Breaks**
  - Optimized copy function to clean up excessive line breaks
  - Replaces 3+ consecutive newlines with 2 for cleaner clipboard content

### Changed
- Language setting now uses prompt injection instead of official `settings.json`
  - More reliable: works immediately without requiring new session
  - Works with `--resume` sessions (official config doesn't reload on resume)

### Removed
- Removed `ClaudeConfigService.ts` (no longer needed)
  - Language setting via `~/.claude/settings.json` replaced with prompt-based approach

## [3.0.5] - 2026-01-12

### Added
- **Custom CLI Command Name Support**
  - Added "CLI Command Name" field in "API Configuration" section
  - Compatible with relay service subscription clients (e.g. `sssclaude`)
  - Default value is `claude`, relay service users can change to `sssclaude`

### Changed
- Optimized environment check logic to detect based on configured command name
- Updated error messages to guide users in configuring relay services correctly

## [3.0.4]

### Added
- **Plan Mode Status Light**
  - Status light turns purple when Claude enters Plan Mode (via EnterPlanMode tool)
  - Text changes from "Processing" to "Planning" with purple indicator
  - Includes pulse breathing animation same as Processing state
  - Status automatically syncs when Claude calls EnterPlanMode/ExitPlanMode tools
  - Plan First switch and input border also sync with Plan Mode state

### Changed
- **Code Comments Internationalization**
  - Converted all Chinese comments to English for international developers
  - Affected files: `index.ts`, `ui-script.ts`, `MessageProcessor.ts`, `ClaudeChatProvider.ts`

### Fixed
- **ExitPlanMode Error Display**
  - Hidden CLI auto-returned error message for ExitPlanMode tool
  - Same handling as AskUserQuestion to prevent confusing error display

## [3.0.3]

### Fixed
- **Context Window display issues**
  - Fixed Context Window not resetting to 100% after Compact operation
- **Compact button UX improvements**
  - Fixed race condition causing "Compacting conversation..." message to disappear prematurely
  - Fixed intermediate state showing cost statistics before summary appears
  - Now transitions directly from loading state to summary display
- **Compact mode processing state**
  - Fixed `_isCompactMode` flag being reset too early (before process completion)
  - Filtered out `current*` fields from `updateTotals` messages during compact mode
- **Ready state delay**
  - Fixed ~0.5s delay between showing cost info and "Ready" status
  - Now sends `setProcessing: false` in `onFinalResult` callback instead of waiting for `onClose`
- **AskUserQuestion error display**
  - Hidden CLI auto-returned error message `"Error: Answer questions?"`
  - Claude will re-display questions in plain text format

### Changed
- Changed Compact icon from 🗜️ to ⚡ for better visual representation
- Changed Compact summary messages to English for international users:
  - "⚡ Conversation Summary" instead of "⚓️ 对话总结"
  - "This is a summary of the previous conversation. Starting a new conversation now."
- Simplified AskUserQuestion handling (due to CLI `-p` mode architectural limitation)
  - Removed interactive modal UI code (~580 lines of CSS/JS)
  - Questions now answered through normal chat flow

### Added
- Added note in Usage Statistics that subagent usage is excluded from calculations
- Added `dispose()` method to `ClaudeProcessService` for proper process cleanup
- Added `--input-format=stream-json` parameter for consistent JSON messaging
- Added `_buildUserMessage()` method for structured message construction

## [3.0.2]

### Fixed
- Fixed Context Window calculation formula by adding missing `cacheCreationTokens`
  - Previous: Calculation only included `input + cache_read`, causing inaccurate percentage display
  - Fixed: Correct formula is `input + cache_creation + cache_read` (excluding output)
  - Context Window display now matches official Claude Code CLI

## [3.0.1]

### Added
- Added debug logging system with log rotation backup
  - Log file: `debug_log.txt`, backup file: `debug_log.bak`
  - Configurable via `claude-code-chatui.debug.maxLines` setting
- Added Playwright MCP template

### Fixed
- Fixed multiple MCP-related issues
- Fixed Windows path compatibility issues

### Changed
- Optimized token statistics and price calculation accuracy
- Improved status bar display

## [2.1.3]

### Fixed
- Fixed MCP args corruption issue where letter 's' was incorrectly removed from arguments
  - Root cause: Template string escaping issue (`\s` was interpreted as `s` instead of whitespace)
  - Solution: Changed `/\s+/` to `/\\s+/` in template string context
- Fixed global MCP servers not being tested when clicking the Test button
  - Root cause: `testMcpConnection` only read workspace config, ignoring global config
  - Solution: Now uses `getMergedMcpServers()` to get both global and workspace servers
- Fixed global MCP servers not being merged when only global config exists
  - Root cause: Merge logic only triggered when workspace/folder servers existed
  - Solution: Removed conditional check, now always merges all config levels

### Changed
- Improved English localization for console logs and user messages
- Removed debug logging statements for cleaner production output

## [2.1.2]

### Added
- Added Warmup message filtering in usage statistics
  - Excludes warmup conversations from token usage calculations
  - Supports chain filtering for multi-round warmup dialogs
- Added MCP workspace-level configuration isolation
  - User (Global) and Workspace configurations are now displayed separately
  - Each scope has its own "Add MCP Server" and "Add from template" buttons
- Added new MCP templates: n8n, shadcn/ui

### Fixed
- Fixed MCP configuration scope issues where workspace configs could leak to global
- Fixed MCP server deletion not persisting correctly

### Changed
- Redesigned MCP settings UI with split-panel layout (User Global vs Workspace sections)
- Improved button styling with complete text labels and larger Test button

## [2.1.1]

### Added
- Added Gemini Integration feature for AI-assisted responses
- Added secure API key storage using VS Code SecretStorage

### Fixed
- Fixed Windows compatibility issues with npx commands

## [2.1.0]

### Added
- Added MCP (Model Context Protocol) support
- Added HTTP/SSE MCP server type support
- Added MCP server templates for quick setup
- Added Gemini API key auto-injection for gemini-assistant MCP server

### Changed
- Improved configuration management with multi-level support (global/workspace/folder)

## [2.0.0]

### Added
- Complete UI redesign with modern interface
- Added usage statistics dashboard
- Added operation history with undo functionality
- Added thinking intensity control (think/ultrathink modes)
- Added custom API endpoint support

### Changed
- Migrated to new UI architecture (ui-v2)
- Improved Windows native support (no WSL required)
