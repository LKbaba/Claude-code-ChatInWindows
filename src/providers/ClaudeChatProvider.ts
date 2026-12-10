import * as vscode from 'vscode';
import * as fs from 'fs';
import * as cp from 'child_process';
import * as path from 'path';
import { loadUIHtml } from '../ui-loader';
import { resolveNpmPrefix, updateClaudeMdWithPlatformInfo, updateAgentsMdWithPlatformInfo } from '../utils/utils';
import { FileOperationsManager } from '../managers/FileOperationsManager';
import { ConfigurationManagerFacade } from '../managers/config/ConfigurationManagerFacade';
import { CustomCommandsManager } from '../managers/CustomCommandsManager';
import { ClaudeChatViewProvider } from './ClaudeChatViewProvider';
import { BackupManager, RestorePreview } from '../managers/BackupManager';
import { ModelPreferencesManager } from '../managers/ModelPreferencesManager';
import { ConversationManager, EngineHandoffState } from '../managers/ConversationManager';
import { WindowsCompatibility } from '../managers/WindowsCompatibility';
import { ClaudeProcessService } from '../services/ClaudeProcessService';
import { AgyProcessService } from '../services/AgyProcessService';
import { AgyModelCatalog } from '../services/AgyModelCatalog';
import { AgyUsageService, AgyUsageRefreshReason } from '../services/AgyUsageService';
import { resolveAgyExecutable, resetAgyExecutableCache, describeAgyNotFound } from '../services/AgyCli';
import { syncClaudeSkillsToAgy } from '../services/AgySkillsBridge';
import { syncPluginMcpToAgy, AgyMcpSyncResult } from '../services/AgyMcpBridge';
import { buildSharedMemoryPromptPrefix, resolveClaudeProjectMemoryDir } from '../services/AgyMemoryBridge';
import { MessageProcessor } from '../services/MessageProcessor';
import { OperationTracker } from '../managers/OperationTracker';
import { UndoRedoManager } from '../managers/UndoRedoManager';
import { OperationPreviewService } from '../services/OperationPreview';
import { expandVariables } from '../utils/configUtils';
import { StatisticsCache, StatisticsEntry } from '../services/StatisticsCache';
import { StatsWorkerPool } from '../services/StatsWorkerPool';
import { RawStatsEntry } from '../services/statsWorker';
import { VALID_MODELS, ValidModel, MODEL_DISPLAY_NAMES, normalizeModelId, RateLimitWindowState, ChatEngine, isAgyEffortSupported } from '../utils/constants';
import { PluginManager } from '../services/PluginManager';
import { SkillManager } from '../services/SkillManager';
import { HooksConfigManager } from '../services/HooksConfigManager';
import { secretService, SecretService } from '../services/SecretService';
import { debugLog, debugWarn, debugError } from '../services/DebugLogger';
// ClaudeConfigService removed - language setting now implemented entirely via prompts

// Compute mode settings interface
interface ComputeModeSettings {
	mode: 'auto' | 'max';           // Compute mode selection
	enhanceSubagents: boolean;       // Whether to enhance subagents (independent setting)
	subagentModel?: string;          // Subagent model when enhancement is enabled (defaults to Sonnet 5.5)
}

// RateLimitWindowState is imported from '../utils/constants'

// Max mode pins background tasks (ANTHROPIC_DEFAULT_HAIKU_MODEL) to this model (requires CLI >= 2.1.284)
const MAX_MODE_MODEL = 'claude-sonnet-5-5';

// Models offered for enhanced subagents; must match the subagent radios in getBodyContent.ts.
// Sonnet 4.6 was dropped in v4.2.0 (Sonnet 5.5 is cheaper and stronger); saved values migrate to the default.
// Opus 5.5 is opt-in only: about 2x the Sonnet 5.5 price per token (requires CLI >= 2.1.280).
const SUBAGENT_MODELS: readonly string[] = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-sonnet-5'];
const SUBAGENT_DEFAULT_MODEL = 'claude-sonnet-5-5';

function resolveSubagentModel(model?: string): string {
	return model && SUBAGENT_MODELS.includes(model) ? model : SUBAGENT_DEFAULT_MODEL;
}

export class ClaudeChatProvider {
	private _panel: vscode.WebviewPanel | undefined;
	private _disposables: vscode.Disposable[] = [];
	private _totalCost: number = 0;
	private _totalTokensInput: number = 0;
	private _totalTokensOutput: number = 0;
	private _requestCount: number = 0;
	private _currentSessionId: string | undefined;
	private _conversationId: string | undefined;  // Main conversation ID that persists across sessions
	private _treeProvider: ClaudeChatViewProvider | undefined;
	private _selectedModel: string = 'claude-sonnet-4-6'; // Default to Sonnet 4.6
	private _activeEngine: ChatEngine = 'claude';
	private _agySelectedModel: string = 'gemini-4-neon';
	// One chat window, one native CLI session per engine. The inactive engine's session id is
	// parked here; _handoffCursor[engine] = conversation index that engine's session has seen.
	private _parkedSessionIds: Partial<Record<ChatEngine, string>> = {};
	private _handoffCursor: Partial<Record<ChatEngine, number>> = {};
	private static readonly HANDOFF_MAX_CHARS = 40_000;
	private _npmPrefixPromise: Promise<string | undefined>;
	private _fileOperationsManager: FileOperationsManager;
	private _configurationManager: ConfigurationManagerFacade;
	private _customCommandsManager: CustomCommandsManager;
	private _backupManager: BackupManager;
	private _modelPreferences: ModelPreferencesManager;
	private _agyModelPreferences: ModelPreferencesManager;
	private _conversationManager: ConversationManager;
	private _windowsCompatibility: WindowsCompatibility;
	private _processService: ClaudeProcessService;
	private _agyProcessService: AgyProcessService;
	private _agyModelCatalog: AgyModelCatalog;
	private _agyUsageService: AgyUsageService;
	private _messageProcessor: MessageProcessor;
	private _operationTracker: OperationTracker;
	private _undoRedoManager: UndoRedoManager;
	private _operationPreviewService: OperationPreviewService;
	private _statisticsCache: StatisticsCache;
	private _statsWorkerPool: StatsWorkerPool;
	private _statsDiskCacheReady: Promise<void>;
	private _isCompactMode: boolean = false; // Compact mode flag
	private _compactSummaryBuffer: string = ''; // Compact summary buffer
	// Set after a checkpoint restore; prepended to the next user message so Claude
	// knows files changed under it (restore rewinds files only, not the conversation)
	private _pendingRestoreNote: string | undefined;
	// Consecutive auto-retry counter for the Opus 4.8 "tool call leaked as
	// plain text" regression (see MessageProcessor.consumeLeakedToolCall).
	// Reset after any clean turn or new session; capped to avoid loops.
	private _toolCallLeakRetryCount: number = 0;
	private static readonly MAX_TOOL_CALL_LEAK_RETRIES = 2;
	private static readonly TOOL_CALL_LEAK_RETRY_PROMPT =
		'Your previous response emitted a tool call as raw text markup instead of a structured tool call, so it was NOT executed. Re-issue that tool call properly and continue the task.';

	// Static model pricing data (using Map for better lookup efficiency)
	private static readonly MODEL_PRICING = new Map<string, { input: number; output: number }>([
		// Fable model series pricing (5th-gen flagship, Mythos-class)
		// NOTE: '-5-x' keys must stay before 'claude-fable-5' — prefix fallback iterates insertion order
		['claude-fable-5-2', { input: 8.00, output: 40.00 }],             // Fable 5.2 latest flagship, 1M context (requires CLI >= 2.1.321)
		['claude-fable-5-1', { input: 10.00, output: 50.00 }],            // Fable 5.1 previous flagship, 1M context (requires CLI >= 2.1.257 per docs; 2.1.251 observed in a real error)
		['claude-fable-5', { input: 10.00, output: 50.00 }],              // Fable 5 flagship, 1M context (requires CLI >= 2.1.170)
		// Opus model series pricing
		// NOTE: 'claude-opus-5-5' must stay before 'claude-opus-5' — prefix fallback iterates insertion order
		['claude-opus-5-5', { input: 4.00, output: 20.00 }],              // Opus 5.5 latest Opus flagship, 1M context (requires CLI >= 2.1.280)
		['claude-opus-5', { input: 5.00, output: 25.00 }],                // Opus 5 legacy flagship, 1M context (requires CLI >= 2.1.219)
		['claude-opus-4-8', { input: 5.00, output: 25.00 }],               // Opus 4.8 latest flagship (May 2026)
		['claude-opus-4-7', { input: 5.00, output: 25.00 }],               // Opus 4.7 previous flagship with self-verification
		['claude-opus-4-6', { input: 5.00, output: 25.00 }],               // Opus 4.6 previous flagship with Adaptive Thinking
		['claude-opus-4-5-20251101', { input: 5.00, output: 25.00 }],    // Opus 4.5 legacy (kept for history)
		['claude-opus-4-1-20250805', { input: 15.00, output: 75.00 }],   // Opus 4.1 flagship model
		['claude-opus-4-20250514', { input: 15.00, output: 75.00 }],     // Opus 4
		['claude-3-opus-20240229', { input: 15.00, output: 75.00 }],     // Claude 3 Opus
		// Sonnet model series pricing
		// Sonnet 5 = $2/$10: the launch price became permanent on 2026-08-10; the planned 9/1 rise to $3/$15 was cancelled.
		// Note: new tokenizer produces ~30% more tokens for the same content than Sonnet 4.6.
		// NOTE: 'claude-sonnet-5-5' must stay before 'claude-sonnet-5' — prefix fallback iterates insertion order
		['claude-sonnet-5-5', { input: 2.00, output: 10.00 }],           // Sonnet 5.5 latest Sonnet, 1M context (requires CLI >= 2.1.284)
		['claude-sonnet-5', { input: 2.00, output: 10.00 }],             // Sonnet 5 previous Sonnet (requires CLI >= 2.1.197)
		['claude-sonnet-4-6', { input: 3.00, output: 15.00 }],           // Sonnet 4.6 latest intelligent model
		['claude-sonnet-4-5-20250929', { input: 3.00, output: 15.00 }],  // Sonnet 4.5 previous intelligent model
		['claude-sonnet-4-20250514', { input: 3.00, output: 15.00 }],    // Sonnet 4
		['claude-3-5-sonnet-20241022', { input: 3.00, output: 15.00 }],  // Claude 3.5 Sonnet
		['claude-3-5-sonnet-20240620', { input: 3.00, output: 15.00 }],
		['claude-3-sonnet-20240229', { input: 3.00, output: 15.00 }],    // Claude 3 Sonnet
		// Haiku model series pricing
		['claude-haiku-5-5', { input: 0.10, output: 0.50 }],             // Haiku 5.5 latest Haiku, 1M context (requires CLI >= 2.1.293); 5x above 100K prompt, see LONG_PROMPT_PRICING
		['claude-haiku-4-5-20251001', { input: 1.00, output: 5.00 }],    // Haiku 4.5 cost-effective model
		['claude-3-haiku-20240307', { input: 0.25, output: 1.25 }],      // Claude 3 Haiku
	]);

	// globalState keys for the last known 5-hour / weekly usage (see _handleRateLimitInfo)
	private static readonly RATE_LIMIT_5H_KEY = 'claude.rateLimit5h';
	private static readonly RATE_LIMIT_7D_KEY = 'claude.rateLimit7d';

	// Prompt cache pricing, as multipliers of the base input price
	// (docs/md/api/about-claude__pricing.md, 2026-09). Only used when a log
	// entry has no costUSD. Cache reads are 0.1x except on the models below;
	// writes are 1.25x for the 5-minute TTL and 2x for the 1-hour TTL.
	private static readonly CACHE_READ_MULTIPLIERS = new Map<string, number>([
		['claude-fable-5-2', 0.025],
		['claude-fable-5-1', 0.025],
		['claude-mythos-5-1', 0.025],
		['claude-opus-5-5', 0.05],
		['claude-sonnet-5-5', 0.05],
	]);
	private static readonly DEFAULT_CACHE_READ_MULTIPLIER = 0.1;
	private static readonly CACHE_WRITE_5M_MULTIPLIER = 1.25;
	private static readonly CACHE_WRITE_1H_MULTIPLIER = 2;

	// Prompt-length pricing tiers (docs/md/api/about-claude__pricing.md, 2026-10).
	// A request whose prompt (input + cache reads + cache writes) exceeds the threshold
	// pays every token category at `multiplier` x the base price.
	private static readonly LONG_PROMPT_PRICING = new Map<string, { threshold: number; multiplier: number }>([
		['claude-haiku-5-5', { threshold: 100_000, multiplier: 5 }],     // $0.10/$0.50 -> $0.50/$2.50
	]);

	private static _getLongPromptMultiplier(modelId: string, promptTokens: number): number {
		const normalized = normalizeModelId(modelId);
		for (const [prefix, tier] of ClaudeChatProvider.LONG_PROMPT_PRICING) {
			if (normalized.startsWith(prefix)) {
				return promptTokens > tier.threshold ? tier.multiplier : 1;
			}
		}
		return 1;
	}

	private static _getCacheReadMultiplier(modelId: string): number {
		const normalized = normalizeModelId(modelId);
		for (const [prefix, multiplier] of ClaudeChatProvider.CACHE_READ_MULTIPLIERS) {
			if (normalized.startsWith(prefix)) {
				return multiplier;
			}
		}
		return ClaudeChatProvider.DEFAULT_CACHE_READ_MULTIPLIER;
	}

	constructor(
		private readonly _extensionUri: vscode.Uri,
		private readonly _context: vscode.ExtensionContext
	) {
		this._npmPrefixPromise = resolveNpmPrefix();
		// Initialize managers
		this._fileOperationsManager = new FileOperationsManager();
		this._configurationManager = new ConfigurationManagerFacade();
		this._customCommandsManager = new CustomCommandsManager(this._context);
		this._backupManager = new BackupManager(this._context);
		this._modelPreferences = new ModelPreferencesManager(this._context.globalState);
		this._agyModelCatalog = new AgyModelCatalog(this._context.globalState);
		this._agyUsageService = new AgyUsageService(this._context.globalState);
		this._agyModelPreferences = new ModelPreferencesManager(this._context.globalState, {
			keyPrefix: 'agy',
			getModels: () => this._agyModelCatalog.getModels(),
			isEffortSupported: (id, level) => isAgyEffortSupported(this._agyModelCatalog.getModels(), id, level)
		});
		this._conversationManager = new ConversationManager(this._context);
		this._windowsCompatibility = new WindowsCompatibility(this._npmPrefixPromise, this._configurationManager);
		
		// Initialize operation tracking
		this._operationTracker = new OperationTracker(this._context);
		this._undoRedoManager = new UndoRedoManager(this._context, this._operationTracker);
		this._operationPreviewService = new OperationPreviewService(this._operationTracker);
		
		// Initialize services
		this._processService = new ClaudeProcessService(
			this._windowsCompatibility,
			this._configurationManager,
			this._conversationManager
		);
		this._agyProcessService = new AgyProcessService(this._windowsCompatibility);
		
		const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
		this._messageProcessor = new MessageProcessor(
			this._conversationManager,
			this._operationTracker,
			workspaceFolder?.uri.fsPath
		);
		
		// Initialize statistics cache + disk persistence layer (globalStorage)
		this._statisticsCache = new StatisticsCache();
		this._statsDiskCacheReady = this._statisticsCache
			.initDiskCache(this._context.globalStorageUri.fsPath)
			.catch((e) => {
				debugWarn('Statistics', 'Disk cache init failed, falling back to cold start', e);
			});

		// Initialize statistics worker pool (workers are spawned per run)
		this._statsWorkerPool = new StatsWorkerPool((m) => debugLog('StatsWorkerPool', m));
		
		// Initialize conversations
		this._conversationManager.initializeConversations();
		
		// Initialize backup repository asynchronously
		// We don't await here to avoid blocking constructor, but we'll ensure it's ready in show()
		this._backupManager.initializeBackupRepo().catch(error => {
			debugError('ClaudeChatProvider', 'Failed to initialize backup repo', error);
		});

		// Migrate legacy plaintext API key to SecretStorage (runs once, no-op if already migrated)
		this._configurationManager.migrateApiKeyIfNeeded().catch(error => {
			debugError('ClaudeChatProvider', 'Failed to migrate API key', error);
		});

		// "xhigh" thinking intensity was removed in v4.1.8; rewrite saved values to "ultrathink"
		this._configurationManager.migrateLegacyThinkingIntensity().catch(error => {
			debugError('ClaudeChatProvider', 'Failed to migrate thinking intensity', error);
		});

		// Load saved model preference (default to Sonnet 4.6)
		this._selectedModel = this._context.workspaceState.get('claude.selectedModel', 'claude-sonnet-4-6');
		// The "opus" / "sonnet" aliases were removed from the picker in v4.1.8
		if (this._selectedModel === 'opus' || this._selectedModel === 'sonnet') {
			debugLog('ClaudeChatProvider', 'Migrating removed model alias to default', { from: this._selectedModel });
			this._selectedModel = 'default';
			this._context.workspaceState.update('claude.selectedModel', 'default');
		}

		// Load saved engine & Antigravity model preference
		const savedEngine = this._context.workspaceState.get<string>('chatui.activeEngine', 'claude');
		this._activeEngine = savedEngine === 'agy' ? 'agy' : 'claude';
		this._agySelectedModel = this._context.workspaceState.get<string>('agy.selectedModel', 'gemini-4-neon');

		// Invalidate cached agy path when user updates executablePath setting.
		// Registered on the extension context, NOT on _disposables: dispose() empties
		// _disposables every time the chat panel closes (Cursor also recreates the panel
		// right after activation), while this provider instance lives on for the whole
		// session. Keeping the listener here would silently stop it after the first close.
		this._context.subscriptions.push(
			vscode.workspace.onDidChangeConfiguration(e => {
				if (e.affectsConfiguration('claudeCodeChatUI.agy.executablePath')) {
					resetAgyExecutableCache();
					this._sendEngineState();
				}
				if (e.affectsConfiguration('claudeCodeChatUI.agy.shareClaudeSkills')) {
					this._syncAgySkills();
				}
				if (e.affectsConfiguration('claudeCodeChatUI.agy.sharePluginMcp')
					|| e.affectsConfiguration('claudeCodeChatUI.mcp.servers')
					|| e.affectsConfiguration('claudeCodeChatUI.mcp.enabled')) {
					void this._syncAgyMcp();
					if (this._activeEngine === 'agy') {
						void this._syncAgentsMd();
					}
				}
				if (e.affectsConfiguration('claudeCodeChatUI.agy.autoManageAgentsMd')
					|| e.affectsConfiguration('claudeCodeChatUI.agy.shareClaudeMemory')
					|| e.affectsConfiguration('claudeCodeChatUI.windows.gitBashPath')) {
					if (this._activeEngine === 'agy') {
						void this._syncAgentsMd();
					}
				}
			})
		);

		// Keep the agy skills / MCP manifests current whenever a panel opens in Antigravity mode
		if (this._activeEngine === 'agy') {
			this._syncAgySkills();
			void this._syncAgyMcp();
		}

		// Restore compute mode state
		this._restoreComputeModeState();

		// Custom commands are now loaded by CustomCommandsManager

		// Resume session from latest conversation
		const latestConversation = this._conversationManager.getLatestConversation();
		this._currentSessionId = latestConversation?.sessionId;
		
		// Set conversationId from latest conversation
		// This ensures operations from the same conversation are grouped together
		if (latestConversation?.sessionId) {
			this._conversationId = latestConversation.sessionId;
		}
		
		// Load saved operations
		this._operationTracker.loadOperations()
			.then(() => {
				// Send operation history after loading
				this._sendOperationHistory();
			})
			.catch(error => {
				debugError('ClaudeChatProvider', 'Failed to load operations', error);
			});
		
		// Set current session in operation tracker using conversationId
		if (this._conversationId) {
			this._operationTracker.setCurrentSession(this._conversationId);
		}
	}

	public async show() {
		const column = vscode.ViewColumn.Two;

		if (this._panel) {
			// Fix: reveal in current column instead of forcing ViewColumn.Two,
			// which causes Cursor to dispose and recreate the panel on layout conflict.
			// preserveFocus=true prevents stealing focus from the user's active editor.
			this._panel.reveal(this._panel.viewColumn ?? vscode.ViewColumn.Active, true);
			return;
		}
		
		// Ensure backup repository is initialized
		await this._backupManager.initializeBackupRepo();
		
		// Update workspace rules file (CLAUDE.md for Claude Code, AGENTS.md for Antigravity)
		const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
		if (workspaceFolder && this._activeEngine === 'claude') {
			// Get currently enabled MCP servers
			const mcpStatus = this._configurationManager.getMcpStatus();
			await updateClaudeMdWithPlatformInfo(workspaceFolder, mcpStatus.servers);
		} else if (workspaceFolder && this._activeEngine === 'agy') {
			await this._syncAgentsMd(workspaceFolder);
		}

		this._panel = vscode.window.createWebviewPanel(
			'claudeChat',
			'Claude Code Chat',
			column,
			{
				enableScripts: true,
				retainContextWhenHidden: true,
				localResourceRoots: [this._extensionUri]
			}
		);

		// Set icon for the webview tab using URI path
		const iconPath = vscode.Uri.joinPath(this._extensionUri, 'icon.png');
		this._panel.iconPath = iconPath;

		// Load HTML asynchronously based on UI version
		this._panel.webview.html = await this._getHtmlForWebview();

		this._panel.onDidDispose(() => this.dispose(), null, this._disposables);

		this._panel.webview.onDidReceiveMessage(
			async message => {
				switch (message.type) {
					case 'sendMessage':
						this._sendMessageToClaude(message.text, message.planMode, message.thinkingMode, message.languageMode, message.selectedLanguage, message.onlyCommunicate);
						return;
					case 'newSession':
						this._newSession();
						return;
					case 'restoreCommit':
						this._handleRestoreCommit(message.commitSha, !!message.isUndo);
						return;
					case 'getConversationList':
						this._sendConversationList();
						return;
					case 'getStatistics':
						this._sendStatistics(message.statsType);
						return;
					case 'getWorkspaceFiles':
						this._sendWorkspaceFiles(message.searchTerm, message.requestId);
						return;
					case 'selectImageFile':
						const imagePaths = await this._fileOperationsManager.selectImageFiles();
						imagePaths.forEach((filePath: string) => {
							// Get webview-accessible URI
							const fileUri = vscode.Uri.file(filePath);
							const webviewUri = this._panel?.webview.asWebviewUri(fileUri);
							
							this._panel?.webview.postMessage({
								type: 'imagePath',
								path: filePath,
								webviewUri: webviewUri?.toString()
							});
						});
						return;
					case 'loadConversation':
						this.loadConversation(message.filename);
						return;
					case 'stopRequest':
						this._stopClaudeProcess();
						return;
					case 'getSettings':
						this._sendCurrentSettings();
						return;
					case 'updateSettings':
						this._updateSettings(message.settings);
						return;
					case 'clearApiKey':
						this._clearApiKey();
						return;
					case 'updateMcpServers':
						// Update MCP server configuration for the specified scope
						this._updateMcpServersForScope(message.scope, message.servers);
						return;
					case 'testMcpConnection':
						this._testMcpConnection();
						return;
					case 'getMcpTools':
						this._getMcpTools(message.serverId, message.serverName);
						return;
					case 'getInstalledPlugins':
						// Get cached plugin list
						this._getInstalledPlugins();
						return;
					case 'refreshPlugins':
						// Refresh plugin list
						this._refreshPlugins();
						return;
					case 'getInstalledSkills':
						// Get installed skills list
						this._getInstalledSkills();
						return;
					case 'refreshSkills':
						// Refresh skills list
						this._refreshSkills();
						return;
					case 'toggleSkillState':
						// Toggle skill enabled/disabled state
						await this._toggleSkillState(message.skillName, message.scope);
						return;
					// Hooks management messages
					case 'getConfiguredHooks':
						this._getConfiguredHooks();
						return;
					case 'refreshHooks':
						this._refreshHooks();
						return;
					case 'addHook':
						await this._addHook(message.hook);
						return;
					case 'removeHook':
						await this._removeHook(message.hookId);
						return;
					case 'toggleHookState':
						await this._toggleHookState(message.hookId);
						return;
					case 'updateHook':
						await this._updateHook(message.hookId, message.changes);
						return;
					case 'getHookTemplates':
						this._getHookTemplates();
						return;
					case 'applyHookTemplate':
						await this._applyHookTemplate(message.templateName, message.scope);
						return;
					case 'getClipboardText':
						const clipboardText = await this._fileOperationsManager.getClipboardText();
						this._panel?.webview.postMessage({
							type: 'clipboardText',
							data: clipboardText
						});
						return;
					case 'pasteImage':
						await this._handlePasteImage(message.imageData, message.mimeType);
						return;
					case 'setEngine':
						await this._setEngine(message.engine);
						return;
					case 'refreshAgyModels':
						resetAgyExecutableCache();
						await this._agyModelCatalog.refresh(true);
						this._sendModelConfig();
						this._sendEngineState();
						return;
					case 'refreshAgyUsage':
						await this._refreshAgyUsage('manual');
						return;
					case 'selectModel':
						this._setSelectedModel(message.model);
						return;
					case 'setModelEffort':
						await this._currentModelPreferences().setEffort(String(message.model), String(message.level));
						this._sendModelConfig();
						return;
					case 'setModelHidden':
						await this._currentModelPreferences().setHidden(String(message.model), !!message.hidden, this._currentModel());
						this._sendModelConfig();
						return;
					case 'resetModelConfig':
						await this._currentModelPreferences().reset();
						this._sendModelConfig();
						return;
					case 'getModelConfig':
						// Re-sent when the Config panel opens, so the env override notice is current
						this._sendModelConfig();
						return;
					case 'selectMode':
						this._handleModeSelection(message.mode);
						return;
					case 'updateSubagentMode':
						this._handleSubagentEnhancement(message.enabled, message.model);
						return;
					case 'openModelTerminal':
						this._openModelTerminal();
						return;
					case 'executeSlashCommand':
						this._executeSlashCommand(message.command);
						return;
					case 'openFile':
						// Handle file path click event
						if (message.file) {
							// New message format with file, line, endLine
							this._openFileAtLine(message.file, message.line, message.endLine);
						} else if (message.filePath) {
							// Compatible with old message format
							this._fileOperationsManager.openFileInEditor(message.filePath);
						}
						return;
					case 'getCustomCommands':
						this._sendCustomCommands();
						return;
					case 'saveCustomCommand':
						await this._customCommandsManager.saveCommand(message.command);
						this._sendCustomCommands();
						return;
					case 'deleteCustomCommand':
						await this._customCommandsManager.deleteCommand(message.commandId);
						this._sendCustomCommands();
						return;
					case 'executeCustomCommand':
						this._executeCustomCommand(message.command);
						return;
					case 'previewOperation':
						this._previewOperation(message.operationId, message.action);
						return;
					case 'undoOperation':
						this._undoOperation(message.operationId);
						return;
					case 'redoOperation':
						this._redoOperation(message.operationId);
						return;
					case 'getOperationHistory':
						this._sendOperationHistory();
						return;
					case 'compactConversation':
						this._compactConversation(message.languageMode, message.selectedLanguage);
						return;
					// Gemini Integration related message handling
					case 'updateGeminiIntegration':
						this._updateGeminiIntegration(message.enabled);
						return;
					case 'updateGeminiApiKey':
						this._updateGeminiApiKey(message.apiKey);
						return;
					case 'getGeminiIntegration':
						this._sendGeminiIntegrationConfig();
						return;
					case 'deleteGeminiApiKey':
						this._deleteGeminiApiKey();
						return;
					case 'importVertexCredentials':
						this._importVertexCredentials();
						return;
					case 'deleteVertexCredentials':
						this._deleteVertexCredentials();
						return;
					case 'updateGeminiAuthMode':
						this._updateGeminiAuthMode(message.mode);
						return;
					case 'updateVertexProject':
						this._updateVertexProject(message.project);
						return;
					// Grok Integration related message handling
					case 'updateGrokIntegration':
						this._updateGrokIntegration(message.enabled);
						return;
					case 'updateGrokApiKey':
						this._updateGrokApiKey(message.apiKey);
						return;
					case 'deleteGrokApiKey':
						this._deleteGrokApiKey();
						return;
					// Codex Integration (prompt-only, no MCP server)
					case 'updateCodexIntegration':
						this._updateCodexIntegration(message.enabled);
						return;
				}
			},
			null,
			this._disposables
		);

		// Resume session from latest conversation
		const latestConversation = this._conversationManager.getLatestConversation();
		this._currentSessionId = latestConversation?.sessionId;
		
		// Ensure conversationId is set
		if (latestConversation?.sessionId && !this._conversationId) {
			this._conversationId = latestConversation.sessionId;
		}

		// Load latest conversation history if available
		if (latestConversation) {
			this._loadConversationHistory(latestConversation.filename);
		}

		// Send ready message immediately
		setTimeout(() => {
			// Send current session info if available
			if (this._currentSessionId) {
				this._panel?.webview.postMessage({
					type: 'sessionResumed',
					data: {
						sessionId: this._currentSessionId
					}
				});
			}

			this._panel?.webview.postMessage({
				type: 'ready',
				data: 'Ready to chat with Claude Code! Type your message below.'
			});

			// Send operation history after ready
			this._sendOperationHistory();

			// Send active engine state before model config & selection so the webview
			// knows whether to render Claude or Antigravity on the very first frame
			this._sendEngineState();

			// Send per-model effort / visibility before the model, so the model button
			// label already knows the effort level when it is rendered
			this._sendModelConfig();

			// Send current model to webview
			this._panel?.webview.postMessage({
				type: 'modelSelected',
				model: this._currentModel()
			});

			// Send extension version
			const extension = vscode.extensions.getExtension('lkbaba.claude-code-chatui');
			const version = extension?.packageJSON?.version || '1.2.0';
			this._panel?.webview.postMessage({
				type: 'extensionVersion',
				version: version
			});

			// Send AI Integration configs to webview
			this._sendGeminiIntegrationConfig();
			this._sendGrokIntegrationConfig();
			this._sendCodexIntegrationConfig();

			// Last known 5-hour / weekly usage (shared across windows, survives restarts)
			this._sendRateLimits();
			if (this._activeEngine === 'agy') {
				this._sendAgyRateLimits();
				void this._refreshAgyUsage('panel');
				void this._agyModelCatalog.refresh().then(() => {
					if (this._activeEngine === 'agy') {
						this._sendModelConfig();
						this._sendEngineState();
					}
				});
			}

		}, 100);
	}

	/**
	 * Store the 5-hour and weekly usage from a CLI rate_limit_event and push them to the webview.
	 * CLI 2.1.280 puts the numbers in unifiedWindows.five_hour / seven_day; a top-level
	 * utilization/resetsAt only describes the window named by rateLimitType.
	 * Stored in globalState so every window and restart shows the latest value.
	 */
	private async _handleRateLimitInfo(info: any): Promise<void> {
		try {
			await this._storeRateLimitWindow(info, 'five_hour', ClaudeChatProvider.RATE_LIMIT_5H_KEY, 'rateLimit5h');
			await this._storeRateLimitWindow(info, 'seven_day', ClaudeChatProvider.RATE_LIMIT_7D_KEY, 'rateLimit7d');

			// Verified Ultra accounts have no 5-hour limit, so the CLI stops sending five_hour.
			// Once the stored 5h window has expired and a per-window snapshot arrives without it,
			// drop the stale value so the 5h ring hides instead of sitting at 0% forever.
			const windows = info?.unifiedWindows;
			if (windows && !windows.five_hour && windows.seven_day && info?.rateLimitType !== 'five_hour') {
				const previous = this._context.globalState.get<RateLimitWindowState>(ClaudeChatProvider.RATE_LIMIT_5H_KEY);
				if (previous && (!previous.resetsAt || previous.resetsAt < Date.now() / 1000)) {
					await this._context.globalState.update(ClaudeChatProvider.RATE_LIMIT_5H_KEY, undefined);
					debugLog('ClaudeChatProvider', 'Cleared expired 5h rate limit (no five_hour window reported)');
					this._panel?.webview.postMessage({ type: 'rateLimit5h', data: null });
				}
			}
		} catch (error) {
			debugError('ClaudeChatProvider', 'Failed to handle rate limit info', error);
		}
	}

	/**
	 * Store one limit window (five_hour or seven_day) from a rate_limit_event, if the event has data for it.
	 */
	private async _storeRateLimitWindow(
		info: any,
		windowName: 'five_hour' | 'seven_day',
		stateKey: string,
		messageType: 'rateLimit5h' | 'rateLimit7d'
	): Promise<void> {
		const isNamedEvent = info?.rateLimitType === windowName;
		const window = info?.unifiedWindows?.[windowName];
		if (!window && !isNamedEvent) {
			return;
		}

		const previous = this._context.globalState.get<RateLimitWindowState>(stateKey);
		const pickNumber = (...values: any[]) => values.find(v => typeof v === 'number' && isFinite(v));
		const resetsAt = pickNumber(window?.resetsAt, isNamedEvent ? info.resetsAt : undefined, previous?.resetsAt);
		// Missing utilization: keep the previous percentage (same window only),
		// only refreshing the timestamp
		const sameWindow = !!previous && previous.resetsAt === resetsAt;
		const utilization = pickNumber(
			window?.utilization,
			isNamedEvent ? info.utilization : undefined,
			sameWindow ? previous?.utilization : undefined
		);
		if (utilization === undefined) {
			return;
		}
		// The top-level status belongs to the window named by rateLimitType
		const status = isNamedEvent && typeof info.status === 'string'
			? info.status
			: (sameWindow && previous ? previous.status : 'allowed');

		const state: RateLimitWindowState = { utilization, status, resetsAt, updatedAt: Date.now() };
		await this._context.globalState.update(stateKey, state);
		debugLog('ClaudeChatProvider', `Stored ${windowName} rate limit`, state);
		this._panel?.webview.postMessage({ type: messageType, data: state });
	}

	private _isAnyProcessRunning(): boolean {
		return this._processService.isProcessRunning() || this._agyProcessService.isProcessRunning();
	}

	private _currentModel(): string {
		return this._activeEngine === 'agy' ? this._agySelectedModel : this._selectedModel;
	}

	private _currentModelPreferences(): ModelPreferencesManager {
		return this._activeEngine === 'agy' ? this._agyModelPreferences : this._modelPreferences;
	}

	/**
	 * Push per-model effort levels and hidden models to the webview (model picker + Config panel)
	 */
	private _sendModelConfig(): void {
		const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
		const snapshot = this._currentModelPreferences().getSnapshot(workspaceRoot);
		const catalog = this._activeEngine === 'agy' ? this._agyModelCatalog.getCached() : undefined;
		this._panel?.webview.postMessage({
			type: 'modelConfig',
			data: {
				...snapshot,
				engine: this._activeEngine,
				...(catalog ? {
					catalog: {
						source: catalog.source,
						agyVersion: catalog.agyVersion,
						authRequired: catalog.authRequired === true
					}
				} : {})
			}
		});
	}

	/**
	 * Push the active engine and Antigravity availability metadata to the webview.
	 */
	private _sendEngineState(): void {
		const exe = resolveAgyExecutable();
		const cached = this._agyModelCatalog.getCached();
		this._panel?.webview.postMessage({
			type: 'engineChanged',
			data: {
				engine: this._activeEngine,
				model: this._currentModel(),
				agy: {
					available: !!exe,
					path: exe?.path || '',
					version: cached.agyVersion || '',
					authRequired: cached.authRequired === true
				}
			}
		});
	}

	/**
	 * Switch active engine between Claude Code and Antigravity.
	 * Rejects while a turn is running; auto-saves and starts a new session when non-empty.
	 */
	private async _setEngine(requestedEngine: unknown): Promise<void> {
		const engine: ChatEngine | null = requestedEngine === 'claude' || requestedEngine === 'agy'
			? requestedEngine
			: null;
		if (!engine) {
			return;
		}
		if (engine === this._activeEngine) {
			this._sendEngineState();
			return;
		}
		if (this._isAnyProcessRunning()) {
			const msg = 'Wait for the current reply to finish or press Stop before switching engines.';
			this._panel?.webview.postMessage({ type: 'error', data: `⚠️ ${msg}` });
			return;
		}

		const hadMessages = this._conversationManager.currentConversation.length > 0;

		// Keep the chat: park this engine's native session and pick up the target's (if any).
		// The target engine is caught up via a transcript hand-off on the next message.
		const previousEngine = this._activeEngine;
		if (this._currentSessionId) {
			this._parkedSessionIds[previousEngine] = this._currentSessionId;
		} else {
			delete this._parkedSessionIds[previousEngine];
		}
		this._currentSessionId = this._parkedSessionIds[engine];
		const resumesExisting = !!this._currentSessionId;
		debugLog('ClaudeChatProvider', 'Engine switched, chat kept', {
			from: previousEngine,
			to: engine,
			resumesExisting,
			pendingHandoffFrom: this._handoffCursor[engine] ?? 0,
			messages: this._conversationManager.currentConversation.length
		});

		this._activeEngine = engine;
		await this._context.workspaceState.update('chatui.activeEngine', engine);
		// Context ring belongs to the previous engine's session; show "unknown" until the next turn
		this._panel?.webview.postMessage({ type: 'contextReset' });

		this._sendEngineState();
		this._sendModelConfig();
		this._panel?.webview.postMessage({
			type: 'modelSelected',
			model: this._currentModel()
		});

		if (hadMessages) {
			const label = engine === 'agy' ? 'Antigravity' : 'Claude Code';
			const otherLabel = engine === 'agy' ? 'Claude Code' : 'Antigravity';
			// Toggling back and forth without sending anything should leave one notice, not a stack
			const isSwitchNotice = (m: { messageType: string; data: any }) =>
				m.messageType === 'system' && typeof m.data === 'string' && /^Switched (back )?to /.test(m.data);
			if (this._conversationManager.removeLastMessageIf(isSwitchNotice)) {
				this._panel?.webview.postMessage({ type: 'removeLastSystemNotice' });
				// Cursors must not point past the (now shorter) conversation
				const len = this._conversationManager.currentConversation.length;
				for (const key of Object.keys(this._handoffCursor) as ChatEngine[]) {
					if ((this._handoffCursor[key] ?? 0) > len) {
						this._handoffCursor[key] = len;
					}
				}
			}
			const pendingCount = this._conversationManager.currentConversation.length - (this._handoffCursor[engine] ?? 0);
			this._sendAndSaveMessage({
				type: 'system',
				data: resumesExisting
					? `Switched back to ${label} · same chat, its session continues${pendingCount > 0 ? ` (the ${otherLabel} exchange is handed over with your next message)` : ''}`
					: `Switched to ${label} · same chat continues (the ${otherLabel} history is handed over with your next message)`
			});
			void this._saveCurrentConversation();
		}

		if (engine === 'agy') {
			void this._syncAgentsMd();
			this._syncAgySkills();
			void this._syncAgyMcp();
			this._sendAgyRateLimits();
			void this._refreshAgyUsage('panel');
			void this._agyModelCatalog.refresh().then(() => {
				if (this._activeEngine === 'agy') {
					this._sendModelConfig();
					this._sendEngineState();
				}
			});
		} else {
			this._sendRateLimits();
		}
	}

	/**
	 * Applies the `agy.shareClaudeSkills` switch to ~/.gemini/config/skills.json and
	 * tells the Skills modal what is currently exposed. The bridge is idempotent and
	 * leaves agy config untouched when the switch is off and nothing of ours is there.
	 */
	private _syncAgySkills(): void {
		const enabled = vscode.workspace.getConfiguration('claudeCodeChatUI').get<boolean>('agy.shareClaudeSkills', false);
		const result = syncClaudeSkillsToAgy(enabled);
		this._panel?.webview.postMessage({ type: 'agySkillsShareState', data: result });
		if (result.error) {
			vscode.window.showWarningMessage(`Antigravity skills config not updated: ${result.error}`);
		}
	}

	/**
	 * Applies the `agy.sharePluginMcp` switch to ~/.gemini/config/mcp_config.json.
	 * Reuses McpConfigManager.buildMcpConfig() for the server mapping (Windows npx
	 * wrapper, arg normalisation, secret placeholders) and immediately removes the
	 * Claude temp file it writes. Secrets never reach the agy file: they come back in
	 * `spawnEnv` and are given only to this turn's agy process (MCP children inherit it).
	 */
	private async _syncAgyMcp(): Promise<AgyMcpSyncResult> {
		const enabled = vscode.workspace.getConfiguration('claudeCodeChatUI').get<boolean>('agy.sharePluginMcp', false);
		let result: AgyMcpSyncResult;
		if (!enabled) {
			result = syncPluginMcpToAgy(false);
		} else {
			try {
				const built = await this._configurationManager.buildMcpConfig();
				this._configurationManager.removeMcpConfigDir(built.configPath);
				result = syncPluginMcpToAgy(true, {
					servers: built.config?.mcpServers ?? {},
					secretEnv: built.secretEnv
				});
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				debugError('ClaudeChatProvider', 'Failed to build MCP config for agy', error);
				result = { enabled, names: [], skipped: [], spawnEnv: {}, error: message };
			}
		}
		this._panel?.webview.postMessage({
			type: 'agyMcpShareState',
			data: { enabled: result.enabled, names: result.names, skipped: result.skipped, error: result.error }
		});
		if (result.error) {
			vscode.window.showWarningMessage(`Antigravity MCP config not updated: ${result.error}`);
		}
		return result;
	}

	/**
	 * Creates or refreshes the managed Antigravity runtime rules block in workspace
	 * `AGENTS.md` (or `GEMINI.md` when `GEMINI.md` exists or `CLAUDE.md` imports `@AGENTS.md`).
	 * Idempotent and controlled by `claudeCodeChatUI.agy.autoManageAgentsMd`.
	 */
	private async _syncAgentsMd(workspaceFolder?: vscode.WorkspaceFolder): Promise<void> {
		const folder = workspaceFolder ?? vscode.workspace.workspaceFolders?.[0];
		if (!folder) {
			return;
		}
		const config = vscode.workspace.getConfiguration('claudeCodeChatUI', folder.uri);
		const mcpStatus = this._configurationManager.getMcpStatus();
		const sharePluginMcp = config.get<boolean>('agy.sharePluginMcp', false);
		const shareClaudeMemory = config.get<boolean>('agy.shareClaudeMemory', true);
		const memoryLocation = shareClaudeMemory
			? resolveClaudeProjectMemoryDir(folder.uri.fsPath)
			: undefined;

		await updateAgentsMdWithPlatformInfo(folder, {
			gitBashPath: this._windowsCompatibility.findGitBashPath(),
			mcpServers: mcpStatus.servers,
			sharePluginMcp,
			sharedMemoryDir: memoryLocation?.memoryDir,
			sharedMemoryTopicCount: memoryLocation?.topicCount
		});
	}

	private async _refreshAgyUsage(reason: AgyUsageRefreshReason): Promise<void> {
		await this._agyUsageService.refresh(reason);
		this._sendAgyRateLimits();
	}

	private _sendAgyRateLimits(): void {
		this._panel?.webview.postMessage({
			type: 'rateLimitAgy',
			data: this._agyUsageService.getCached() ?? null
		});
	}

	private _sendRateLimits(): void {
		const state5h = this._context.globalState.get<RateLimitWindowState>(ClaudeChatProvider.RATE_LIMIT_5H_KEY);
		if (state5h) {
			this._panel?.webview.postMessage({ type: 'rateLimit5h', data: state5h });
		}
		const state7d = this._context.globalState.get<RateLimitWindowState>(ClaudeChatProvider.RATE_LIMIT_7D_KEY);
		if (state7d) {
			this._panel?.webview.postMessage({ type: 'rateLimit7d', data: state7d });
		}
	}

	/**
	 * Send a message to Claude Code CLI with optional Plan First and Thinking Mode features
	 * 
	 * @param message - The user's message
	 * @param planMode - If true, Claude will first create a detailed plan and wait for approval
	 * @param thinkingMode - If true, Claude will show its step-by-step thinking process
	 * 
	 * How it works:
	 * - These features are implemented through message prefixes, not CLI arguments
	 * - Plan First: Adds "PLAN FIRST FOR THIS MESSAGE ONLY:" prefix to make Claude plan before implementing
	 * - Thinking Mode: Adds "THINK/THINK HARD/ULTRATHINK THROUGH THIS STEP BY STEP:" prefix for extended reasoning
	 * - The prefixes trigger Claude's built-in behaviors without needing special CLI flags
	 * - Both modes only affect the current message, not the entire conversation
	 */
	private async _sendMessageToClaude(message: string, planMode?: boolean, thinkingMode?: boolean, languageMode?: boolean, selectedLanguage?: string, onlyCommunicate?: boolean, internalRetry?: boolean) {
		if (this._isAnyProcessRunning()) {
			// DEBUG: console.log("A request is already in progress. Please wait.");
			
			// Send feedback to user that a request is already in progress
			this._panel?.webview.postMessage({
				type: 'info',
				message: '⏳ A request is already in progress. Please wait for it to complete.'
			});
			
			// Send a more specific error message to be displayed in the chat
			this._sendAndSaveMessage({
				type: 'error',
				data: '⚠️ Claude is still processing your previous request. Please wait for it to complete before sending another message.'
			});
			
			return;
		}

		const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
		const cwd = workspaceFolder ? workspaceFolder.uri.fsPath : process.cwd();

		// Get thinking intensity setting
		const thinkingIntensity = this._configurationManager.getThinkingIntensity();

		// Check if this is the first message of a new session and we're on Windows
		const isFirstMessage = !this._currentSessionId || this._conversationManager.currentConversation.length === 0;
		let platformEnvironmentInfo = '';

		if (isFirstMessage) {
			// Inject platform environment information (Windows/Mac)
			platformEnvironmentInfo = this._windowsCompatibility.getEnvironmentInfo(this._activeEngine);

			// Update or create workspace rules file for the active engine
			if (this._activeEngine === 'claude') {
				const mcpStatus = this._configurationManager.getMcpStatus();
				await updateClaudeMdWithPlatformInfo(workspaceFolder, mcpStatus.servers);
			} else if (this._activeEngine === 'agy') {
				await this._syncAgentsMd(workspaceFolder);
				if (workspaceFolder) {
					const agyConfig = vscode.workspace.getConfiguration('claudeCodeChatUI', workspaceFolder.uri);
					if (agyConfig.get<boolean>('agy.shareClaudeMemory', true)) {
						const sharedMemory = buildSharedMemoryPromptPrefix(workspaceFolder.uri.fsPath);
						if (sharedMemory.prefix) {
							platformEnvironmentInfo += sharedMemory.prefix;
						}
					}
				}
			}
		}
		
		// Ensure conversationId is set before processing
		if (!this._conversationId && this._currentSessionId) {
			this._conversationId = this._currentSessionId;
			debugLog('ClaudeChatProvider', `Set conversationId from currentSessionId: ${this._conversationId}`);
			this._operationTracker.setCurrentSession(this._conversationId);
		}

		// Prepend mode instructions if enabled.
		// platformEnvironmentInfo is added exactly once after the mode prefixes
		// (it used to be repeated when Thinking Mode was on).
		let actualMessage = message;
		if (planMode && this._activeEngine === 'claude') {
			// Plan First mode: guide Claude to use EnterPlanMode tool to enter planning mode
			// New prompt explicitly instructs tool usage, not just a message prefix
			actualMessage = 'ENTER PLAN MODE: Use the EnterPlanMode tool to enter planning mode. Create a detailed implementation plan and wait for my explicit approval before making any changes. Do not implement anything until I confirm by selecting \'Yes\' in the ExitPlanMode dialog. This planning requirement applies ONLY to this current message.\n\n' + message;
		}
		if (thinkingMode) {
			// Thinking Mode: Claude will show its step-by-step reasoning process
			// The intensity affects how deeply Claude thinks through the problem
			let thinkingPrompt = '';
			const thinkingMessage = ' THROUGH THIS STEP BY STEP: \n\n';
			switch (thinkingIntensity) {
				case 'think':
					thinkingPrompt = 'THINK';
					break;
				case 'think-hard':
					thinkingPrompt = 'THINK HARD';
					break;
				case 'think-harder':
					thinkingPrompt = 'THINK HARDER';
					break;
				case 'ultrathink':
					thinkingPrompt = 'ULTRATHINK';
					break;
				case 'sequential-thinking':
					// Use MCP Sequential Thinking tool for structured reasoning
					thinkingPrompt = 'USE THE MCP SEQUENTIAL THINKING TOOL (mcp__sequential-thinking__sequentialthinking) TO';
					break;
				default:
					thinkingPrompt = 'THINK';
			}
			actualMessage = thinkingPrompt + thinkingMessage + actualMessage;
		}
		// Cross-engine hand-off: what the other engine did in this chat since this engine's last turn
		if (!this._isCompactMode && !internalRetry) {
			const engineHandoff = this._buildEngineHandoff();
			if (engineHandoff) {
				actualMessage = engineHandoff + '\n\n' + actualMessage;
				debugLog('ClaudeChatProvider', 'Prepended engine hand-off', {
					engine: this._activeEngine,
					fromIndex: this._handoffCursor[this._activeEngine] ?? 0,
					chars: engineHandoff.length
				});
			}
		}
		actualMessage = platformEnvironmentInfo + actualMessage;
		
		// Language Mode: Set language via prompt injection
		// Prompt-based approach is more reliable than official config since --resume sessions don't re-read settings.json
		if (languageMode && selectedLanguage) {
			// Select prompt type based on onlyCommunicate flag
			// onlyCommunicate = true: Communication only, code comments remain in English
			// onlyCommunicate = false: Both communication and code comments use target language
			const languagePrompts: { [key: string]: { communicate: string; full: string } } = {
				'zh': {
					communicate: '\n\n请用中文与我交流。在编写代码时，代码注释请使用英文。',
					full: '\n\n请用中文与我交流。在编写代码时，代码注释也请使用中文。'
				},
				'es': {
					communicate: '\n\nPor favor, comunícate conmigo en español. Al escribir código, usa inglés en los comentarios.',
					full: '\n\nPor favor, comunícate conmigo en español. Al escribir código, también usa español en los comentarios del código.'
				},
				'ar': {
					communicate: '\n\nيرجى التواصل معي بالعربية. عند كتابة الكود، يرجى استخدام الإنجليزية في التعليقات.',
					full: '\n\nيرجى التواصل معي بالعربية. عند كتابة الكود، يرجى أيضًا استخدام العربية في تعليقات الكود.'
				},
				'fr': {
					communicate: '\n\nVeuillez communiquer avec moi en français. Lors de l\'écriture du code, utilisez l\'anglais pour les commentaires.',
					full: '\n\nVeuillez communiquer avec moi en français. Lors de l\'écriture du code, veuillez également utiliser le français dans les commentaires du code.'
				},
				'de': {
					communicate: '\n\nBitte kommunizieren Sie mit mir auf Deutsch. Beim Schreiben von Code verwenden Sie bitte Englisch für die Kommentare.',
					full: '\n\nBitte kommunizieren Sie mit mir auf Deutsch. Beim Schreiben von Code verwenden Sie bitte auch Deutsch in den Code-Kommentaren.'
				},
				'ja': {
					communicate: '\n\n日本語で私と会話してください。コードを書く際は、コードコメントは英語で記述してください。',
					full: '\n\n日本語で私と会話してください。コードを書く際は、コードコメントも日本語で記述してください。'
				},
				'ko': {
					communicate: '\n\n한국어로 대화해 주세요. 코드를 작성할 때 코드 주석은 영어로 작성해 주세요.',
					full: '\n\n한국어로 대화해 주세요. 코드를 작성할 때 코드 주석도 한국어로 작성해 주세요.'
				}
			};

			const prompts = languagePrompts[selectedLanguage];
			if (prompts) {
				const languagePrompt = onlyCommunicate ? prompts.communicate : prompts.full;
				actualMessage = actualMessage + languagePrompt;
				debugLog('ClaudeChatProvider', 'Using language prompt', {
					language: selectedLanguage,
					onlyCommunicate: onlyCommunicate,
					promptType: onlyCommunicate ? 'communicate' : 'full'
				});
			}
		}

		// Tell Claude about a checkpoint restore that happened since its last turn
		if (this._pendingRestoreNote && !this._isCompactMode && !internalRetry) {
			actualMessage = this._pendingRestoreNote + '\n\n' + actualMessage;
			debugLog('ClaudeChatProvider', 'Prepended restore note to message', { note: this._pendingRestoreNote });
			this._pendingRestoreNote = undefined;
		}

		// Don't display user input in compact mode or for internal auto-retries
		if (!this._isCompactMode && !internalRetry) {
			this._sendAndSaveMessage({ type: 'userInput', data: message });
		}
		this._panel?.webview.postMessage({ type: 'setProcessing', data: true });

		// Don't create backup commit in compact mode or for internal auto-retries
		if (!this._isCompactMode && !internalRetry) {
			// Create backup commit
			debugLog('ClaudeChatProvider', `Creating backup commit for message: ${message.substring(0, 50)}`);
			const commitInfo = await this._backupManager.createBackupCommit(message);
			debugLog('ClaudeChatProvider', 'Backup commit result', commitInfo);

			if (commitInfo) {
				// Show restore option in UI and save to conversation
				debugLog('ClaudeChatProvider', 'Sending showRestoreOption message to UI');
				this._sendAndSaveMessage({
					type: 'showRestoreOption',
					data: commitInfo
				});
			} else {
				debugLog('ClaudeChatProvider', 'No backup commit created (no changes or error)');
			}
		}

		// Reset message processor state for new conversation
		if (!this._currentSessionId) {
			this._messageProcessor.reset();
			// Don't reset operation tracker session here, we'll use conversationId
		}

		// Prepare process options
		const processOptions = {
			message: actualMessage,
			cwd: cwd,
			sessionId: this._currentSessionId,
			model: this._selectedModel,
			effort: this._modelPreferences.getEffectiveEffort(this._selectedModel),
			platformEnvironmentInfo: platformEnvironmentInfo
			// Note: planMode and thinkingMode are handled through message prefixes above,
			// not passed to ProcessService
		};

		// Track the latest updateTotals data so we can send a single 💰 bubble on process close
		// (A single CLI process can emit multiple type:"result" events when background agents are used)
		let lastUpdateTotalsData: any = null;
		// Engine cannot change while a process runs, so this is the engine that owns the whole turn
		const turnEngine = this._activeEngine;

		// Prepare callbacks for process service
		const callbacks = {
			onData: (data: any) => {
				this._messageProcessor.processJsonData(data, {
					onSystemMessage: (_text: string) => {
						// Handle system messages if needed
					},
					onAssistantMessage: (text: string) => {
						if (this._isCompactMode) {
							// In compact mode, collect summary instead of displaying immediately
							this._compactSummaryBuffer += text;
						} else {
							// In normal mode, display Claude's response
							this._sendAndSaveMessage({
								type: 'output',
								data: text
							});
						}
					},
					onToolStatus: (toolName: string, details: string) => {
						this._panel?.webview.postMessage({
							type: 'toolStatus',
							data: {
								status: details,
								toolName: toolName
							}
						});
					},
					onToolResult: (_data: any) => {
						// Tool results are now handled by saveMessage to avoid duplication
						// The saveMessage callback below will handle sending to webview
					},
					onTokenUpdate: (tokens: any) => {
						this._totalTokensInput = tokens.totalTokensInput;
						this._totalTokensOutput = tokens.totalTokensOutput;
						this._sendAndSaveMessage({
							type: 'updateTokens',
							data: tokens
						});
					},
					onFinalResult: (result: any) => {
						if (result.sessionId) {
							this._currentSessionId = result.sessionId;

							// Set conversationId on first session creation
							if (!this._conversationId) {
								this._conversationId = result.sessionId;
								debugLog('ClaudeChatProvider', `Set conversationId: ${this._conversationId}`);
							}

							// Update operation tracker with conversationId
							if (this._conversationId) {
								this._operationTracker.setCurrentSession(this._conversationId);
							}

							this._sendAndSaveMessage({
								type: 'sessionInfo',
								data: {
									sessionId: result.sessionId
								}
							});
						}
						// Update totals from message processor
						const totals = this._messageProcessor.getTotals();
						this._totalCost = totals.totalCost;
						this._totalTokensInput = totals.totalTokensInput;
						this._totalTokensOutput = totals.totalTokensOutput;
						this._requestCount = totals.requestCount;

						// NOTE: Do NOT send setProcessing(false) here!
						// A single CLI process can produce multiple type:"result" events
						// (e.g. when background agents complete after the main model finishes).
						// Only onClose should set processing to false, since that's when
						// the process actually terminates and _currentProcess is cleared.
					},
					onError: (error: string) => {
						if (error.includes('login')) {
							this._handleLoginRequired();
						}
						// Error messages are now handled by saveMessage to avoid duplication
					},
					sendToWebview: (message: any) => {
						if (message.type === 'updateTotals' && message.data) {
							// Cache the latest cost data for the final 💰 bubble on process close
							lastUpdateTotalsData = message.data;

							// Send only cumulative totals (for status bar), without current request stats
							// This prevents creating a 💰 bubble for each intermediate result
							const statusOnlyMessage = {
								type: 'updateTotals',
								data: {
									totalCost: message.data.totalCost,
									totalTokensInput: message.data.totalTokensInput,
									totalTokensOutput: message.data.totalTokensOutput,
									requestCount: message.data.requestCount,
									engine: message.data.engine
									// Excludes currentCost, currentDuration, currentTokensInput, currentTokensOutput
								}
							};
							this._panel?.webview.postMessage(statusOnlyMessage);
						} else {
							this._panel?.webview.postMessage(message);
						}
					},
					saveMessage: (message: any) => {
						this._sendAndSaveMessage(message);
					},
					onOperationTracked: (operation: any) => {
						// Send operation info to UI
						this._panel?.webview.postMessage({
							type: 'operationTracked',
							data: operation
						});
						// Save operations periodically
						this._operationTracker.saveOperations();
					},
					onPlanModeChange: (isInPlanMode: boolean) => {
						// When Claude calls EnterPlanMode/ExitPlanMode, notify frontend to update state
						debugLog('ClaudeChatProvider', 'Plan Mode changed', { isInPlanMode });
						this._panel?.webview.postMessage({
							type: 'setPlanMode',
							data: isInPlanMode
						});
					},
					onRateLimit: (info: any) => {
						void this._handleRateLimitInfo(info);
					}
				});
			},
			onError: (error: string) => {
				debugError('ClaudeChatProvider', 'Claude stderr', { error });
				// Check for specific MCP-related errors
				if (error.includes('--mcp-server')) {
					debugError('ClaudeChatProvider', 'Claude is complaining about --mcp-server');
				}
			},
			onClose: (code: number | null) => {
				// Capture compact mode state before it gets reset below
				const wasCompactMode = this._isCompactMode;

				// In compact mode, send compactComplete message
				// This clears the frontend message list and displays the summary
				if (this._isCompactMode && this._compactSummaryBuffer.trim()) {
					const summaryMessage = `## ⚡ Conversation Summary\n\n${this._compactSummaryBuffer}\n\n---\n*This is a summary of the previous conversation. Starting a new conversation now.*`;

					debugLog('ClaudeChatProvider', 'Sending compactComplete message');

					// Send compactComplete message, frontend will clear message list and display summary
					this._panel?.webview.postMessage({
						type: 'compactComplete',
						summary: summaryMessage
					});

					// Also save to conversation history with the producing engine so replay colors match
					this._conversationManager.addMessage({
						timestamp: new Date().toISOString(),
						messageType: 'output',
						data: summaryMessage,
						engine: turnEngine
					});
					this._handoffCursor[turnEngine] = this._conversationManager.currentConversation.length;
					void this._conversationManager.saveCurrentConversation(
						this._currentSessionId || Date.now().toString(),
						this._totalCost,
						this._totalTokensInput,
						this._totalTokensOutput,
						this._activeEngine,
						this._currentModel(),
						this._engineHandoffState()
					);

					// Clear buffer
					this._compactSummaryBuffer = '';

					// Reset compact mode flag
					this._isCompactMode = false;
				} else if (this._isCompactMode) {
					// Compaction produced no summary (e.g. CLI error or stopped): always reset flag
					// and dismiss the compacting banner so future turns are not swallowed.
					debugLog('ClaudeChatProvider', 'Compact mode ended without summary; resetting state');
					this._compactSummaryBuffer = '';
					this._isCompactMode = false;
					this._panel?.webview.postMessage({ type: 'compactingEnd' });
				}

				// Everything saved so far is now part of this engine's native session
				this._handoffCursor[turnEngine] = this._conversationManager.currentConversation.length;

				this._panel?.webview.postMessage({ type: 'setProcessing', data: false });

				// Send the final 💰 cost bubble (only once, at process close)
				// Skip in compact mode since cost stats are not shown in that mode
				if (lastUpdateTotalsData && !wasCompactMode) {
					this._panel?.webview.postMessage({
						type: 'updateTotals',
						data: lastUpdateTotalsData
					});
				}

				// Clean up Claude CLI temp files after process ends (Claude engine only)
				const workspacePath = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
				if (this._activeEngine === 'claude' && workspacePath) {
					ClaudeProcessService.cleanupTempFiles(workspacePath);
				}

				// Auto-retry fallback for the Opus 4.8 "tool call leaked as plain
				// text" regression: the model emitted its tool call as ordinary
				// text, the API ended the turn and the tool never executed.
				// Newer CLIs (2.1.158+) detect and retry this internally; CLI
				// 2.1.85 does not, so we nudge the session ourselves (capped).
				if (this._activeEngine === 'claude' && !wasCompactMode && code === 0) {
					if (this._messageProcessor.consumeLeakedToolCall()
						&& this._currentSessionId
						&& this._toolCallLeakRetryCount < ClaudeChatProvider.MAX_TOOL_CALL_LEAK_RETRIES) {
						this._toolCallLeakRetryCount++;
						debugLog('ClaudeChatProvider', 'Leaked tool call detected at turn end — auto-retrying', {
							attempt: this._toolCallLeakRetryCount,
							max: ClaudeChatProvider.MAX_TOOL_CALL_LEAK_RETRIES
						});
						this._sendAndSaveMessage({
							type: 'error',
							data: `⚠️ Model emitted a tool call as plain text (serialization glitch) — auto-retrying (${this._toolCallLeakRetryCount}/${ClaudeChatProvider.MAX_TOOL_CALL_LEAK_RETRIES})...`
						});
						void this._sendMessageToClaude(
							ClaudeChatProvider.TOOL_CALL_LEAK_RETRY_PROMPT,
							undefined, undefined, undefined, undefined, undefined,
							true // internalRetry: no user bubble, no backup commit
						);
					} else {
						// Clean turn (or cap reached / no session): reset the cap
						this._toolCallLeakRetryCount = 0;
					}
				}

				// Refresh Antigravity subscription quota after a turn finishes
				if (this._activeEngine === 'agy' && !wasCompactMode) {
					setTimeout(() => {
						if (!this._agyProcessService.isProcessRunning()) {
							void this._refreshAgyUsage('turn-end');
						}
					}, 1000);
				}

				if (code !== 0) {
					// Error handling is done through onError callback
				}
			}
		};

		// Provide model + configured window for context-window computation
		// (model is re-calibrated from the CLI init message later)
		const contextWindowTokens = this._configurationManager.getContextWindowTokens();
		this._messageProcessor.setSessionContext(
			this._currentModel(),
			contextWindowTokens
		);

		try {
			if (this._activeEngine === 'agy') {
				this._messageProcessor.setEngine('agy');
				const permSetting = vscode.workspace.getConfiguration('claudeCodeChatUI').get<string>('agy.permissionMode', 'skip');
				const permissionMode: 'skip' | 'settings' = permSetting === 'settings' ? 'settings' : 'skip';
				// Refresh the shared MCP list every turn: secrets live only in this process env
				const mcpShare = await this._syncAgyMcp();
				await this._agyProcessService.startProcess({
					message: actualMessage,
					cwd,
					sessionId: this._currentSessionId,
					model: this._agySelectedModel,
					effort: this._agyModelPreferences.getEffectiveEffort(this._agySelectedModel),
					planMode: !!planMode,
					permissionMode,
					contextWindowTokens,
					extraEnv: mcpShare.spawnEnv
				}, callbacks);
			} else {
				this._messageProcessor.setEngine('claude');
				await this._processService.startProcess(processOptions, callbacks);
			}
		} catch (error: any) {
			this._panel?.webview.postMessage({ type: 'setProcessing', data: false });
			
			// Provide more specific error messages for common Windows issues
			let errorMessage = this._windowsCompatibility.providePlatformSpecificError(error);
			
			this._sendAndSaveMessage({ type: 'error', data: errorMessage });
		}
	}

	// This method is no longer used - replaced by MessageProcessor
	// private _processJsonStreamData(jsonData: any) { }

	private _newSession(isCompacting: boolean = false) {
		debugLog('ClaudeChatProvider', `_newSession called, isCompacting: ${isCompacting}`);

		// Clear current session and conversation ID
		this._currentSessionId = undefined;
		this._conversationId = undefined;
		this._parkedSessionIds = {};
		this._handoffCursor = {};

		// Clear conversation
		this._conversationManager.clearCurrentConversation();

		// Reset counters
		this._totalCost = 0;
		this._totalTokensInput = 0;
		this._totalTokensOutput = 0;
		this._requestCount = 0;

		// Reset message processor
		this._messageProcessor.reset();

		// Reset leaked-tool-call auto-retry counter for the new session
		this._toolCallLeakRetryCount = 0;

		// A fresh session has no history that a restore could contradict
		// (compaction continues the same work, so keep the note then)
		if (!isCompacting) {
			this._pendingRestoreNote = undefined;
		}

		// Reset operation tracker session
		this._operationTracker.setCurrentSession('');

		// Notify webview to clear all messages and reset session
		// isCompacting flag tells frontend whether compacting is in progress, avoids message race condition
		debugLog('ClaudeChatProvider', `Sending sessionCleared message with isCompacting: ${isCompacting}, isProcessing: ${isCompacting}`);
		this._panel?.webview.postMessage({
			type: 'sessionCleared',
			isCompacting: isCompacting,
			isProcessing: isCompacting  // If compacting, also set Processing state
		});
		debugLog('ClaudeChatProvider', 'sessionCleared message sent');
	}

	/**
	 * Open file and jump to specified line
	 * @param filePath File path (can be relative or absolute)
	 * @param line Start line number (1-based)
	 * @param endLine End line number (1-based)
	 */
	private async _openFileAtLine(filePath: string, line?: number, endLine?: number): Promise<void> {
		try {
			// 1. Get workspace root directory
			const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
			if (!workspaceFolder) {
				vscode.window.showErrorMessage('Cannot find workspace folder');
				return;
			}

			// 2. Build full path
			let fullPath: vscode.Uri;
			if (path.isAbsolute(filePath)) {
				fullPath = vscode.Uri.file(filePath);
			} else {
				// Relative path: relative to workspace root
				fullPath = vscode.Uri.file(path.join(workspaceFolder.uri.fsPath, filePath));
			}

			// 3. Check if file exists
			try {
				await vscode.workspace.fs.stat(fullPath);
			} catch {
				// Try to find in common directories
				const alternativePaths = [
					path.join(workspaceFolder.uri.fsPath, 'src', filePath),
					path.join(workspaceFolder.uri.fsPath, 'lib', filePath),
					path.join(workspaceFolder.uri.fsPath, 'app', filePath),
					path.join(workspaceFolder.uri.fsPath, 'components', filePath),
					path.join(workspaceFolder.uri.fsPath, 'pages', filePath)
				];

				let found = false;
				for (const altPath of alternativePaths) {
					try {
						const altUri = vscode.Uri.file(altPath);
						await vscode.workspace.fs.stat(altUri);
						fullPath = altUri;
						found = true;
						break;
					} catch {
						continue;
					}
				}

				if (!found) {
					vscode.window.showErrorMessage(`File does not exist: ${filePath}`);
					debugError('FileNav', `File does not exist: ${filePath}`);
					return;
				}
			}

			// 4. Open document
			const document = await vscode.workspace.openTextDocument(fullPath);

			// 5. Set cursor position and selection range
			const options: vscode.TextDocumentShowOptions = {
				preserveFocus: false,
				preview: false
			};

			if (line && line > 0) {
				// VS Code uses 0-based line numbers, so subtract 1
				const startPos = new vscode.Position(line - 1, 0);
				const endPos = endLine && endLine > 0
					? new vscode.Position(endLine - 1, Number.MAX_SAFE_INTEGER)
					: startPos;

				options.selection = new vscode.Range(startPos, endPos);
			}

			// 6. Show document
			await vscode.window.showTextDocument(document, options);

			// 7. Show success message
			const fileName = path.basename(filePath);
			const lineInfo = line ? `:${line}` : '';
			vscode.window.setStatusBarMessage(`Opened: ${fileName}${lineInfo}`, 3000);

			debugLog('FileNav', 'Successfully opened file', {
				filePath,
				line,
				endLine,
				fullPath: fullPath.fsPath
			});

		} catch (error: any) {
			debugError('FileNav', 'Failed to open file', {
				error: error.message,
				stack: error.stack,
				filePath,
				line,
				endLine
			});

			// Provide more helpful error message
			const errorMsg = error.code === 'FileNotFound'
				? `File not found: ${filePath}\nPlease check if the file path is correct`
				: `Unable to open file: ${error.message}`;

			vscode.window.showErrorMessage(errorMsg);
		}
	}


	private _handleLoginRequired() {
		// Clear processing state
		this._panel?.webview.postMessage({
			type: 'setProcessing',
			data: false
		});

		// Show login required message
		this._panel?.webview.postMessage({
			type: 'loginRequired'
		});

		// Open terminal and run claude login
		const terminal = vscode.window.createTerminal('Claude Login');
		terminal.sendText(this._windowsCompatibility.getLoginCommand());
		terminal.show();

		// Show info message
		vscode.window.showInformationMessage(
			'Please login to Claude in the terminal, then come back to this chat to continue.',
			'OK'
		);

		// Send message to UI about terminal
		this._panel?.webview.postMessage({
			type: 'terminalOpened',
			data: `Please login to Claude in the terminal, then come back to this chat to continue.`,
		});
	}

	private async _handleRestoreCommit(commitSha: string, isUndo: boolean = false): Promise<void> {
		debugLog('ClaudeChatProvider', 'Restore requested', { commitSha, isUndo });

		// Restoring while Claude is editing files would interleave writes
		if (this._processService.isProcessRunning()) {
			debugLog('ClaudeChatProvider', 'Restore rejected: Claude process is running');
			this._panel?.webview.postMessage({
				type: 'restoreError',
				data: 'Claude is still working. Stop the current request before restoring files.'
			});
			return;
		}

		// Preview first so the confirmation shows exactly what will change
		let preview: RestorePreview;
		try {
			preview = await this._backupManager.previewRestore(commitSha);
		} catch (error: any) {
			debugError('ClaudeChatProvider', 'Restore preview failed', error);
			this._panel?.webview.postMessage({
				type: 'restoreError',
				data: `Cannot restore: ${error.message}`
			});
			return;
		}

		const checkpointLabel = preview.commit.message.replace(/^(Before|Initial backup):\s*/, '');
		debugLog('ClaudeChatProvider', 'Restore preview', {
			checkpoint: preview.commit.message,
			overwriteCount: preview.overwrite.length,
			removeCount: preview.remove.length,
			skippedIgnoredCount: preview.skipped.length,
			// Capped so a large restore does not flood the log
			overwrite: preview.overwrite.slice(0, 50),
			remove: preview.remove.slice(0, 50),
			skippedIgnored: preview.skipped.slice(0, 50)
		});
		if (preview.overwrite.length === 0 && preview.remove.length === 0) {
			vscode.window.showInformationMessage('Workspace files already match this checkpoint. Nothing to restore.');
			return;
		}

		const question = isUndo
			? `Undo the file restore? ${preview.overwrite.length} file(s) will be written back, ` +
				`${preview.remove.length} file(s) will be deleted.`
			: `Restore files to before "${checkpointLabel}"? ${preview.overwrite.length} file(s) will be overwritten, ` +
				`${preview.remove.length} file(s) created later will be deleted. You can undo this.`;
		const listFiles = (label: string, files: string[]) => files.length === 0 ? '' :
			`${label}:\n` + files.slice(0, 10).map(f => `  ${f}`).join('\n') +
			(files.length > 10 ? `\n  ... and ${files.length - 10} more` : '') + '\n';
		const detail = (listFiles('Overwrite', preview.overwrite) + listFiles('Delete', preview.remove)).trim();
		const action = isUndo ? 'Undo Restore' : 'Restore';
		const choice = await vscode.window.showWarningMessage(question, { modal: true, detail }, action);
		if (choice !== action) {
			debugLog('ClaudeChatProvider', 'Restore cancelled by user');
			return;
		}

		this._panel?.webview.postMessage({
			type: 'restoreProgress',
			data: isUndo ? 'Undoing file restore...' : 'Restoring files from backup...'
		});

		const result = await this._backupManager.restoreToCommit(commitSha);
		debugLog('ClaudeChatProvider', 'Restore result', {
			success: result.success,
			message: result.message,
			undoSha: result.undoSha
		});

		if (result.success) {
			this._pendingRestoreNote = isUndo
				? '[Note: the previous workspace file restore was undone. Files are back to how they were right before that restore.]'
				: `[Note: workspace files were restored to the state before message "${checkpointLabel}". Changes made after that point no longer exist.]`;
			this._sendAndSaveMessage({
				type: 'restoreSuccess',
				data: {
					message: result.message,
					commitSha: commitSha,
					undoSha: result.undoSha,
					isUndo,
					// For the result card (rendered with textContent on the webview side)
					checkpointLabel,
					overwritten: result.overwritten,
					removed: result.removed,
					restoredAt: new Date().toISOString()
				}
			});
		} else {
			this._panel?.webview.postMessage({
				type: 'restoreError',
				data: result.message
			});
		}
	}


	private _sendAndSaveMessage(message: { type: string, data: any }): void {
		// Send to UI
		this._panel?.webview.postMessage(message);

		// Save to conversation
		this._conversationManager.addMessage({
			timestamp: new Date().toISOString(),
			messageType: message.type,
			data: message.data,
			engine: this._activeEngine
		});

		// Persist conversation
		void this._saveCurrentConversation();
	}

	private _engineHandoffState(): EngineHandoffState {
		const sessionIds: Partial<Record<ChatEngine, string>> = { ...this._parkedSessionIds };
		if (this._currentSessionId) {
			sessionIds[this._activeEngine] = this._currentSessionId;
		} else {
			delete sessionIds[this._activeEngine];
		}
		return { sessionIds, handoffCursor: { ...this._handoffCursor } };
	}

	private async _saveCurrentConversation(): Promise<void> {
		await this._conversationManager.saveCurrentConversation(
			this._currentSessionId,
			this._totalCost,
			this._totalTokensInput,
			this._totalTokensOutput,
			this._activeEngine,
			this._currentModel(),
			this._engineHandoffState()
		);
		// Refresh tree view
		this._treeProvider?.refresh();
	}

	/**
	 * Transcript of what happened in this chat since the active engine's session last saw it
	 * (typically the exchange with the other engine). Undefined when there is nothing new.
	 * User and assistant text verbatim, tool calls as one-liners; capped at HANDOFF_MAX_CHARS
	 * keeping the most recent part. The workspace files are shared state, so no file contents.
	 */
	private _buildEngineHandoff(): string | undefined {
		const engine = this._activeEngine;
		const messages = this._conversationManager.currentConversation;
		const from = Math.min(this._handoffCursor[engine] ?? 0, messages.length);
		if (from >= messages.length) {
			return undefined;
		}

		const clip = (text: string, max: number): string => {
			const oneLine = text.replace(/\s+/g, ' ').trim();
			return oneLine.length > max ? oneLine.slice(0, max) + '…' : oneLine;
		};
		const describeToolInput = (input: any): string => {
			if (!input || typeof input !== 'object') {
				return '';
			}
			const key = ['command', 'file_path', 'path', 'pattern', 'query', 'url', 'description', 'prompt']
				.find(k => typeof input[k] === 'string' && input[k].trim());
			return key ? clip(String(input[key]), 160) : clip(JSON.stringify(input), 160);
		};

		const lines: string[] = [];
		let hasDialogue = false;
		for (const m of messages.slice(from)) {
			switch (m.messageType) {
				case 'userInput':
					if (typeof m.data === 'string' && m.data.trim()) {
						lines.push(`User: ${m.data.trim()}`);
						hasDialogue = true;
					}
					break;
				case 'output':
					if (typeof m.data === 'string' && m.data.trim()) {
						lines.push(`Assistant: ${m.data.trim()}`);
						hasDialogue = true;
					}
					break;
				case 'toolUse': {
					const d = m.data || {};
					lines.push(`[Tool ${d.toolName || 'unknown'}: ${describeToolInput(d.rawInput)}]`);
					break;
				}
				case 'toolResult': {
					const d = m.data || {};
					if (d.hidden) {
						break;
					}
					const content = typeof d.content === 'string' ? d.content : JSON.stringify(d.content ?? '');
					lines.push(`  → ${d.isError ? 'ERROR: ' : ''}${clip(content, 300)}`);
					break;
				}
				default:
					// thinking, system, error, updateTokens, sessionInfo, showRestoreOption, ... are not part of the hand-off
					break;
			}
		}
		if (!hasDialogue) {
			return undefined;
		}

		let body = lines.join('\n');
		let omittedNote = '';
		if (body.length > ClaudeChatProvider.HANDOFF_MAX_CHARS) {
			body = body.slice(-ClaudeChatProvider.HANDOFF_MAX_CHARS);
			body = body.slice(body.indexOf('\n') + 1);
			omittedNote = '(earlier part of the exchange omitted for length)\n';
		}
		const otherLabel = engine === 'agy' ? 'Claude Code' : 'Antigravity';
		return `[Context hand-off: this chat is shared between Claude Code and Antigravity in one window. ` +
			`The exchange below happened with ${otherLabel} since your last turn (or before your first one). ` +
			`The workspace files already reflect it — do not redo that work, continue from here.]\n` +
			`${omittedNote}${body}\n[End of hand-off]`;
	}

	public setTreeProvider(treeProvider: ClaudeChatViewProvider): void {
		this._treeProvider = treeProvider;
	}

	public async loadConversation(filename: string): Promise<void> {
		// Show the webview first
		await this.show();

		// A pending restore note belongs to the conversation being switched away from
		this._pendingRestoreNote = undefined;

		// Load the conversation history
		await this._loadConversationHistory(filename);
	}

	private _sendConversationList(): void {
		this._panel?.webview.postMessage({
			type: 'conversationList',
			data: this._conversationManager.conversationIndex
		});
	}

	private async _sendStatistics(statsType: string): Promise<void> {
		try {
			// For now, we'll create a data loader service to read JSONL files
			const statistics = await this._loadStatistics(statsType);
			
			this._panel?.webview.postMessage({
				type: 'statisticsData',
				data: statistics
			});
		} catch (error: any) {
			this._panel?.webview.postMessage({
				type: 'statisticsData',
				data: {
					error: error.message || 'Failed to load statistics'
				}
			});
		}
	}

	private async _loadStatistics(type: string): Promise<any> {
		// Use incremental update mechanism to improve performance

		const os = require('os');
		const path = require('path');

		// Determine Claude config directory
		const homeDir = os.homedir();
		const claudeDir = path.join(homeDir, '.claude', 'projects');

		// First check if there's a cached aggregated result — a full scan caches
		// all four aggregate types at once, so tab switches hit this path (zero scan)
		const cacheKey = `${claudeDir}_${type}`;
		const cachedResult = this._statisticsCache.getAggregatedCache(cacheKey, type);
		if (cachedResult) {
			debugLog('Statistics', `Using cached aggregated results: ${type} (zero scan)`);
			return cachedResult;
		}

		try {
			// Periodically clean expired cache
			this._statisticsCache.cleanExpiredCache();

			// Use glob pattern to find all JSONL files
			const globPattern = path.join(claudeDir, '**/*.jsonl').replace(/\\/g, '/');

			// Use different import method in VS Code extension environment
			let files: string[] = [];
			try {
				// Try using glob's default export
				const globModule = require('glob');
				if (typeof globModule.glob === 'function') {
					// glob v10+ uses glob.glob
					files = await globModule.glob(globPattern, {
						windowsPathsNoEscape: true  // Windows path compatibility
					});
				} else if (typeof globModule === 'function') {
					// glob v7-9 uses callback style
					files = await new Promise((resolve, reject) => {
						globModule(globPattern, {
							windowsPathsNoEscape: true
						}, (err: any, matches: string[]) => {
							if (err) reject(err);
							else resolve(matches);
						});
					});
				} else {
					throw new Error('Unable to find available glob function');
				}
			} catch (globError) {
				debugError('Statistics', 'Glob loading failed, using fallback', globError);
				// Fallback: use VS Code API
				const vscodeFiles = await vscode.workspace.findFiles(
					new vscode.RelativePattern(claudeDir, '**/*.jsonl'),
					null,
					10000 // Maximum 10000 files
				);
				files = vscodeFiles.map(uri => uri.fsPath);
			}

			if (files.length === 0) {
				return {
					rows: [],
					totals: {
						inputTokens: 0,
						outputTokens: 0,
						totalTokens: 0,
						cost: 0
					}
				};
			}

			// Disk cache must be loaded before the first dispatch decision
			await this._statsDiskCacheReady;

			// ---- Phase 1 (parallel): produce "file → raw entries[]", no dedup ----
			// Three-layer dispatch per file: memory cache → disk cache → worker parse
			const fsp = require('fs').promises;
			const fileResults: { file: string; entries: RawStatsEntry[] }[] = [];
			const filesToParse: string[] = [];
			let diskHits = 0;
			await Promise.all(files.map(async (file) => {
				let stat;
				try {
					stat = await fsp.stat(file);
				} catch {
					return; // Unreadable file — skip entirely
				}

				// Memory layer (mtime match + TTL)
				const memEntries = this._statisticsCache.getValidCachedEntries(file, stat.mtimeMs);
				if (memEntries) {
					fileResults.push({ file, entries: memEntries });
					return;
				}

				// Disk layer (mtimeMs + size both match)
				const diskEntries = this._statisticsCache.getDiskEntries(file, stat.mtimeMs, stat.size);
				if (diskEntries) {
					this._statisticsCache.updateCache(file, diskEntries, stat.mtimeMs);
					fileResults.push({ file, entries: diskEntries });
					diskHits++;
					return;
				}

				filesToParse.push(file);
			}));

			const parseStart = Date.now();
			const parseResults = await this._statsWorkerPool.parseFiles(filesToParse);
			debugLog('Statistics', `Worker pool parsed ${filesToParse.length} files in ${Date.now() - parseStart}ms (${fileResults.length} cached, ${diskHits} from disk)`);

			for (const result of parseResults) {
				// Cache raw entries (even empty ones — avoids re-parsing empty files)
				this._statisticsCache.updateCache(result.file, result.entries, result.mtimeMs);
				this._statisticsCache.updateDiskEntry(result.file, result.mtimeMs, result.size, result.entries);
				fileResults.push({ file: result.file, entries: result.entries });
			}

			// One-shot async disk persistence (atomic tmp+rename); prunes deleted files.
			// Not awaited — must not delay returning results to the UI.
			void this._statisticsCache.flushDiskCache(new Set(files)).catch((e) => {
				debugWarn('Statistics', 'Disk cache flush failed', e);
			});

			// ---- Phase 2 (single-threaded): deterministic dedup + one-pass aggregation ----
			// Sort by file path so dedup order never depends on worker completion order
			fileResults.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
			const dedupedEntries = this._dedupeEntries(fileResults);
			debugLog('Statistics', `Deduplicated to ${dedupedEntries.length} entries, aggregating all types in one pass`);

			const aggregates = this._aggregateAllStatistics(dedupedEntries);

			// Cache all four aggregate types at once — tab switches become zero-scan
			for (const t of ['daily', 'monthly', 'blocks', 'session']) {
				this._statisticsCache.updateAggregatedCache(`${claudeDir}_${t}`, t, aggregates[t]);
			}

			const cacheStats = this._statisticsCache.getCacheStats();
			debugLog('Statistics', `Cache stats - files: ${cacheStats.fileCacheSize}, aggregates: ${cacheStats.aggregatedCacheSize}`);

			return aggregates[type] ?? aggregates['daily'];

		} catch (error) {
			debugError('Statistics', 'Error loading statistics', error);
			throw error;
		}
	}

	/**
	 * Phase-2 deduplication (deterministic, single-threaded).
	 * Aligned with ccusage semantics:
	 *  - dedup key = (message.id, requestId);
	 *  - entries missing BOTH ids bypass dedup and are kept as-is;
	 *  - on key collision (e.g. sidechain duplicates) keep the entry with the
	 *    larger total token count (PRD updatePRDv18 §1.2 row 5).
	 * Input must be pre-sorted by file path so results never depend on worker
	 * completion order (kills the B5 race for good).
	 */
	private _dedupeEntries(fileResults: { file: string; entries: RawStatsEntry[] }[]): StatisticsEntry[] {
		const byKey = new Map<string, { entry: StatisticsEntry; tokens: number }>();
		const keyless: StatisticsEntry[] = [];

		for (const fr of fileResults) {
			for (const raw of fr.entries) {
				const u = raw.usage;
				const tokens = (u.input_tokens || 0) + (u.output_tokens || 0) +
					(u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0);
				const entry: StatisticsEntry = {
					timestamp: raw.timestamp,
					usage: raw.usage,
					costUSD: raw.costUSD,
					model: raw.model,
					cacheCreationTokens: u.cache_creation_input_tokens || 0,
					cacheReadTokens: u.cache_read_input_tokens || 0,
					file: fr.file
				};

				if (!raw.messageId && !raw.requestId) {
					keyless.push(entry);
					continue;
				}

				const key = `${raw.messageId}_${raw.requestId}`;
				const existing = byKey.get(key);
				// Map.set on an existing key keeps its original insertion
				// position, so replacement does not perturb ordering
				if (!existing || tokens > existing.tokens) {
					byKey.set(key, { entry, tokens });
				}
			}
		}

		const result: StatisticsEntry[] = [];
		for (const v of byKey.values()) {
			result.push(v.entry);
		}
		result.push(...keyless);
		return result;
	}

	/**
	 * Produce all four aggregate structures from one deduplicated entry set.
	 * One file scan feeds every statistics tab — switching tabs re-uses the
	 * cached results instead of rescanning (~90ms per aggregation, negligible
	 * next to file parsing).
	 */
	private _aggregateAllStatistics(entries: StatisticsEntry[]): Record<string, any> {
		return {
			daily: this._aggregateStatistics(entries, 'daily'),
			monthly: this._aggregateStatistics(entries, 'monthly'),
			blocks: this._aggregateStatistics(entries, 'blocks'),
			session: this._aggregateStatistics(entries, 'session')
		};
	}

	/**
	 * Format model name for UI display
	 * Fixes incorrect display names for Sonnet 4.5, Haiku 4.5, Opus 4.5
	 */
	private _formatModelName(modelId: string): string {
		return MODEL_DISPLAY_NAMES[modelId] || modelId;
	}

	// Memoized pricing lookups (null = known-unknown, priced at $0)
	private _pricingCache = new Map<string, { input: number; output: number } | null>();

	/**
	 * Pricing lookup with prefix fallback (PRD updatePRDv18 F3, B8):
	 * exact match → normalized (strip date suffix / [1m]) → prefix match in
	 * either direction (table key prefixes the queried id, or the normalized
	 * id prefixes a dated table key) → null ($0 + one debugLog per model id).
	 * Never invents prices for non-Claude proxy models (<synthetic>, grok,
	 * gemini, ...) — prefix matching only ever hits `claude-*` table keys.
	 */
	private _resolveModelPricing(modelId: string): { input: number; output: number } | null {
		const cached = this._pricingCache.get(modelId);
		if (cached !== undefined) {
			return cached;
		}

		let pricing = ClaudeChatProvider.MODEL_PRICING.get(modelId) ?? null;

		if (!pricing) {
			const normalized = normalizeModelId(modelId);
			pricing = ClaudeChatProvider.MODEL_PRICING.get(normalized) ?? null;

			if (!pricing) {
				for (const [key, value] of ClaudeChatProvider.MODEL_PRICING) {
					if (modelId.startsWith(key) || key.startsWith(normalized)) {
						pricing = value;
						break;
					}
				}
			}

			if (!pricing) {
				debugLog('Statistics', `Unknown model id for pricing (cost=0): ${modelId}`);
			}
		}

		this._pricingCache.set(modelId, pricing);
		return pricing;
	}

	private _aggregateStatistics(entries: any[], type: string): any {
		// Use static MODEL_PRICING Map instead of local object
		// Early exit: if no data, return immediately
		if (entries.length === 0) {
			return {
				rows: [],
				totals: {
					inputTokens: 0,
					outputTokens: 0,
					cacheCreationTokens: 0,
					cacheReadTokens: 0,
					totalTokens: 0,
					cost: 0
				}
			};
		}

		// Define aggregated data type
		interface AggregatedStats {
			inputTokens: number;
			outputTokens: number;
			cacheCreationTokens: number;
			cacheReadTokens: number;
			totalTokens: number;
			cost: number;
			models: Set<string>;
			lastTimestamp: Date;
			// Extra info for 5-hour blocks
			blockEntries?: Map<string, number>;
			hourlyActivity?: number[];
		}

		// Use Map to store aggregated data for better lookup efficiency
		const aggregated = new Map<string, AggregatedStats>();

		// Key set for debugging
		const debugKeys = new Set<string>();
		
		entries.forEach(entry => {
			const date = new Date(entry.timestamp);
			let key;
			
			switch (type) {
				case 'daily':
					key = date.toISOString().split('T')[0]; // YYYY-MM-DD
					break;
				case 'monthly':
					key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`; // YYYY-MM
					break;
				case 'blocks':
					// Calculate 5-hour block
					const blockStartHour = Math.floor(date.getHours() / 5) * 5;
					const blockEndHour = blockStartHour + 5;
					key = `${date.toISOString().split('T')[0]} ${String(blockStartHour).padStart(2, '0')}:00-${String(blockEndHour).padStart(2, '0')}:00`;
					break;
				case 'session':
					// Extract project name from file path using a generic approach
					let projectName = 'unknown';
					
					// First try standard Claude path: ~/.claude/projects/[project-name]/[timestamp].jsonl
					const standardMatch = entry.file.match(/projects[\\\/]([^\\\/]+)[\\\/]/);
					if (standardMatch) {
						projectName = standardMatch[1];
					} else {
						// For non-standard paths, Claude Code appears to convert the full path to a filename
						// Format: path-segments-separated-by-hyphens-TIMESTAMP.jsonl
						// Example: C-Users-LiuKe-Desktop-AI-coding-Async-code-2024-12-29T09-41-22.394Z.jsonl
						
						// Remove timestamp and extension
						const cleanedPath = entry.file.replace(/-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.\d{3}Z\.jsonl$/, '');
						
						// Split by hyphens to get path segments
						const segments = cleanedPath.split('-');
						
						// Common system/generic folder names to skip
						const skipPatterns = [
							/^[A-Z]$/, // Drive letters
							/^Users?$/i,
							/^Desktop$/i,
							/^Documents?$/i,
							/^Downloads?$/i,
							/^Home$/i,
							/^[Ww]orkspace[s]?$/,
							/^[Pp]rojects?$/,
							/^[Rr]epos?$/,
							/^[Rr]epositories$/,
							/^[Dd]ev(?:elopment)?$/,
							/^[Cc]ode$/,
							/^[Ss]rc$/,
							/^[Ss]ource$/,
							/^www$/i,
							/^htdocs$/i,
							/^public$/i,
							/^private$/i,
							/^\d+$/, // Pure numbers
							/^temp$/i,
							/^tmp$/i,
							/^var$/i,
							/^opt$/i,
							/^work$/i
						];
						
						// Function to check if a segment should be skipped
						const shouldSkip = (segment: string) => {
							return skipPatterns.some(pattern => pattern.test(segment));
						};
						
						// Try to find the best project name candidate
						// Strategy: Look for meaningful folder names from the end of the path
						let candidates: { name: string; score: number }[] = [];
						
						// Check single segments first
						for (let i = segments.length - 1; i >= 0; i--) {
							const segment = segments[i];
							if (!shouldSkip(segment) && segment.length > 1) {
								let score = 0;
								
								// Higher score for being closer to the end
								score += (segments.length - i) * 2;
								
								// Higher score for reasonable length
								if (segment.length >= 3 && segment.length <= 30) {score += 2;}
								
								// Lower score for all uppercase (might be acronym, but often system folders)
								if (segment === segment.toUpperCase() && segment.length > 3) {score -= 1;}
								
								candidates.push({ name: segment, score });
							}
						}
						
						// Also check combinations for hyphenated project names
						// Look for 2-4 consecutive segments that might form a project name
						for (let start = Math.max(0, segments.length - 5); start < segments.length; start++) {
							for (let length = 2; length <= 4 && start + length <= segments.length; length++) {
								const combined = segments.slice(start, start + length);
								
								// Skip if any segment in the combination should be skipped
								if (combined.some((seg: string) => shouldSkip(seg))) {continue;}
								
								const combinedName = combined.join('-');
								
								// Skip if it's too long
								if (combinedName.length > 40) {continue;}
								
								let score = 0;
								
								// Higher score for being closer to the end
								score += (segments.length - start) * 2;
								
								// Higher score for hyphenated names (common in projects)
								score += length * 3;
								
								// Higher score for common project name patterns
								if (combinedName.match(/-app$|-web$|-api$|-cli$|-ui$|-client$|-server$|-frontend$|-backend$|-service$/i)) {
									score += 5;
								}
								
								candidates.push({ name: combinedName, score });
							}
						}
						
						// Sort by score and pick the best candidate
						candidates.sort((a, b) => b.score - a.score);
						
						if (candidates.length > 0) {
							projectName = candidates[0].name;
						}
					}
					
					// Use only project name as key to group all sessions of same project together
					key = projectName;
					break;
				default:
					key = date.toISOString().split('T')[0];
			}
			
			// Record debug key
			debugKeys.add(key);

			if (!aggregated.has(key)) {
				aggregated.set(key, {
					inputTokens: 0,
					outputTokens: 0,
					cacheCreationTokens: 0,
					cacheReadTokens: 0,
					totalTokens: 0,
					cost: 0,
					models: new Set(),
					lastTimestamp: date, // Track last activity timestamp
					// Extra statistics for 5-hour blocks
					...(type === 'blocks' ? {
						blockEntries: new Map<string, number>(),
						hourlyActivity: new Array(5).fill(0) // Hourly activity count
					} : {})
				});
			}

			const stats = aggregated.get(key);
			// TypeScript type guard: ensure stats is not undefined
			if (!stats) {
				debugError('Statistics', `Statistics data not found, key: ${key}`);
				return;
			}

			stats.inputTokens += entry.usage.input_tokens || 0;
			stats.outputTokens += entry.usage.output_tokens || 0;
			// Fix: get cache-related tokens from usage
			stats.cacheCreationTokens += entry.usage.cache_creation_input_tokens || 0;
			stats.cacheReadTokens += entry.usage.cache_read_input_tokens || 0;
			// Total tokens should include all token types
			stats.totalTokens += (entry.usage.input_tokens || 0) +
			                    (entry.usage.output_tokens || 0) +
			                    (entry.usage.cache_creation_input_tokens || 0) +
			                    (entry.usage.cache_read_input_tokens || 0);

			// Use Map to calculate cost if 0 or missing
			let cost = entry.costUSD || 0;
			if (cost === 0 && entry.model) {
				const pricing = this._resolveModelPricing(entry.model);
				if (pricing) {
					// Calculate normal input token cost (excluding cache read)
					const normalInputCost = ((entry.usage.input_tokens || 0) * pricing.input) / 1000000;

					// Cache reads: model-specific fraction of the input price
					const cacheReadCost = ((entry.usage.cache_read_input_tokens || 0) * pricing.input *
						ClaudeChatProvider._getCacheReadMultiplier(entry.model)) / 1000000;

					// Calculate output token cost
					const outputCost = ((entry.usage.output_tokens || 0) * pricing.output) / 1000000;

					// Cache writes: 1-hour TTL at 2x input, the rest (5-minute TTL) at 1.25x input.
					// (Previously output * 0.25, which only equals 1.25x input when output = 5x input.)
					const cacheWriteTotal = entry.usage.cache_creation_input_tokens || 0;
					const cacheWrite1h = Math.min(entry.usage.cache_creation_1h_input_tokens || 0, cacheWriteTotal);
					const cacheCreationCost = (
						(cacheWriteTotal - cacheWrite1h) * pricing.input * ClaudeChatProvider.CACHE_WRITE_5M_MULTIPLIER +
						cacheWrite1h * pricing.input * ClaudeChatProvider.CACHE_WRITE_1H_MULTIPLIER
					) / 1000000;

					const promptTokens = (entry.usage.input_tokens || 0) +
						(entry.usage.cache_read_input_tokens || 0) + cacheWriteTotal;
					cost = (normalInputCost + cacheReadCost + outputCost + cacheCreationCost) *
						ClaudeChatProvider._getLongPromptMultiplier(entry.model, promptTokens);
				}
			}
			stats.cost += cost;

			if (entry.model) {
				stats.models.add(entry.model);
			}

			// Update last timestamp if this entry is newer
			if (date > stats.lastTimestamp) {
				stats.lastTimestamp = date;
			}

			// For 5-hour blocks, record hourly activity
			if (type === 'blocks' && stats.hourlyActivity) {
				const hour = date.getHours();
				const blockStartHour = Math.floor(hour / 5) * 5;
				const hourIndex = hour - blockStartHour; // Index 0-4
				stats.hourlyActivity[hourIndex]++;

				// Record entry count per file
				if (stats.blockEntries) {
					const fileKey = entry.file;
					stats.blockEntries.set(fileKey, (stats.blockEntries.get(fileKey) || 0) + 1);
				}
			}
		});

		// Output debug info
		debugLog('Statistics', `${type} statistics found unique keys: ${debugKeys.size}`);
		debugLog('Statistics', `${type} key list: ${Array.from(debugKeys).sort().join(', ')}`);

		// Convert to array and sort
		const rows = Array.from(aggregated.entries())
			.map(([key, stats]) => {
				const result: any = {
					...stats,
					// Format model names to correctly display Sonnet 4.5, Haiku 4.5, Opus 4.5, etc.
					models: Array.from(stats.models).map(modelId => this._formatModelName(modelId))
				};

				if (type === 'blocks') {
					result.block = key;
					// Determine if block is active (activity within last 5 hours)
					const now = new Date();
					const blockDate = new Date(key.split(' ')[0]);
					const blockStartHour = parseInt(key.split(' ')[1].split('-')[0]);
					blockDate.setHours(blockStartHour);

					const hoursSinceBlock = (now.getTime() - blockDate.getTime()) / (1000 * 60 * 60);
					result.status = hoursSinceBlock < 5 ? 'active' : 'inactive';

					// Add hourly activity statistics
					if (stats.hourlyActivity) {
						result.hourlyActivity = stats.hourlyActivity;
						result.peakHour = stats.hourlyActivity.indexOf(Math.max(...stats.hourlyActivity));
					}

					// Add file distribution info
					if (stats.blockEntries) {
						result.fileCount = stats.blockEntries.size;
						result.topFiles = Array.from(stats.blockEntries.entries())
							.sort((a, b) => b[1] - a[1])
							.slice(0, 3)
							.map(([file, count]) => ({
								file: file.split('/').pop() || file,
								count
							}));
					}
				} else {
					result[type === 'daily' ? 'date' : type === 'monthly' ? 'month' : 'session'] = key;

					// Add lastActivity for session view
					if (type === 'session' && stats.lastTimestamp) {
						const lastActivity = new Date(stats.lastTimestamp);
						// Format as YYYY-MM-DD HH:mm
						const year = lastActivity.getFullYear();
						const month = String(lastActivity.getMonth() + 1).padStart(2, '0');
						const day = String(lastActivity.getDate()).padStart(2, '0');
						const hours = String(lastActivity.getHours()).padStart(2, '0');
						const minutes = String(lastActivity.getMinutes()).padStart(2, '0');
						result.lastActivity = `${year}-${month}-${day} ${hours}:${minutes}`;
					}
				}

				return result;
			})
			.sort((a, b) => {
				// For session view, sort by lastActivity date (newest first)
				if (type === 'session' && a.lastActivity && b.lastActivity) {
					return b.lastActivity.localeCompare(a.lastActivity);
				}
				// For other views, use the regular key comparison
				const keyA = a.date || a.month || a.session || a.block;
				const keyB = b.date || b.month || b.session || b.block;
				return keyB.localeCompare(keyA); // Descending order
			});

		// Optimization: early exit for totals calculation
		let totals = {
			inputTokens: 0,
			outputTokens: 0,
			cacheCreationTokens: 0,
			cacheReadTokens: 0,
			totalTokens: 0,
			cost: 0
		};

		// If no data, return immediately
		if (rows.length === 0) {
			return { rows, totals };
		}

		// Use for loop instead of reduce for better control and optimization
		for (const row of rows) {
			totals.inputTokens += row.inputTokens;
			totals.outputTokens += row.outputTokens;
			totals.cacheCreationTokens += row.cacheCreationTokens;
			totals.cacheReadTokens += row.cacheReadTokens;
			totals.totalTokens += row.totalTokens;
			totals.cost += row.cost;
		}
		
		return { rows, totals };
	}

	private async _sendWorkspaceFiles(searchTerm?: string, requestId?: number): Promise<void> {
		const fileList = await this._fileOperationsManager.getWorkspaceFiles(searchTerm);
		this._panel?.webview.postMessage({
			type: 'workspaceFiles',
			data: fileList,
			requestId: requestId
		});
	}

	private async _handlePasteImage(imageData: string, mimeType: string): Promise<void> {
		try {
			// Generate filename based on timestamp
			const timestamp = new Date().toISOString().replace(/[:.]/g, '-').replace(/T/, '_').split('Z')[0];
			const extension = mimeType.split('/')[1] || 'png';
			const filename = `pasted-image-${timestamp}.${extension}`;
			
			// Get workspace folder
			const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
			if (!workspaceFolder) {
				vscode.window.showErrorMessage('No workspace folder open');
				return;
			}
			
			// Create CCimages directory if it doesn't exist
			const imagesDir = vscode.Uri.joinPath(workspaceFolder.uri, 'CCimages');
			try {
				await vscode.workspace.fs.stat(imagesDir);
			} catch {
				// Directory doesn't exist, create it
				await vscode.workspace.fs.createDirectory(imagesDir);
			}
			
			// Save image file
			const imagePath = vscode.Uri.joinPath(imagesDir, filename);
			const imageBuffer = Buffer.from(imageData, 'base64');
			await vscode.workspace.fs.writeFile(imagePath, imageBuffer);
			
			// Send back the file path to insert into the input
			const relativePath = vscode.workspace.asRelativePath(imagePath);
			
			// Get webview-accessible URI
			const webviewUri = this._panel?.webview.asWebviewUri(imagePath);
			
			this._panel?.webview.postMessage({
				type: 'imagePath',
				path: relativePath,
				webviewUri: webviewUri?.toString()
			});
			
			// Show info message
			vscode.window.showInformationMessage(`Image saved: ${relativePath}`);
		} catch (error: any) {
			debugError('ClaudeChatProvider', 'Error handling pasted image', error);
			vscode.window.showErrorMessage(`Failed to save pasted image: ${error.message}`);
		}
	}


	private async _stopClaudeProcess(): Promise<void> {
		const stoppingAgy = this._agyProcessService.isProcessRunning();
		const stoppingClaude = this._processService.isProcessRunning();

		if (stoppingClaude || stoppingAgy) {
			try {
				if (stoppingClaude) {
					await this._processService.stopProcess();
				}
				if (stoppingAgy) {
					await this._agyProcessService.stopProcess();
				}

				// Update UI state
				this._panel?.webview.postMessage({
					type: 'setProcessing',
					data: false
				});

				this._panel?.webview.postMessage({
					type: 'clearLoading'
				});

				// Send stop confirmation message directly to UI and save
				this._sendAndSaveMessage({
					type: 'error',
					data: stoppingAgy && !stoppingClaude
						? '⏹️ Antigravity was stopped.'
						: '⏹️ Claude code was stopped.'
				});
			} catch (error) {
				debugError('ClaudeChatProvider', 'Error stopping active CLI process', error);
			}
		}
	}


	private async _loadConversationHistory(filename: string): Promise<void> {
		const conversationData = await this._conversationManager.loadConversationHistory(filename);
		if (!conversationData) {return;}

		// Restore sessionId / conversationId so follow-up messages resume this exact session
		this._currentSessionId = conversationData.sessionId || undefined;
		this._conversationId = conversationData.sessionId || undefined;
		if (this._conversationId) {
			this._operationTracker.setCurrentSession(this._conversationId);
		}

		// Restore the conversation's engine and model so UI badges and next-turn routing match
		const restoredEngine: ChatEngine = conversationData.engine === 'agy' ? 'agy' : 'claude';
		if (restoredEngine !== this._activeEngine) {
			this._activeEngine = restoredEngine;
			await this._context.workspaceState.update('chatui.activeEngine', restoredEngine);
		}

		// Restore the other engine's parked session and the hand-off cursors (v5.0.1+ files).
		// Older files were single-engine: that engine's session has seen the whole chat.
		this._parkedSessionIds = {};
		this._handoffCursor = {};
		const engineState = conversationData.engineState;
		if (engineState && typeof engineState === 'object') {
			for (const [eng, sid] of Object.entries(engineState.sessionIds || {})) {
				if ((eng === 'claude' || eng === 'agy') && eng !== restoredEngine && typeof sid === 'string' && sid) {
					this._parkedSessionIds[eng] = sid;
				}
			}
			for (const [eng, idx] of Object.entries(engineState.handoffCursor || {})) {
				if ((eng === 'claude' || eng === 'agy') && typeof idx === 'number' && idx >= 0) {
					this._handoffCursor[eng] = Math.min(idx, conversationData.messages.length);
				}
			}
		} else {
			this._handoffCursor[restoredEngine] = conversationData.messages.length;
		}
		if (conversationData.model) {
			if (restoredEngine === 'agy') {
				if (this._agyModelCatalog.findModel(conversationData.model)) {
					this._agySelectedModel = conversationData.model;
					await this._context.workspaceState.update('agy.selectedModel', conversationData.model);
				}
			} else if (VALID_MODELS.includes(conversationData.model as ValidModel)) {
				this._selectedModel = conversationData.model;
				await this._context.workspaceState.update('claude.selectedModel', conversationData.model);
			}
		}

		// Update current state from loaded conversation
		this._totalCost = conversationData.totalCost || 0;
		this._totalTokensInput = conversationData.totalTokens?.input || 0;
		this._totalTokensOutput = conversationData.totalTokens?.output || 0;

		// Reset message processor and update its state
		this._messageProcessor.reset();
		this._messageProcessor.setEngine(restoredEngine);

		// Clear UI messages first, then send all messages to recreate the conversation
		setTimeout(() => {
			// Push engine & model state before replaying bubbles so speaker headers match
			this._sendEngineState();
			this._sendModelConfig();
			this._panel?.webview.postMessage({
				type: 'modelSelected',
				model: this._currentModel()
			});
			if (restoredEngine === 'agy') {
				this._sendAgyRateLimits();
			} else {
				this._sendRateLimits();
			}

			// Clear existing messages
			this._panel?.webview.postMessage({
				type: 'sessionCleared'
			});

			// Small delay to ensure messages are cleared before loading new ones
			setTimeout(() => {
				for (const message of this._conversationManager.currentConversation) {
					this._panel?.webview.postMessage({
						type: message.messageType,
						data: message.data,
						// Lets replayed bubbles keep their own engine colour in a mixed chat
						...(message.engine ? { engine: message.engine } : {})
					});
				}

				if (this._currentSessionId) {
					this._panel?.webview.postMessage({
						type: 'sessionInfo',
						data: {
							sessionId: this._currentSessionId
						}
					});
				}

				// Send updated totals
				this._panel?.webview.postMessage({
					type: 'updateTotals',
					data: {
						totalCost: this._totalCost,
						totalTokensInput: this._totalTokensInput,
						totalTokensOutput: this._totalTokensOutput,
						requestCount: this._requestCount,
						engine: restoredEngine
					}
				});

				// Reset the context indicator to "unknown" — restored history must
				// not show stale context values; the first new message's real usage
				// will refresh it (PRD updatePRDv18 F1.3)
				this._panel?.webview.postMessage({ type: 'contextReset' });
			}, 50);
		}, 100); // Small delay to ensure webview is ready
	}

	private async _getHtmlForWebview(): Promise<string> {
		// Load UI based on configuration (which is now hardcoded to v2)
		return await loadUIHtml();
	}

	private _attachAgySettings(settings: { [key: string]: any }): void {
		const folderUri = vscode.workspace.workspaceFolders?.[0]?.uri;
		const config = vscode.workspace.getConfiguration('claudeCodeChatUI', folderUri);
		settings['agy.executablePath'] = config.get<string>('agy.executablePath', '');
		settings['agy.permissionMode'] = config.get<string>('agy.permissionMode', 'skip');
		settings['agy.suppressAutoUpdateFlash'] = config.get<boolean>('agy.suppressAutoUpdateFlash', true);
		settings['agy.shareClaudeSkills'] = config.get<boolean>('agy.shareClaudeSkills', false);
		settings['agy.sharePluginMcp'] = config.get<boolean>('agy.sharePluginMcp', false);
		settings['agy.shareClaudeMemory'] = config.get<boolean>('agy.shareClaudeMemory', true);
		settings['agy.autoManageAgentsMd'] = config.get<boolean>('agy.autoManageAgentsMd', true);
	}

	private _sendCurrentSettings(): void {
		// Fetch API key from SecretStorage asynchronously, then send all settings to UI
		secretService.getAnthropicApiKey().then(apiKey => {
			const settings = this._configurationManager.getCurrentSettings();
			this._attachAgySettings(settings);
			if (apiKey) {
				settings['api.key'] = apiKey;
			}
			// DEBUG: console.log('Sending current settings including MCP:', settings);
			this._panel?.webview.postMessage({
				type: 'settingsData',
				data: settings
			});
		}).catch(error => {
			debugError('ClaudeChatProvider', 'Failed to read API key for settings display', error);
			// Fall back to sending settings without the key
			const settings = this._configurationManager.getCurrentSettings();
			this._attachAgySettings(settings);
			this._panel?.webview.postMessage({
				type: 'settingsData',
				data: settings
			});
		});
	}

	private async _updateSettings(settings: { [key: string]: any }): Promise<void> {
		// DEBUG: console.log('Updating settings:', settings);

		try {
			// Defense against MCP scope corruption (updatePRDv2 F3):
			// The generic settings path must NEVER write mcp.servers — it carries
			// no scope info and would flatten global config into the workspace layer.
			// MCP servers are managed exclusively via the scope-isolated path A
			// ('updateMcpServers' -> _updateMcpServersForScope). Strip it defensively
			// in case a stale/cached webview still sends it.
			if (settings['mcp.servers'] !== undefined) {
				debugWarn('ClaudeChatProvider', 'Ignoring mcp.servers in generic updateSettings — MCP servers must go through the scope-isolated path');
				delete settings['mcp.servers'];
			}

			// Intercept api.key — route to SecretStorage instead of settings.json
			if (settings['api.key'] !== undefined) {
				const keyValue = settings['api.key'] as string;
				if (keyValue) {
					await secretService.setAnthropicApiKey(keyValue);
				} else {
					// Empty value is intentionally ignored here — clearing the key is an
					// explicit action via the Clear button ('clearApiKey' message), not an
					// implicit side effect of a blank input (guards against accidental
					// deletion when the panel loads before the stored key is populated).
					debugLog('ClaudeChatProvider', 'Empty api.key in updateSettings ignored — use Clear button to delete');
				}
				// Remove from settings object so it is not written to settings.json
				const settingsWithoutKey = { ...settings };
				delete settingsWithoutKey['api.key'];
				await this._configurationManager.updateSettings(settingsWithoutKey);
			} else {
				await this._configurationManager.updateSettings(settings);
			}

			// Show success notification
			vscode.window.showInformationMessage('Settings updated successfully');

			// Send updated MCP status
			if (settings['mcp.enabled']) {
				this._sendMcpStatus();
			}
		} catch (error) {
			debugError('ClaudeChatProvider', 'Failed to update settings', error);
			vscode.window.showErrorMessage('Failed to update settings');
		}
	}

	/**
	 * Explicitly delete the Anthropic API key from SecretStorage.
	 * Triggered by the Clear button in the settings panel ('clearApiKey' message).
	 * Re-sends current settings so the panel reflects the cleared state.
	 */
	private async _clearApiKey(): Promise<void> {
		try {
			await secretService.deleteAnthropicApiKey();
			debugLog('ClaudeChatProvider', 'Anthropic API key cleared from SecretStorage');
			vscode.window.showInformationMessage('API key cleared');
			// Refresh the panel so the input/preview reflect the cleared state
			this._sendCurrentSettings();
		} catch (error) {
			debugError('ClaudeChatProvider', 'Failed to clear API key', error);
			vscode.window.showErrorMessage('Failed to clear API key');
		}
	}

	/**
	 * Update MCP server configuration for specified scope (global or workspace)
	 * @param scope 'global' | 'workspace'
	 * @param servers Server configuration array
	 */
	private async _updateMcpServersForScope(scope: 'global' | 'workspace', servers: any[]): Promise<void> {
		try {
			const config = vscode.workspace.getConfiguration('claudeCodeChatUI');

			// Strict workspace validation - do not silently save workspace config to global
			if (scope === 'workspace') {
				if (!vscode.workspace.workspaceFolders || vscode.workspace.workspaceFolders.length === 0) {
					debugWarn('ClaudeChatProvider', 'Cannot save workspace config: no folder is open');
					vscode.window.showWarningMessage('Cannot save workspace config: no folder is open. Please open a folder first.');
					return;
				}
				// Save to workspace
				await config.update('mcp.servers', servers, vscode.ConfigurationTarget.Workspace);
			} else {
				// Save to global
				await config.update('mcp.servers', servers, vscode.ConfigurationTarget.Global);
			}

			// Send MCP status update
			this._sendMcpStatus();

			const scopeName = scope === 'workspace' ? 'Workspace' : 'Global';
			vscode.window.setStatusBarMessage(`MCP servers updated (${scopeName})`, 3000);
		} catch (error) {
			debugError('ClaudeChatProvider', `Failed to update ${scope} MCP config`, error);
			vscode.window.showErrorMessage(`Failed to save config: ${error instanceof Error ? error.message : String(error)}`);
		}
	}

	// ==================== Gemini Integration Methods ====================

	/**
	 * Update Gemini Integration enabled status
	 */
	private async _updateGeminiIntegration(enabled: boolean): Promise<void> {
		try {
			await secretService.setGeminiIntegrationEnabled(enabled);
			debugLog('Gemini', `Integration status updated: ${enabled}`);

			if (enabled) {
				vscode.window.showInformationMessage('Gemini Integration enabled. API key will be automatically injected.');
			}
		} catch (error) {
			debugError('Gemini', 'Failed to update Integration status', error);
			vscode.window.showErrorMessage('Failed to update Gemini Integration settings');
		}
	}

	/**
	 * Update Gemini API Key (secure storage)
	 */
	private async _updateGeminiApiKey(apiKey: string): Promise<void> {
		try {
			// Validate API Key format
			if (!SecretService.isValidGeminiApiKeyFormat(apiKey)) {
				vscode.window.showWarningMessage('Gemini API key format may be incorrect. Keys typically start with "AIza".');
			}

			await secretService.setGeminiApiKey(apiKey);
			debugLog('Gemini', 'API Key stored securely');
			vscode.window.showInformationMessage('Gemini API key saved securely');

			// Send updated config to webview
			this._sendGeminiIntegrationConfig();
		} catch (error) {
			debugError('Gemini', 'Failed to save API Key', error);
			vscode.window.showErrorMessage('Failed to save Gemini API key');
		}
	}

	/**
	 * Send Gemini Integration config to webview
	 */
	private async _sendGeminiIntegrationConfig(): Promise<void> {
		try {
			const config = await secretService.getGeminiIntegrationConfig();

			this._panel?.webview.postMessage({
				type: 'geminiIntegrationConfig',
				data: {
					enabled: config.enabled,
					authMode: config.authMode,
					hasApiKey: !!config.apiKey,
					maskedKey: config.apiKey ? SecretService.maskApiKey(config.apiKey) : '',
					hasVertexCredentials: config.hasVertexCredentials,
					vertexProject: config.vertexProject
				}
			});

			debugLog('Gemini', 'Config sent to webview');
		} catch (error) {
			debugError('Gemini', 'Failed to get config', error);
		}
	}

	/**
	 * Persist the user's Gemini auth mode selection.
	 */
	private async _updateGeminiAuthMode(mode: string): Promise<void> {
		try {
			if (mode === 'api-key' || mode === 'vertex-json' || mode === 'adc') {
				await secretService.setGeminiAuthMode(mode);
			} else {
				debugError('Gemini', `Invalid auth mode received from webview: ${mode}`);
			}
		} catch (error) {
			debugError('Gemini', 'Failed to update auth mode', error);
		}
	}

	/**
	 * Persist the Vertex AI GCP project ID (used by adc / vertex-json modes).
	 */
	private async _updateVertexProject(project: string): Promise<void> {
		try {
			await secretService.setVertexProject((project || '').trim());
		} catch (error) {
			debugError('Vertex', 'Failed to update project', error);
		}
	}

	/**
	 * Delete Gemini API Key
	 */
	private async _deleteGeminiApiKey(): Promise<void> {
		try {
			await secretService.deleteGeminiApiKey();
			vscode.window.showInformationMessage('Gemini API key deleted');
			this._sendGeminiIntegrationConfig();
		} catch (error) {
			debugError('Gemini', 'Failed to delete API Key', error);
		}
	}

	/**
	 * Import Vertex AI service account JSON via file picker
	 */
	private async _importVertexCredentials(): Promise<void> {
		try {
			const fileUris = await vscode.window.showOpenDialog({
				canSelectMany: false,
				filters: { 'JSON': ['json'] },
				title: 'Select Vertex AI Service Account JSON Key File'
			});

			if (!fileUris || fileUris.length === 0) {
				return;
			}

			const content = await fs.promises.readFile(fileUris[0].fsPath, 'utf-8');
			const validation = SecretService.validateServiceAccountJson(content);

			if (!validation.valid) {
				this._panel?.webview.postMessage({
					type: 'vertexCredentialsImported',
					data: { success: false, error: validation.error }
				});
				vscode.window.showErrorMessage(`Invalid service account JSON: ${validation.error}`);
				return;
			}

			await secretService.setVertexCredentials(content);
			if (validation.projectId) {
				await secretService.setVertexProject(validation.projectId);
			}

			this._panel?.webview.postMessage({
				type: 'vertexCredentialsImported',
				data: { success: true, project: validation.projectId }
			});
			vscode.window.showInformationMessage(`Vertex AI credentials imported (project: ${validation.projectId})`);
			this._sendGeminiIntegrationConfig();
		} catch (error) {
			debugError('Vertex', 'Failed to import credentials', error);
			vscode.window.showErrorMessage('Failed to import Vertex AI credentials');
		}
	}

	/**
	 * Delete Vertex AI credentials
	 */
	private async _deleteVertexCredentials(): Promise<void> {
		try {
			await secretService.deleteVertexCredentials();
			await secretService.setVertexProject('');
			vscode.window.showInformationMessage('Vertex AI credentials deleted');
			this._sendGeminiIntegrationConfig();
		} catch (error) {
			debugError('Vertex', 'Failed to delete credentials', error);
		}
	}

	// ==================== Grok Integration Methods ====================

	/**
	 * Update Grok Integration enabled status
	 */
	private async _updateGrokIntegration(enabled: boolean): Promise<void> {
		try {
			await secretService.setGrokIntegrationEnabled(enabled);
			debugLog('Grok', `Integration status updated: ${enabled}`);
			if (enabled) {
				vscode.window.showInformationMessage('Grok Integration enabled. API key will be automatically injected.');
			}
		} catch (error) {
			debugError('Grok', 'Failed to update Integration status', error);
			vscode.window.showErrorMessage('Failed to update Grok Integration settings');
		}
	}

	/**
	 * Update Grok API Key (secure storage)
	 */
	private async _updateGrokApiKey(apiKey: string): Promise<void> {
		try {
			if (!SecretService.isValidGrokApiKeyFormat(apiKey)) {
				vscode.window.showWarningMessage('Grok API key format may be incorrect. Keys typically start with "xai-".');
			}
			await secretService.setGrokApiKey(apiKey);
			debugLog('Grok', 'API Key stored securely');
			vscode.window.showInformationMessage('Grok API key saved securely');
			this._sendGrokIntegrationConfig();
		} catch (error) {
			debugError('Grok', 'Failed to save API Key', error);
			vscode.window.showErrorMessage('Failed to save Grok API key');
		}
	}

	/**
	 * Delete Grok API Key
	 */
	private async _deleteGrokApiKey(): Promise<void> {
		try {
			await secretService.deleteGrokApiKey();
			vscode.window.showInformationMessage('Grok API key deleted');
			this._sendGrokIntegrationConfig();
		} catch (error) {
			debugError('Grok', 'Failed to delete API Key', error);
		}
	}

	/**
	 * Send Grok Integration config to webview
	 */
	private async _sendGrokIntegrationConfig(): Promise<void> {
		try {
			const config = await secretService.getGrokIntegrationConfig();
			this._panel?.webview.postMessage({
				type: 'grokIntegrationConfig',
				data: {
					enabled: config.enabled,
					hasApiKey: !!config.apiKey,
					maskedKey: config.apiKey ? SecretService.maskApiKey(config.apiKey) : ''
				}
			});
			debugLog('Grok', 'Config sent to webview');
		} catch (error) {
			debugError('Grok', 'Failed to get config', error);
		}
	}

	// ==================== Codex Integration Methods ====================

	/**
	 * Turn the Codex prompt on/off. Nothing is installed or configured here:
	 * when on, Claude is only told how to call the local `codex exec`.
	 */
	private async _updateCodexIntegration(enabled: boolean): Promise<void> {
		try {
			await this._processService.setCodexIntegrationEnabled(enabled);
		} catch (error) {
			debugError('Codex', 'Failed to update Integration status', error);
			vscode.window.showErrorMessage('Failed to update Codex Integration settings');
		}
		this._sendCodexIntegrationConfig();
	}

	/**
	 * Send Codex toggle state and CLI detection result to webview
	 */
	private async _sendCodexIntegrationConfig(): Promise<void> {
		try {
			const status = await this._processService.getCodexIntegrationStatus();
			this._panel?.webview.postMessage({ type: 'codexIntegrationConfig', data: status });
		} catch (error) {
			debugError('Codex', 'Failed to get config', error);
		}
	}

	// ==================== Other Methods ====================

	private async _testMcpConnection(): Promise<void> {
		// Send testing status
		this._panel?.webview.postMessage({
			type: 'mcpStatus',
			data: { status: 'testing', message: 'Testing MCP connection...' }
		});

		const result = await this._configurationManager.testMcpConnection(
			() => this._windowsCompatibility.getExecutionEnvironment()
		);

		this._panel?.webview.postMessage({
			type: 'mcpStatus',
			data: result
		});
	}
	
	private _sendMcpStatus(): void {
		const mcpStatus = this._configurationManager.getMcpStatus();
		
		this._panel?.webview.postMessage({
			type: 'mcpStatus',
			data: mcpStatus
		});
	}
	
	private async _getMcpTools(serverId: string, serverName: string): Promise<void> {
		try {
			// Get MCP server configuration
			const settings = this._configurationManager.getCurrentSettings();

			// Search in both global and workspace server lists
			// VS Code's mcp.servers may only contain config from one level, not merged results
			const globalServers = settings['mcp.globalServers'] || [];
			const workspaceServers = settings['mcp.workspaceServers'] || [];
			const mergedServers = settings['mcp.servers'] || [];

			// Search for server in all lists
			let server = mergedServers.find((s: any) => s.name === serverName);
			if (!server) {
				server = globalServers.find((s: any) => s.name === serverName);
			}
			if (!server) {
				server = workspaceServers.find((s: any) => s.name === serverName);
			}

			debugLog('MCP', `Looking for server "${serverName}" - found: ${!!server}`, {
				mergedCount: mergedServers.length,
				globalCount: globalServers.length,
				workspaceCount: workspaceServers.length
			});

			if (!server) {
				this._panel?.webview.postMessage({
					type: 'mcpToolsData',
					data: {
						serverId: serverId,  // Return original serverId for precise UI element targeting
						serverName: serverName,
						error: `Server "${serverName}" not found`
					}
				});
				return;
			}

			// Try to dynamically query MCP server tools
			debugLog('MCP', `Attempting to dynamically query tools for ${serverName}`);
			const dynamicTools = await this._queryMcpServerTools(server);

			if (dynamicTools && dynamicTools.length > 0) {
				// Successfully retrieved tool list
				debugLog('MCP', `Successfully got ${dynamicTools.length} tools from ${serverName} via dynamic query`);
				this._panel?.webview.postMessage({
					type: 'mcpToolsData',
					data: {
						serverId: serverId,  // Return original serverId
						serverName: serverName,
						tools: dynamicTools
					}
				});
			} else {
				// Dynamic query failed, show error message
				debugLog('MCP', `Dynamic query failed or returned no tools for ${serverName}`);

				// Generate different error messages based on server type
				let errorDetails = '';
				if (server.type === 'http' || server.type === 'sse') {
					errorDetails = `URL: ${server.url}`;
				} else {
					errorDetails = `Command: ${server.command} ${server.args?.join(' ') || ''}`;
				}

				this._panel?.webview.postMessage({
					type: 'mcpToolsData',
					data: {
						serverId: serverId,  // Return original serverId
						serverName: serverName,
						error: `Failed to retrieve tools from ${serverName}. The MCP server might not be running, not installed, or doesn't support tool discovery.\n${errorDetails}`
					}
				});
			}

		} catch (error: any) {
			this._panel?.webview.postMessage({
				type: 'mcpToolsData',
				data: {
					serverId: serverId,  // Return original serverId
					serverName: serverName,
					error: `Failed to get tool list: ${error.message}`
				}
			});
		}
	}

	/**
	 * Get installed plugin list (from cache)
	 * This method quickly returns plugin data from memory cache
	 */
	private _getInstalledPlugins(): void {
		try {
			const pluginManager = PluginManager.getInstance();
			const plugins = pluginManager.getCachedPlugins();

			// Send plugin list to webview
			this._panel?.webview.postMessage({
				type: 'pluginsList',
				data: {
					plugins: plugins,
					refreshed: false
				}
			});

			debugLog('PluginManager', `Sent ${plugins.length} plugin(s) to webview (from cache)`);
		} catch (error: any) {
			debugError('PluginManager', 'Failed to get plugins', error);
			this._panel?.webview.postMessage({
				type: 'pluginsList',
				data: {
					plugins: [],
					refreshed: false,
					error: 'Failed to load plugins'
				}
			});
		}
	}

	/**
	 * Refresh plugin list (reload from file)
	 * This method forces a reload of the plugin config file and updates the cache
	 */
	private async _refreshPlugins(): Promise<void> {
		try {
			const pluginManager = PluginManager.getInstance();
			// Force reload (forceReload = true)
			const plugins = await pluginManager.loadInstalledPlugins(true);

			debugLog('PluginManager', `Plugins refreshed: ${plugins.length} plugin(s) loaded`);

			// Send refreshed plugin list to webview and mark as refresh operation
			this._panel?.webview.postMessage({
				type: 'pluginsList',
				data: {
					plugins: plugins,
					refreshed: true  // Mark as refresh operation, frontend can show notification
				}
			});
		} catch (error: any) {
			debugError('PluginManager', 'Failed to refresh plugins', error);
			this._panel?.webview.postMessage({
				type: 'pluginsList',
				data: {
					plugins: [],
					refreshed: false,
					error: 'Failed to refresh plugins'
				}
			});
		}
	}

	/**
	 * Get installed skills list
	 * This method returns skills from cache or loads them if not cached
	 */
	private async _getInstalledSkills(): Promise<void> {
		// Opening the Skills modal in Antigravity mode also refreshes the share state shown there
		if (this._activeEngine === 'agy') {
			this._syncAgySkills();
		}
		try {
			const skillManager = SkillManager.getInstance();
			// Get workspace path for loading project-level skills
			const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
			skillManager.setWorkspacePath(workspaceFolder?.uri.fsPath);
			// Load skills (uses cache if available)
			const skills = await skillManager.loadInstalledSkills();

			// Send skill list to webview
			this._panel?.webview.postMessage({
				type: 'installedSkillsUpdated',
				skills: skills
			});

			debugLog('SkillManager', `Sent ${skills.length} skill(s) to webview`);
		} catch (error: any) {
			debugError('SkillManager', 'Failed to load skills', error);
			this._panel?.webview.postMessage({
				type: 'installedSkillsUpdated',
				skills: [],
				error: 'Failed to load skills'
			});
		}
	}

	/**
	 * Refresh skills list (reload from all sources)
	 * This method forces a reload of skills from filesystem
	 */
	private async _refreshSkills(): Promise<void> {
		try {
			const skillManager = SkillManager.getInstance();
			// Get workspace path for loading project-level skills
			const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
			skillManager.setWorkspacePath(workspaceFolder?.uri.fsPath);
			// Clear cache and force reload
			skillManager.clearCache();
			const skills = await skillManager.loadInstalledSkills(true);

			debugLog('SkillManager', `Skills refreshed: ${skills.length} skill(s) loaded`);

			// Send refreshed skill list to webview
			this._panel?.webview.postMessage({
				type: 'installedSkillsUpdated',
				skills: skills
			});
		} catch (error: any) {
			debugError('SkillManager', 'Failed to refresh skills', error);
			this._panel?.webview.postMessage({
				type: 'installedSkillsUpdated',
				skills: [],
				error: 'Failed to refresh skills'
			});
		}
	}

	/**
	 * Toggle skill enabled/disabled state
	 * @param skillName Name of the skill to toggle
	 * @param scope Scope of the skill (workspace, user, plugin)
	 */
	private async _toggleSkillState(skillName: string, scope: string): Promise<void> {
		try {
			const skillManager = SkillManager.getInstance();
			const skills = skillManager.getCachedSkills();

			// Find the skill by name and scope
			const skill = skills.find(s => s.name === skillName && s.scope === scope);

			if (!skill) {
				debugWarn('SkillManager', `Skill not found: ${skillName} (${scope})`);
				return;
			}

			// Toggle skill state
			const newEnabledState = await skillManager.toggleSkillState(skill);

			debugLog('SkillManager', `Toggled skill ${skillName}: enabled=${newEnabledState}`);

			// Notify webview of state change
			this._panel?.webview.postMessage({
				type: 'skillStateChanged',
				skillName: skillName,
				scope: scope,
				enabled: newEnabledState
			});
		} catch (error: any) {
			debugError('SkillManager', `Failed to toggle skill state: ${skillName}`, error);
		}
	}

	// ── Hooks management methods ──────────────────────────────────────────

	private async _getConfiguredHooks(): Promise<void> {
		try {
			const hooksManager = HooksConfigManager.getInstance();
			const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
			hooksManager.setWorkspacePath(workspaceFolder?.uri.fsPath);
			const hooks = await hooksManager.loadConfiguredHooks();
			this._panel?.webview.postMessage({ type: 'configuredHooksUpdated', hooks });
			debugLog('HooksManager', `Sent ${hooks.length} hook(s) to webview`);
		} catch (error: any) {
			debugError('HooksManager', 'Failed to load hooks', error);
			this._panel?.webview.postMessage({ type: 'configuredHooksUpdated', hooks: [], error: 'Failed to load hooks' });
		}
	}

	private async _refreshHooks(): Promise<void> {
		try {
			const hooksManager = HooksConfigManager.getInstance();
			const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
			hooksManager.setWorkspacePath(workspaceFolder?.uri.fsPath);
			hooksManager.clearCache();
			const hooks = await hooksManager.loadConfiguredHooks(true);
			this._panel?.webview.postMessage({ type: 'configuredHooksUpdated', hooks });
			debugLog('HooksManager', `Hooks refreshed: ${hooks.length} hook(s) loaded`);
		} catch (error: any) {
			debugError('HooksManager', 'Failed to refresh hooks', error);
			this._panel?.webview.postMessage({ type: 'configuredHooksUpdated', hooks: [], error: 'Failed to refresh hooks' });
		}
	}

	private async _addHook(hook: any): Promise<void> {
		try {
			const hooksManager = HooksConfigManager.getInstance();
			const newHook = await hooksManager.addHook(hook);
			this._panel?.webview.postMessage({ type: 'hookAdded', hook: newHook });
			debugLog('HooksManager', `Hook added: ${newHook.event}/${newHook.matcher || '(all)'}`);
		} catch (error: any) {
			debugError('HooksManager', 'Failed to add hook', error);
			this._panel?.webview.postMessage({ type: 'hookError', message: error.message });
		}
	}

	private async _removeHook(hookId: string): Promise<void> {
		try {
			const hooksManager = HooksConfigManager.getInstance();
			await hooksManager.removeHook(hookId);
			this._panel?.webview.postMessage({ type: 'hookRemoved', hookId });
			debugLog('HooksManager', `Hook removed: ${hookId}`);
		} catch (error: any) {
			debugError('HooksManager', 'Failed to remove hook', error);
			this._panel?.webview.postMessage({ type: 'hookError', message: error.message });
		}
	}

	private async _toggleHookState(hookId: string): Promise<void> {
		try {
			const hooksManager = HooksConfigManager.getInstance();
			const enabled = await hooksManager.toggleHookState(hookId);
			this._panel?.webview.postMessage({ type: 'hookStateChanged', hookId, enabled });
			debugLog('HooksManager', `Hook toggled: ${hookId} enabled=${enabled}`);
		} catch (error: any) {
			debugError('HooksManager', 'Failed to toggle hook state', error);
			this._panel?.webview.postMessage({ type: 'hookError', message: error.message });
		}
	}

	private async _updateHook(hookId: string, changes: any): Promise<void> {
		try {
			const hooksManager = HooksConfigManager.getInstance();
			await hooksManager.updateHook(hookId, changes);
			this._panel?.webview.postMessage({ type: 'hookUpdated', hookId });
			debugLog('HooksManager', `Hook updated: ${hookId}`);
		} catch (error: any) {
			debugError('HooksManager', 'Failed to update hook', error);
			this._panel?.webview.postMessage({ type: 'hookError', message: error.message });
		}
	}

	private _getHookTemplates(): void {
		try {
			const hooksManager = HooksConfigManager.getInstance();
			const templates = hooksManager.getTemplates();
			this._panel?.webview.postMessage({ type: 'hookTemplatesUpdated', templates });
		} catch (error: any) {
			debugError('HooksManager', 'Failed to get hook templates', error);
			this._panel?.webview.postMessage({ type: 'hookError', message: error.message });
		}
	}

	private async _applyHookTemplate(templateName: string, scope?: string): Promise<void> {
		try {
			const hooksManager = HooksConfigManager.getInstance();
			const templates = hooksManager.getTemplates();
			const template = templates.find(t => t.name === templateName);
			if (!template) {
				throw new Error(`Template not found: ${templateName}`);
			}
			const hookScope = (scope === 'global' ? 'global' : 'project') as any;
			const hookData: any = {
				event: template.event,
				matcher: template.matcher,
				type: template.type || 'command',
				description: template.description,
				scope: hookScope,
				enabled: true
			};
			// Set type-specific primary field from template
			switch (template.type) {
				case 'http':
					hookData.url = template.url;
					break;
				case 'prompt':
				case 'agent':
					hookData.prompt = template.prompt;
					break;
				case 'command':
				default:
					hookData.command = template.command;
					break;
			}
			const newHook = await hooksManager.addHook(hookData);
			this._panel?.webview.postMessage({ type: 'hookAdded', hook: newHook });
			debugLog('HooksManager', `Template applied: ${templateName}`);
		} catch (error: any) {
			debugError('HooksManager', 'Failed to apply hook template', error);
			this._panel?.webview.postMessage({ type: 'hookError', message: error.message });
		}
	}

	/**
	 * Dynamically query MCP server for available tools
	 * @param server MCP server configuration
	 * @returns Array of tools or null if failed
	 */
	private async _queryMcpServerTools(server: any): Promise<any[] | null> {
		try {
			debugLog('MCP', `Querying tools for server: ${server.name}`);

			// ===== HTTP/SSE mode =====
			if (server.type === 'http' || server.type === 'sse') {
				return await this._queryHttpMcpServerTools(server);
			}

			// ===== stdio mode (original logic) =====
			// Expand environment variables in command and args using expandVariables function
			const command = expandVariables(server.command);
			
			// Expand variables in args
			let args: string[] = [];
			if (server.args) {
				if (typeof server.args === 'string') {
					// If args is a string, split it and expand variables
					args = server.args.trim().split(/\s+/).map((arg: string) => 
						expandVariables(arg)
					);
				} else if (Array.isArray(server.args)) {
					// Expand variables in each argument
					args = server.args.map((arg: any) => 
						typeof arg === 'string' ? expandVariables(arg) : arg
					);
				}
			}
			
			// Expand variables in environment
			let expandedEnv: any = {};
			if (server.env) {
				if (typeof server.env === 'object') {
					for (const [key, value] of Object.entries(server.env)) {
						let expandedValue = typeof value === 'string' ? 
							expandVariables(value) : value;
						
						// Normalize Windows paths
						if (typeof expandedValue === 'string' && process.platform === 'win32') {
							expandedValue = require('path').normalize(expandedValue);
						}
						
						expandedEnv[key] = expandedValue;
					}
				}
			}

			// Get execution environment for Windows compatibility
			const execEnvironment = await this._windowsCompatibility.getExecutionEnvironment();
			const spawnOptions = {
				...execEnvironment.spawnOptions,
				env: {
					...execEnvironment.spawnOptions.env,
					...expandedEnv
				}
			};
			
			debugLog('MCP', `Spawning process - command: ${command}`, { args });
			const startTime = Date.now();
			const mcpProcess = cp.spawn(command, args, spawnOptions);

			if (!mcpProcess.stdout || !mcpProcess.stderr || !mcpProcess.stdin) {
				debugError('MCP', `Failed to get stdio streams for ${server.name}`);
				return null;
			}
			
			const mcpStdout = mcpProcess.stdout;
			const mcpStderr = mcpProcess.stderr;
			const mcpStdin = mcpProcess.stdin;

			return new Promise((resolve) => {
				let responseData = '';
				let errorData = '';

				// Set different timeout durations based on command type
				// npx commands need longer time as they may need to download packages
				// Python/uvx commands also need longer time
				let timeoutDuration = 15000; // Default 15 seconds
				if (command === 'uvx' || command.includes('python')) {
					timeoutDuration = 30000; // Python server 30 seconds
				} else if (command === 'npx' || command.includes('npx')) {
					timeoutDuration = 45000; // npx commands need longer time (may need to download packages)
				}

				const timeout = setTimeout(() => {
					if (!mcpProcess.killed) {
						mcpProcess.kill();
					}
					debugLog('MCP', `Timeout waiting for response from ${server.name} (waited ${timeoutDuration/1000}s)`);
					resolve(null);
				}, timeoutDuration);

				const cleanup = () => {
					clearTimeout(timeout);
					if (!mcpProcess.killed) {
						mcpProcess.kill();
					}
				};

				mcpStdout.on('data', (data: Buffer) => {
					responseData += data.toString();
					const lines = responseData.split('\n');
					responseData = lines.pop() || ''; // Keep incomplete line

					for (const line of lines) {
						if (line.trim()) {
							try {
								const response = JSON.parse(line);

								if (response.id === 1 && response.result) { // Initialize response
									const elapsedTime = Date.now() - startTime;
									debugLog('MCP', `Initialized with ${server.name} (took ${elapsedTime}ms)`);
									debugLog('MCP', 'Server capabilities', response.result.capabilities);

									// Send initialized notification
									const initializedNotification = {
										jsonrpc: '2.0',
										method: 'notifications/initialized'
									};
									mcpStdin.write(JSON.stringify(initializedNotification) + '\n');

									if (response.result.capabilities?.tools) {
										// Delay to ensure initialization is complete
										setTimeout(() => {
											const toolListRequest = {
												jsonrpc: '2.0',
												id: 2,
												method: 'tools/list'
												// Don't send params field
											};
											debugLog('MCP', 'Sending tools/list request');
											mcpStdin.write(JSON.stringify(toolListRequest) + '\n');
										}, 500);
									} else {
										debugLog('MCP', `${server.name} does not support tools`);
										cleanup();
										resolve([]);
									}
								} else if (response.id === 2 && response.result) { // tools/list response
									const elapsedTime = Date.now() - startTime;
									const tools = response.result.tools || [];
									const toolList = tools.map((tool: any) => ({
										name: tool.name || 'Unknown Tool',
										description: tool.description || 'No description available.'
									}));
									debugLog('MCP', `Retrieved ${toolList.length} tools from ${server.name} (total time: ${elapsedTime}ms)`);
									// Output first few tool names for debugging
									if (toolList.length > 0) {
										debugLog('MCP', 'First few tools', toolList.slice(0, 3).map((t: any) => t.name));
									}
									cleanup();
									resolve(toolList);
								} else if (response.id === 2 && response.error) { // tools/list error response
									debugError('MCP', `Error getting tools from ${server.name}`, response.error);
									debugError('MCP', 'Error details', response.error);
									cleanup();
									resolve(null);
								}
							} catch (e) {
								// Ignore known non-JSON messages
								const trimmedLine = line.trim();

								// Add debug info
								debugLog('MCP', `Received non-JSON line from ${server.name}`, { trimmedLine, lineLength: trimmedLine.length, originalLine: line });

								if (trimmedLine === 'Shutdown signal received' ||
								    trimmedLine.toLowerCase().includes('shutdown signal') ||
								    trimmedLine.toLowerCase().includes('shutting down')) {
									// This is a normal message when MCP shuts down, no need to log error
									debugLog('MCP', `${server.name} shutting down (handled gracefully)`);
								} else if (trimmedLine === '') {
									// Ignore empty lines
									debugLog('MCP', `Ignoring empty line from ${server.name}`);
								} else {
									// Only log other unknown JSON parse errors as regular logs
									debugLog('MCP', `Non-JSON message from ${server.name}`, { line });
									debugLog('MCP', 'Parse attempt failed', (e as Error).message || e);
								}
								// continue to next line
							}
						}
					}
				});

				mcpStderr.on('data', (data: Buffer) => {
					const stderr = data.toString();
					errorData += stderr;
					// Output stderr for debugging (filter out INFO logs and known shutdown messages)
					if (!stderr.includes('INFO') &&
					    !stderr.includes('Starting MCP server') &&
					    !stderr.includes('Shutdown signal received')) {
						debugLog('MCP', `stderr from ${server.name}`, stderr.trim());
					} else if (stderr.includes('Shutdown signal received')) {
						debugLog('MCP', `${server.name} shutting down (from stderr)`);
					}
				});

				mcpProcess.on('error', (error: any) => {
					debugError('MCP', `Failed to spawn ${server.name}`, error);
					cleanup();
					resolve(null);
				});

				mcpProcess.on('close', (code: number) => {
					cleanup();
					if (code !== 0 && code !== null) {
						debugError('MCP', `${server.name} exited with code: ${code}`);
						if(errorData) {
							debugError('MCP', 'stderr', errorData);
						}
						resolve([]); // Resolve with empty array on error
					}
				});
				
				// Send initialization request
				const initRequest = {
					jsonrpc: '2.0',
					id: 1,
					method: 'initialize',
					params: {
						protocolVersion: '2024-11-05',
						clientInfo: {
							name: 'claude-code-chatui',
							version: '1.0.0'
						},
						capabilities: {}
					}
				};
				mcpStdin.write(JSON.stringify(initRequest) + '\n');
			});
		} catch (error) {
			debugError('MCP', `Error querying server tools for ${server.name}`, error);
			return null;
		}
	}

	/**
	 * Query HTTP/SSE MCP server for available tools
	 * @param server HTTP/SSE MCP server configuration
	 * @returns Array of tools or null if failed
	 */
	private async _queryHttpMcpServerTools(server: any): Promise<any[] | null> {
		try {
			const https = require('https');
			const http = require('http');
			const url = require('url');

			debugLog('MCP', `Querying HTTP/SSE server: ${server.name}`);

			// Parse URL
			const parsedUrl = url.parse(server.url);
			const isHttps = parsedUrl.protocol === 'https:';
			const httpModule = isHttps ? https : http;

			// Prepare headers
			// Server requires client to accept both application/json and text/event-stream
			const headers: any = {
				'Content-Type': 'application/json',
				'Accept': 'application/json, text/event-stream',
				...server.headers
			};

			// Step 1: Initialize connection
			const initRequest = {
				jsonrpc: '2.0',
				id: 1,
				method: 'initialize',
				params: {
					protocolVersion: '2024-11-05',
					clientInfo: {
						name: 'claude-code-chatui',
						version: '2.1.3'
					},
					capabilities: {}
				}
			};

			// Send initialize request and get response (including headers)
			const initResult = await this._sendHttpMcpRequest(httpModule, parsedUrl, headers, initRequest);
			const initResponse = initResult.body;
			const initResponseHeaders = initResult.headers;

			if (!initResponse || !initResponse.result) {
				debugError('MCP', `Failed to initialize ${server.name}`);
				return null;
			}

			debugLog('MCP', `${server.name} initialized successfully`);

			// Extract session ID if server returned one
			let sessionId = initResponseHeaders['mcp-session-id'] || initResponseHeaders['MCP-Session-ID'];
			if (sessionId) {
				debugLog('MCP', `Session ID received: ${sessionId.substring(0, 8)}...`);
				// Add session ID to subsequent requests
				headers['mcp-session-id'] = sessionId;
			}

			// Check if server supports tools
			if (!initResponse.result.capabilities?.tools) {
				debugLog('MCP', `Server ${server.name} does not support tools`);
				return [];
			}

			// Step 2: Send initialized notification (optional but good practice)
			const initializedNotification = {
				jsonrpc: '2.0',
				method: 'notifications/initialized'
			};
			// Note: Notifications don't expect responses
			await this._sendHttpMcpRequest(httpModule, parsedUrl, headers, initializedNotification).catch(() => {
				// Silently ignore notification errors
			});

			// Step 3: Request tools list
			const toolsRequest = {
				jsonrpc: '2.0',
				id: 2,
				method: 'tools/list'
			};

			const toolsResult = await this._sendHttpMcpRequest(httpModule, parsedUrl, headers, toolsRequest);
			const toolsResponse = toolsResult.body;

			if (!toolsResponse || !toolsResponse.result) {
				debugError('MCP', `Failed to get tools from ${server.name}`);
				return null;
			}

			const tools = toolsResponse.result.tools || [];
			const toolList = tools.map((tool: any) => ({
				name: tool.name || 'Unknown Tool',
				description: tool.description || 'No description available.'
			}));

			debugLog('MCP', `Retrieved ${toolList.length} tool(s) from ${server.name}`);

			return toolList;

		} catch (error: any) {
			debugError('MCP', `Error querying HTTP/SSE server ${server.name}`, error.message);
			return null;
		}
	}

	/**
	 * Send HTTP request to MCP server
	 * @param httpModule http or https module
	 * @param parsedUrl Parsed URL object
	 * @param headers Request headers
	 * @param body Request body (JSON-RPC payload)
	 * @returns Object containing response body and headers
	 */
	private _sendHttpMcpRequest(httpModule: any, parsedUrl: any, headers: any, body: any): Promise<{body: any, headers: any}> {
		return new Promise((resolve, reject) => {
			const postData = JSON.stringify(body);

			const options = {
				hostname: parsedUrl.hostname,
				port: parsedUrl.port,
				path: parsedUrl.path,
				method: 'POST',
				headers: {
					...headers,
					'Content-Length': Buffer.byteLength(postData)
				}
			};

			const req = httpModule.request(options, (res: any) => {
				let data = '';

				res.on('data', (chunk: Buffer) => {
					data += chunk.toString();
				});

				res.on('end', () => {
					try {
						// Check HTTP status code
						// 2xx indicates success: 200 OK, 202 Accepted (common for notifications)
						const isSuccess = res.statusCode >= 200 && res.statusCode < 300;

						if (!isSuccess) {
							debugError('MCP', `HTTP ${res.statusCode} error`);
							reject(new Error(`HTTP ${res.statusCode}: ${data}`));
							return;
						}

						// For notifications (no id), we don't expect a response
						// HTTP 202 Accepted is common for notification requests
						if (!body.id) {
							resolve({ body: { success: true }, headers: res.headers });
							return;
						}

						// Handle empty response (e.g., 202)
						if (!data || data.trim().length === 0) {
							resolve({ body: { success: true }, headers: res.headers });
							return;
						}

						// Check response content type, handle SSE format
						const contentType = res.headers['content-type'] || '';
						let response: any;

						if (contentType.includes('text/event-stream')) {
							// SSE format: parse "data: {...}" line
							// SSE format example:
							// event: message
							// data: {"result":{...},"jsonrpc":"2.0","id":1}

							const lines = data.split('\n');
							let jsonData = '';

							for (const line of lines) {
								const trimmedLine = line.trim();
								if (trimmedLine.startsWith('data:')) {
									// Extract JSON after data:
									jsonData = trimmedLine.substring(5).trim();
									break;
								}
							}

							if (!jsonData) {
								debugError('MCP', 'SSE response missing data field');
								reject(new Error('Invalid SSE response: no data field'));
								return;
							}

							response = JSON.parse(jsonData);
						} else {
							// Pure JSON format
							response = JSON.parse(data);
						}

						// Return response body and headers
						resolve({ body: response, headers: res.headers });
					} catch (error: any) {
						debugError('MCP', 'Failed to parse response', error.message);
						reject(error);
					}
				});
			});

			req.on('error', (error: any) => {
				debugError('MCP', 'HTTP request error', error.message);
				reject(error);
			});

			req.write(postData);
			req.end();
		});
	}

	private _setSelectedModel(model: string): void {
		if (this._activeEngine === 'agy') {
			const found = this._agyModelCatalog.findModel(model);
			if (!found) {
				// Only ids from the catalog (or the fallback list) may be persisted
				debugLog('ClaudeChatProvider', 'Ignoring unknown agy model id', { model });
				return;
			}
			const modelId = found.id;
			this._agySelectedModel = modelId;
			this._context.workspaceState.update('agy.selectedModel', modelId);
			const displayName = found.label;
			const quotaLabel = found.group === 'claude_gpt' ? 'Claude/GPT Ultra quota' : 'Gemini Ultra quota';
			vscode.window.showInformationMessage(`Antigravity model switched to: ${displayName} (${quotaLabel})`);
			return;
		}

		// Validate model name to prevent issues
		if (VALID_MODELS.includes(model as ValidModel)) {
			this._selectedModel = model;
			// DEBUG: console.log('Model selected:', model);

			// Store model preference in workspace state
			this._context.workspaceState.update('claude.selectedModel', model);

			// Get display name
			let displayName: string;
			let message: string;

			switch (model) {
				case 'claude-fable-5-2':
					displayName = 'Fable 5.2';
					message = `Claude model switched to: ${displayName} (Latest flagship, Mythos-class — hardest & longest-running tasks, 1M context, requires CLI 2.1.321+)`;
					break;
				case 'claude-fable-5-1':
					displayName = 'Fable 5.1';
					message = `Claude model switched to: ${displayName} (Previous flagship, Mythos-class, 1M context)`;
					break;
				case 'claude-fable-5':
					displayName = 'Fable 5';
					message = `Claude model switched to: ${displayName} (5th-gen flagship, Mythos-class, 1M context)`;
					break;
				case 'claude-opus-5-5':
					displayName = 'Opus 5.5';
					message = `Claude model switched to: ${displayName} (Latest Opus flagship — matches Fable 5.1 at much lower cost, 1M context)`;
					break;
				case 'claude-opus-5':
					displayName = 'Opus 5';
					message = `Claude model switched to: ${displayName} (Previous Opus flagship, 1M context, requires CLI 2.1.219+)`;
					break;
				case 'claude-opus-4-8':
					displayName = 'Opus 4.8';
					message = `Claude model switched to: ${displayName} (Latest flagship with adaptive thinking, 4× better code self-check & 1M context)`;
					break;
				case 'claude-opus-4-7':
					displayName = 'Opus 4.7';
					message = `Claude model switched to: ${displayName} (Previous flagship with enhanced vision, self-verification & 1M context)`;
					break;
				case 'claude-opus-4-6':
					displayName = 'Opus 4.6';
					message = `Claude model switched to: ${displayName} (Previous flagship with Adaptive Thinking & 1M context)`;
					break;
				case 'claude-opus-4-5-20251101':
					// Kept for backward compatibility — historical sessions or programmatic switches
					displayName = 'Opus 4.5';
					message = `Claude model switched to: ${displayName} (Legacy flagship)`;
					break;
				case 'opusplan':
					displayName = 'Opus Plan';
					message = `Claude model switched to: ${displayName}\n\n💡 Tip: Enable "Plan First" mode to use Opus for planning and Sonnet for execution. Without Plan First, it will use Sonnet for direct execution.`;
					break;
				case 'claude-sonnet-5-5':
					displayName = 'Sonnet 5.5';
					message = `Claude model switched to: ${displayName} (Latest Sonnet — fast everyday coding & agents, 1M context, requires CLI 2.1.284+)`;
					break;
				case 'claude-sonnet-5':
					displayName = 'Sonnet 5';
					message = `Claude model switched to: ${displayName} (Previous Sonnet, 1M context)`;
					break;
				case 'claude-sonnet-4-6':
					displayName = 'Sonnet 4.6';
					message = `Claude model switched to: ${displayName} (Latest intelligent model with Adaptive Thinking & 1M context)`;
					break;
				case 'claude-sonnet-4-5-20250929':
					displayName = 'Sonnet 4.5';
					message = `Claude model switched to: ${displayName}`;
					break;
				case 'claude-haiku-5-5':
					displayName = 'Haiku 5.5';
					message = `Claude model switched to: ${displayName} (Fastest & cheapest, 1M context — 5x price above 100K prompt, requires CLI 2.1.293+)`;
					break;
				case 'claude-haiku-4-5-20251001':
					displayName = 'Haiku 4.5';
					message = `Claude model switched to: ${displayName}`;
					break;
				default:
					displayName = model.charAt(0).toUpperCase() + model.slice(1);
					message = `Claude model switched to: ${displayName}`;
			}

			// Show confirmation message
			vscode.window.showInformationMessage(message);
		} else {
			debugError('ClaudeChatProvider', 'Invalid model selected', model);
			vscode.window.showErrorMessage(`Invalid model: ${model}. Please select one of: ${VALID_MODELS.join(', ')}.`);
		}
	}

	/**
	 * Handle compute mode selection (independent of subagent settings)
	 * @param mode - 'auto' or 'max'
	 */
	private _handleModeSelection(mode: 'auto' | 'max'): void {
		if (mode === 'max') {
			// Max mode: set ANTHROPIC_DEFAULT_HAIKU_MODEL
			process.env.ANTHROPIC_DEFAULT_HAIKU_MODEL = MAX_MODE_MODEL;
			debugLog('ComputeMode', `Max mode enabled - Using ${MAX_MODE_MODEL} for background tasks`);
			vscode.window.showInformationMessage('Max mode enabled - Maximum performance, higher cost');
		} else {
			// Auto mode: clear ANTHROPIC_DEFAULT_HAIKU_MODEL
			delete process.env.ANTHROPIC_DEFAULT_HAIKU_MODEL;
			debugLog('ComputeMode', 'Auto mode enabled - Smart allocation for cost efficiency');
			vscode.window.showInformationMessage('Auto mode enabled - Smart allocation');
		}

		// Save mode settings
		const currentSettings = this._context.workspaceState.get<ComputeModeSettings>('computeModeSettings', {
			mode: 'auto',
			enhanceSubagents: false
		});

		this._context.workspaceState.update('computeModeSettings', {
			...currentSettings,
			mode: mode
		});
	}

	/**
	 * Handle subagent enhancement settings (independent of mode settings)
	 * @param enabled - Whether to enable subagent enhancement
	 */
	private _handleSubagentEnhancement(enabled: boolean, model?: string): void {
		// Resolve subagent model, falling back to the default when unset/invalid
		const subagentModel = resolveSubagentModel(model);

		if (enabled) {
			ClaudeChatProvider._applySubagentModelEnv(subagentModel);
			debugLog('ComputeMode', `Enhanced subagents enabled - Using ${subagentModel} for all subagent operations`);
			vscode.window.showInformationMessage('Enhanced subagents enabled - Higher performance, increased cost');
		} else {
			ClaudeChatProvider._applySubagentModelEnv(undefined);
			debugLog('ComputeMode', 'Standard subagents enabled - Using default model allocation');
		}

		// Save subagent settings
		const currentSettings = this._context.workspaceState.get<ComputeModeSettings>('computeModeSettings', {
			mode: 'auto',
			enhanceSubagents: false
		});

		this._context.workspaceState.update('computeModeSettings', {
			...currentSettings,
			enhanceSubagents: enabled,
			subagentModel: subagentModel
		});
	}

	/**
	 * Set or clear the env vars that pick the subagent model (inherited by every spawned CLI).
	 * CLAUDE_CODE_SUBAGENT_MODEL alone is only a default: the built-in Explore and Plan
	 * subagents ignore it, and a per-spawn model or an agent's `model:` field wins over it
	 * (verified on CLI 2.1.294: Explore ran on the main model). CLAUDE_CODE_SUBAGENT_MODEL_FORCE=1
	 * applies it to every subagent, teammate and workflow agent (requires CLI >= 2.1.257).
	 */
	private static _applySubagentModelEnv(model: string | undefined): void {
		if (model) {
			process.env.CLAUDE_CODE_SUBAGENT_MODEL = model;
			process.env.CLAUDE_CODE_SUBAGENT_MODEL_FORCE = '1';
		} else {
			delete process.env.CLAUDE_CODE_SUBAGENT_MODEL;
			delete process.env.CLAUDE_CODE_SUBAGENT_MODEL_FORCE;
		}
	}

	/**
	 * Restore compute mode state on initialization
	 */
	private _restoreComputeModeState(): void {
		// Try to read new config format
		const settings = this._context.workspaceState.get<ComputeModeSettings>('computeModeSettings');

		if (settings) {
			// Use new format
			// Restore mode settings
			if (settings.mode === 'max') {
				process.env.ANTHROPIC_DEFAULT_HAIKU_MODEL = MAX_MODE_MODEL;
				debugLog('ComputeMode', 'Restored Max mode');
			}

			// Restore subagent settings (independent), honoring the saved model choice
			if (settings.enhanceSubagents) {
				const subagentModel = resolveSubagentModel(settings.subagentModel);
				ClaudeChatProvider._applySubagentModelEnv(subagentModel);
				debugLog('ComputeMode', `Restored enhanced subagents - ${subagentModel}`);
			}

			debugLog('ComputeMode', 'Settings restored', settings);
		} else {
			// Backward compatibility: check old maxModeEnabled config
			const maxModeEnabled = this._context.workspaceState.get('maxModeEnabled', false);
			if (maxModeEnabled) {
				process.env.ANTHROPIC_DEFAULT_HAIKU_MODEL = MAX_MODE_MODEL;
				debugLog('ComputeMode', 'Migrated from old Max mode setting');

				// Migrate to new format
				this._context.workspaceState.update('computeModeSettings', {
					mode: 'max',
					enhanceSubagents: false
				});
				// Delete old config
				this._context.workspaceState.update('maxModeEnabled', undefined);
			}
		}
	}

	private async _openModelTerminal(): Promise<void> {
		try {
			const terminal = await this._windowsCompatibility.createTerminal('Claude Code Model Setup', true);
			terminal.sendText('claude model');
			terminal.show();
		} catch (error: any) {
			vscode.window.showErrorMessage(`Failed to open model terminal: ${error.message}`);
		}
	}

	private async _executeSlashCommand(command: string): Promise<void> {
		try {
			debugLog('ClaudeChatProvider', `Executing slash command: /${command}`, { engine: this._activeEngine });

			if (this._activeEngine === 'agy') {
				const exe = resolveAgyExecutable();
				if (!exe) {
					this._sendAndSaveMessage({
						type: 'error',
						data: describeAgyNotFound()
					});
					return;
				}
				this._sendAndSaveMessage({
					type: 'output',
					data: `⚡ Executing \`/${command}\` in Antigravity terminal...\n\nPlease check the terminal window for output.`
				});
				const shellArgs: string[] = [];
				if (this._currentSessionId) {
					shellArgs.push('--conversation', this._currentSessionId);
				}
				shellArgs.push('-i', `/${command}`);
				// Launch agy directly as the terminal shell when it is a real binary so
				// Windows PowerShell/cmd/Git Bash quoting differences cannot break the call.
				const isCmdShim = /\.(cmd|bat)$/i.test(exe.path);
				const terminal = isCmdShim
					? vscode.window.createTerminal(`Antigravity /${command}`)
					: vscode.window.createTerminal({
						name: `Antigravity /${command}`,
						shellPath: exe.path,
						shellArgs
					});
				if (isCmdShim) {
					terminal.sendText(`"${exe.path}" ${shellArgs.map(a => `"${a}"`).join(' ')}`);
				}
				terminal.show();
				debugLog('ClaudeChatProvider', `Launched Antigravity terminal for /${command}`, {
					path: exe.path,
					args: shellArgs,
					isCmdShim
				});
				return;
			}

			// Show prompt message in chat window (using output type for bordered style)
			this._sendAndSaveMessage({
				type: 'output',
				data: `⚡ Executing \`/${command}\` command in terminal...\n\nPlease check the terminal window for output.`
			});

			// Create terminal window and execute command
			const terminal = vscode.window.createTerminal(`Claude /${command}`);
			terminal.sendText(`claude /${command}`);
			terminal.show();

			debugLog('ClaudeChatProvider', `Command sent to terminal: claude /${command}`);

		} catch (error: any) {
			debugError('ClaudeChatProvider', 'Failed to execute slash command', error);
			this._sendAndSaveMessage({
				type: 'error',
				data: `❌ Failed to execute command: ${error.message}\n\nPlease ensure the CLI is properly installed and available.`
			});
		}
	}


	private _sendCustomCommands(): void {
		this._panel?.webview.postMessage({
			type: 'customCommands',
			data: this._customCommandsManager.getCommands()
		});
	}

	private async _executeCustomCommand(command: string): Promise<void> {
		try {
			const terminal = await this._windowsCompatibility.createTerminal(`Custom: ${command.split(' ')[0]}`);
			terminal.sendText(command);
			terminal.show();
		} catch (error: any) {
			vscode.window.showErrorMessage(`Failed to execute custom command: ${error.message}`);
		}
	}

	private async _previewOperation(operationId: string, action: 'undo' | 'redo'): Promise<void> {
		try {
			const preview = await this._operationPreviewService.generatePreview(operationId, action);
			if (preview) {
				this._panel?.webview.postMessage({
					type: 'operationPreview',
					data: preview
				});
			}
		} catch (error: any) {
			debugError('ClaudeChatProvider', 'Failed to preview operation', error);
			this._panel?.webview.postMessage({
				type: 'error',
				data: `Failed to preview operation: ${error.message}`
			});
		}
	}

	private async _undoOperation(operationId: string): Promise<void> {
		try {
			this._panel?.webview.postMessage({
				type: 'operationProgress',
				data: 'Undoing operation...'
			});

			const result = await this._undoRedoManager.undo(operationId);
			
			if (result.success) {
				this._sendAndSaveMessage({
					type: 'operationUndone',
					data: {
						message: result.message,
						operationId: operationId,
						affectedOperations: result.affectedOperations
					}
				});
			} else {
				this._panel?.webview.postMessage({
					type: 'operationError',
					data: result.message
				});
			}
			
			// Refresh operation history
			this._sendOperationHistory();
		} catch (error: any) {
			debugError('ClaudeChatProvider', 'Failed to undo operation', error);
			this._panel?.webview.postMessage({
				type: 'error',
				data: `Failed to undo operation: ${error.message}`
			});
		}
	}

	private async _redoOperation(operationId: string): Promise<void> {
		try {
			this._panel?.webview.postMessage({
				type: 'operationProgress',
				data: 'Redoing operation...'
			});

			const result = await this._undoRedoManager.redo(operationId);
			
			if (result.success) {
				this._sendAndSaveMessage({
					type: 'operationRedone',
					data: {
						message: result.message,
						operationId: operationId,
						affectedOperations: result.affectedOperations
					}
				});
			} else {
				this._panel?.webview.postMessage({
					type: 'operationError',
					data: result.message
				});
			}
			
			// Refresh operation history
			this._sendOperationHistory();
		} catch (error: any) {
			debugError('ClaudeChatProvider', 'Failed to redo operation', error);
			this._panel?.webview.postMessage({
				type: 'error',
				data: `Failed to redo operation: ${error.message}`
			});
		}
	}

	private _sendOperationHistory(): void {
		const activeOperations = this._operationTracker.getActiveOperations();
		const undoneOperations = this._operationTracker.getUndoneOperations();
		
		this._panel?.webview.postMessage({
			type: 'operationHistory',
			data: {
				active: activeOperations,
				undone: undoneOperations
			}
		});
	}

	// Compact conversation feature
	// New design: show compacting status first, then clear and display summary after generation
	private async _compactConversation(languageMode?: boolean, selectedLanguage?: string): Promise<void> {
		try {
			debugLog('ClaudeChatProvider', 'Starting conversation compaction');

			// Get current conversation content (before any operations)
			const conversationData = this._conversationManager.getConversationForSummary();

			if (!conversationData || (conversationData.userMessages.length === 0 && conversationData.assistantMessages.length === 0)) {
				this._panel?.webview.postMessage({
					type: 'error',
					data: 'No conversation to compact'
				});
				return;
			}

			// Step 1: Notify frontend to start compacting (show compacting message, set Processing state)
			// Use single message to avoid race conditions
			debugLog('ClaudeChatProvider', 'Sending compactStart message');
			this._panel?.webview.postMessage({
				type: 'compactStart'
			});

			// Format conversation content
			let conversationText = '';
			const maxMessages = Math.max(conversationData.userMessages.length, conversationData.assistantMessages.length);

			for (let i = 0; i < maxMessages; i++) {
				if (i < conversationData.userMessages.length) {
					conversationText += `User: ${conversationData.userMessages[i]}\n\n`;
				}
				if (i < conversationData.assistantMessages.length) {
					conversationText += `Assistant: ${conversationData.assistantMessages[i]}\n\n`;
				}
			}

			// Guard against agy's 192 KB single-USER_INPUT tail truncation so the
			// closing instruction and most recent turns are never cut off.
			const AGY_COMPACT_MAX_CHARS = 150_000;
			if (this._activeEngine === 'agy' && conversationText.length > AGY_COMPACT_MAX_CHARS) {
				conversationText = '[Earlier conversation omitted to stay within Antigravity single-message limit]\n\n'
					+ conversationText.slice(-AGY_COMPACT_MAX_CHARS);
			}

			// Construct compact prompt (English prompt)
			const compactPrompt = `Please summarize the following conversation within 500 words. Focus on:
1. The main topics discussed
2. Key decisions made
3. Important code changes (list filenames and change types)
4. Any unresolved issues or todos
5. Any errors or issues that need attention

Conversation:
${conversationText}

Please provide a well-structured summary.`;

			// Save current conversation history (before compaction), preserving engine metadata
			const currentSessionId = this._currentSessionId || Date.now().toString();
			await this._conversationManager.saveCurrentConversation(
				currentSessionId,
				this._totalCost,
				this._totalTokensInput,
				this._totalTokensOutput,
				this._activeEngine,
				this._currentModel(),
				this._engineHandoffState()
			);

			// Reset backend state (but don't send sessionCleared message to frontend)
			this._currentSessionId = undefined;
			this._conversationId = undefined;
			this._parkedSessionIds = {};
			this._handoffCursor = {};
			this._conversationManager.clearCurrentConversation();
			this._totalCost = 0;
			this._totalTokensInput = 0;
			this._totalTokensOutput = 0;
			this._requestCount = 0;
			this._messageProcessor.reset();
			this._operationTracker.setCurrentSession('');

			// Generate summary in background (don't display prompt)
			debugLog('ClaudeChatProvider', 'Starting compact summary generation');
			await this._generateCompactSummary(compactPrompt, conversationData, languageMode, selectedLanguage);
			debugLog('ClaudeChatProvider', 'Compact summary generation complete');

			// Note: compactingEnd and setProcessing: false will be sent in onClose callback

		} catch (error: any) {
			debugError('ClaudeChatProvider', 'Failed to compact conversation', error);

			// Notify frontend compaction ended (even on error)
			this._panel?.webview.postMessage({
				type: 'compactingEnd'
			});

			// Restore processing state
			this._panel?.webview.postMessage({
				type: 'setProcessing',
				data: false
			});

			// Show error message
			this._panel?.webview.postMessage({
				type: 'error',
				data: `Failed to compact conversation: ${error.message}`
			});
		}
	}

	// Generate compact summary in background
	private async _generateCompactSummary(prompt: string, _conversationData: any, languageMode?: boolean, selectedLanguage?: string): Promise<void> {
		// If language mode not specified, default to English
		let actualPrompt = prompt;

		// Use special compact mode to send message
		// Note: _isCompactMode flag is reset in onClose callback (around line 688)
		// Cannot reset here because _sendMessageToClaude is async and returns immediately
		// while onAssistantMessage callback is called during process execution
		this._isCompactMode = true;

		// Send compact prompt (won't display in UI)
		// Pass language settings to support Language Mode
		await this._sendMessageToClaude(actualPrompt, false, false, languageMode || false, selectedLanguage);

		// Note: Don't reset _isCompactMode here because:
		// 1. _sendMessageToClaude just starts the process and returns immediately
		// 2. onAssistantMessage callback is called during process execution
		// 3. _isCompactMode will be correctly reset in onClose callback
	}

	public dispose() {
		// Clean up CLI process services to prevent orphan processes
		if (this._processService) {
			this._processService.dispose();
		}
		if (this._agyProcessService) {
			this._agyProcessService.dispose();
		}

		if (this._panel) {
			this._panel.dispose();
			this._panel = undefined;
		}

		while (this._disposables.length) {
			const disposable = this._disposables.pop();
			if (disposable) {
				disposable.dispose();
			}
		}
	}
}