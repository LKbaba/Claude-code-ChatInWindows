// This file contains the getBodyContent function for UI v2
// It returns the exact same HTML structure as the original UI

export function getBodyContent(): string {
  return `
	<div class="header">
		<div style="display: flex; align-items: center;">
			<h2>Claude Code Chat</h2>
			<span id="versionDisplay" style="font-size: 12px; color: var(--vscode-descriptionForeground); margin-left: 8px; opacity: 0.7; align-self: flex-end; margin-bottom: 2px;">v5.0.4</span>
			<!-- <div id="sessionInfo" class="session-badge" style="display: none;">
				<span class="session-icon">💬</span>
				<span id="sessionId">-</span>
				<span class="session-label">session</span>
			</div> -->
		</div>
		<div class="header-buttons" style="display: flex; gap: 8px; align-items: center;">
			<div id="sessionStatus" class="session-status" style="display: none;">No session</div>
			<button class="btn outlined" id="settingsBtn" onclick="toggleSettings()" title="Settings">⚙️</button>
			<button class="btn outlined" id="statsBtn" onclick="toggleStats()" title="Usage Statistics">📈</button>
			<button class="btn outlined" id="historyBtn" onclick="toggleConversationHistory()" style="display: none;">📜 History</button>
			<button class="btn primary" id="newSessionBtn" onclick="newSession()" style="display: none;">New Chat</button>
		</div>
	</div>
	
	<div id="conversationHistory" class="conversation-history" style="display: none;">
		<div class="conversation-header">
			<h3>Conversation History</h3>
			<button class="btn" onclick="toggleConversationHistory()">✕ Close</button>
		</div>
		<div id="conversationList" class="conversation-list">
			<!-- Conversations will be loaded here -->
		</div>
	</div>

	<div id="statsPanel" class="stats-panel" style="display: none;">
		<div class="stats-header">
			<h3>Usage Statistics <span style="font-size: 12px; color: var(--vscode-descriptionForeground); font-weight: normal;">(Price calculated based on actual model used - excludes subagent usage)</span></h3>
			<button class="btn" onclick="toggleStats()">✕ Close</button>
		</div>
		<div class="stats-tabs">
			<button class="stats-tab active" onclick="switchStatsTab('daily')">Daily</button>
			<button class="stats-tab" onclick="switchStatsTab('monthly')">Monthly</button>
			<button class="stats-tab" onclick="switchStatsTab('blocks')">Blocks</button>
			<button class="stats-tab" onclick="switchStatsTab('session')">Session</button>
		</div>
		<div id="statsContent" class="stats-content">
			<div class="stats-loading">Loading statistics...</div>
		</div>
	</div>

	<div class="chat-container" id="chatContainer">
		<div class="messages" id="messages"></div>
		
		<div class="input-container" id="inputContainer">
			<div class="input-modes">
				<div class="mode-toggle">
					<span id="planModeLabel" onclick="togglePlanMode()">Plan First</span>
					<div class="mode-switch" id="planModeSwitch" onclick="togglePlanMode()"></div>
				</div>
				<div class="mode-toggle">
					<span id="thinkingModeLabel" onclick="toggleThinkingMode()">Thinking Mode</span>
					<div class="mode-switch" id="thinkingModeSwitch" onclick="toggleThinkingMode()"></div>
				</div>
				<div class="mode-toggle">
					<span id="languageModeLabel" onclick="handleLanguageLabelClick()">Language Mode</span>
					<div class="mode-switch" id="languageModeSwitch" onclick="toggleLanguageMode()"></div>
				</div>
			</div>
			<div class="textarea-container">
				<div class="textarea-wrapper">
					<textarea class="input-field" id="messageInput" placeholder="Type your message to Claude Code..." rows="1"></textarea>
					<div class="input-controls">
						<div class="left-controls">
							<button class="model-selector" id="modelSelector" onclick="showModelSelector()" title="Select model">
								<span id="selectedModel">Opus</span>
								<svg width="8" height="8" viewBox="0 0 8 8" fill="currentColor">
									<path d="M1 2.5l3 3 3-3"></path>
								</svg>
							</button>

							<!-- Compute mode selector -->
							<button class="model-selector claude-only" id="modeSelector" onclick="showModeSelector()" title="Select compute mode">
								<span id="selectedMode">Auto</span>
								<svg width="8" height="8" viewBox="0 0 8 8" fill="currentColor">
									<path d="M1 2.5l3 3 3-3"></path>
								</svg>
							</button>

							<button class="tools-btn claude-only" onclick="showToolsModal()" title="Configure tools">
								Tools: All
								<svg width="8" height="8" viewBox="0 0 8 8" fill="currentColor">
									<path d="M1 2.5l3 3 3-3"></path>
								</svg>
							</button>

							<button class="plugins-btn claude-only" id="plugins-button" onclick="showPluginsModal()" title="View all plugins">
								Plugins: All
								<svg width="8" height="8" viewBox="0 0 8 8" fill="currentColor">
									<path d="M1 2.5l3 3 3-3"></path>
								</svg>
							</button>

							<button class="plugins-btn claude-only" id="hooks-button" onclick="showHooksModal()" title="Manage hooks">
								Hooks: All
								<svg width="8" height="8" viewBox="0 0 8 8" fill="currentColor">
									<path d="M1 2.5l3 3 3-3"></path>
								</svg>
							</button>

							<button class="plugins-btn" id="skills-button" onclick="showSkillsModal()" title="View all skills">
								Skills: All
								<svg width="8" height="8" viewBox="0 0 8 8" fill="currentColor">
									<path d="M1 2.5l3 3 3-3"></path>
								</svg>
							</button>
						</div>
						<div class="right-controls">
							<button class="slash-btn" onclick="showSlashCommandsModal()" title="Slash commands">/</button>
							<button class="at-btn" onclick="showFilePicker()" title="Reference files">@</button>
							<button class="image-btn" id="imageBtn" onclick="selectImage()" title="Attach images">
							<svg
								xmlns="http://www.w3.org/2000/svg"
								viewBox="0 0 16 16"
								width="14"
								height="16"
								>
								<g fill="currentColor">
									<path d="M6.002 5.5a1.5 1.5 0 1 1-3 0a1.5 1.5 0 0 1 3 0"></path>
									<path d="M1.5 2A1.5 1.5 0 0 0 0 3.5v9A1.5 1.5 0 0 0 1.5 14h13a1.5 1.5 0 0 0 1.5-1.5v-9A1.5 1.5 0 0 0 14.5 2zm13 1a.5.5 0 0 1 .5.5v6l-3.775-1.947a.5.5 0 0 0-.577.093l-3.71 3.71l-2.66-1.772a.5.5 0 0 0-.63.062L1.002 12v.54L1 12.5v-9a.5.5 0 0 1 .5-.5z"></path>
								</g>
							</svg>
							</button>
							<button class="send-btn" id="sendBtn" onclick="sendMessage()">
							<div>
							<span>Send </span>
							   <svg
								xmlns="http://www.w3.org/2000/svg"
								viewBox="0 0 24 24"
								width="11"
								height="11"
								>
								<path
									fill="currentColor"
									d="M20 4v9a4 4 0 0 1-4 4H6.914l2.5 2.5L8 20.914L3.086 16L8 11.086L9.414 12.5l-2.5 2.5H16a2 2 0 0 0 2-2V4z"
								></path>
								</svg>
								</div>
							</button>
						</div>
					</div>
				</div>
			</div>
		</div>
	</div>
	
	<div class="status ready" id="status">
		<div class="status-indicator"></div>
		<div class="status-text" id="statusText">Initializing...</div>
		<button class="btn stop" id="stopBtn" onclick="stopRequest()" style="display: none;">
			<svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor">
				<path d="M6 6h12v12H6z"/>
			</svg>
			Stop
		</button>
	</div>

	<div class="beta-warning">
		<span id="betaWarningText">In Beta. All Claude Code tools are allowed. Use at your own risk.</span>
	</div>

	<!-- File picker modal -->
	<div id="filePickerModal" class="file-picker-modal" style="display: none;">
		<div class="file-picker-content">
			<div class="file-picker-header">
				<span>Select File</span>
				<input type="text" id="fileSearchInput" placeholder="Search files..." class="file-search-input">
			</div>
			<div id="fileList" class="file-list">
				<!-- Files will be loaded here -->
			</div>
		</div>
	</div>

	<!-- Tools modal -->
	<div id="toolsModal" class="tools-modal" style="display: none;">
		<div class="tools-modal-content">
			<div class="tools-modal-header">
				<span>Claude Code Tools</span>
				<button class="tools-close-btn" onclick="hideToolsModal()">✕</button>
			</div>
			<div class="tools-beta-warning">
				In Beta: All tools are enabled by default. Use at your own risk.
			</div>
			<div id="toolsList" class="tools-list">
				<div class="tool-item">
					<input type="checkbox" id="tool-agent" checked disabled>
					<label for="tool-agent">Agent - Launch subagent for complex tasks</label>
				</div>
				<div class="tool-item">
					<input type="checkbox" id="tool-bash" checked disabled>
					<label for="tool-bash">Bash - Execute shell commands</label>
				</div>
				<div class="tool-item">
					<input type="checkbox" id="tool-glob" checked disabled>
					<label for="tool-glob">Glob - Find files by pattern</label>
				</div>
				<div class="tool-item">
					<input type="checkbox" id="tool-grep" checked disabled>
					<label for="tool-grep">Grep - Search file contents</label>
				</div>
				<div class="tool-item">
					<input type="checkbox" id="tool-read" checked disabled>
					<label for="tool-read">Read - Read file contents</label>
				</div>
				<div class="tool-item">
					<input type="checkbox" id="tool-edit" checked disabled>
					<label for="tool-edit">Edit - Modify files</label>
				</div>
				<div class="tool-item">
					<input type="checkbox" id="tool-write" checked disabled>
					<label for="tool-write">Write - Create new files</label>
				</div>
				<div class="tool-item">
					<input type="checkbox" id="tool-notebook-edit" checked disabled>
					<label for="tool-notebook-edit">NotebookEdit - Edit Jupyter notebooks</label>
				</div>
				<div class="tool-item">
					<input type="checkbox" id="tool-webfetch" checked disabled>
					<label for="tool-webfetch">WebFetch - Fetch web content</label>
				</div>
				<div class="tool-item">
					<input type="checkbox" id="tool-websearch" checked disabled>
					<label for="tool-websearch">WebSearch - Search the web</label>
				</div>
				<div class="tool-item">
					<input type="checkbox" id="tool-powershell" checked disabled>
					<label for="tool-powershell">PowerShell - Execute PowerShell commands</label>
				</div>
				<div class="tool-item">
					<input type="checkbox" id="tool-lsp" checked disabled>
					<label for="tool-lsp">LSP - Code intelligence via language servers</label>
				</div>
				<div class="tool-item">
					<input type="checkbox" id="tool-monitor" checked disabled>
					<label for="tool-monitor">Monitor - Watch background command output</label>
				</div>
				<div class="tool-item">
					<input type="checkbox" id="tool-workflow" checked disabled>
					<label for="tool-workflow">Workflow - Orchestrate many subagents</label>
				</div>
				<div class="tool-item">
					<input type="checkbox" id="tool-todowrite" checked disabled>
					<label for="tool-todowrite">TodoWrite - Manage task lists</label>
				</div>
				<div class="tool-item">
					<input type="checkbox" id="tool-task-list" checked disabled>
					<label for="tool-task-list">TaskCreate / TaskUpdate / TaskList / TaskGet - Task list (alternative to TodoWrite)</label>
				</div>
				<div class="tool-item">
					<input type="checkbox" id="tool-taskstop" checked disabled>
					<label for="tool-taskstop">TaskStop - Stop background tasks</label>
				</div>
				<div class="tool-item">
					<input type="checkbox" id="tool-askuserquestion" checked disabled>
					<label for="tool-askuserquestion">AskUserQuestion - Ask user for clarification</label>
				</div>
				<div class="tool-item">
					<input type="checkbox" id="tool-enter-plan-mode" checked disabled>
					<label for="tool-enter-plan-mode">EnterPlanMode - Enter planning mode</label>
				</div>
				<div class="tool-item">
					<input type="checkbox" id="tool-exit-plan-mode" checked disabled>
					<label for="tool-exit-plan-mode">ExitPlanMode - Exit planning mode</label>
				</div>
				<div class="tool-item">
					<input type="checkbox" id="tool-enter-worktree" checked disabled>
					<label for="tool-enter-worktree">EnterWorktree - Create isolated git worktree</label>
				</div>
				<div class="tool-item">
					<input type="checkbox" id="tool-exit-worktree" checked disabled>
					<label for="tool-exit-worktree">ExitWorktree - Exit git worktree</label>
				</div>
				<div class="tool-item">
					<input type="checkbox" id="tool-toolsearch" checked disabled>
					<label for="tool-toolsearch">ToolSearch - Lazy-load tool definitions</label>
				</div>
				<div class="tool-item">
					<input type="checkbox" id="tool-skill" checked disabled>
					<label for="tool-skill">Skill - Execute prompt templates with scripts</label>
				</div>
			</div>
		</div>
	</div>

	<!-- Plugins modal -->
	<div id="pluginsModal" class="tools-modal" style="display: none;">
		<div class="tools-modal-content">
			<div class="tools-modal-header">
				<span>Installed Plugins</span>
				<div style="display: flex; gap: 8px; align-items: center;">
					<button class="btn outlined" id="refresh-plugins-btn" onclick="handleRefreshPlugins()" title="Refresh plugin list" style="font-size: 11px; padding: 2px 8px; position: relative;">
						Refresh
					</button>
					<button class="tools-close-btn" onclick="hidePluginsModal()">✕</button>
				</div>
			</div>
			<div class="plugins-info" id="plugins-info">
				Loading plugins...
			</div>
			<div id="pluginsList" class="tools-list">
				<!-- Plugin list will be dynamically populated here -->
			</div>
		</div>
	</div>

	<!-- Skills modal -->
	<div id="skillsModal" class="tools-modal" style="display: none;">
		<div class="tools-modal-content skills-modal-content">
			<div class="tools-modal-header">
				<span>Available Skills</span>
				<div style="display: flex; gap: 8px; align-items: center;">
					<button class="btn outlined" id="refresh-skills-btn"
							onclick="handleRefreshSkills()"
							title="Refresh skill list"
							style="font-size: 11px; padding: 2px 8px;">
						Refresh
					</button>
					<button class="tools-close-btn" onclick="hideSkillsModal()">x</button>
				</div>
			</div>
			<div class="skills-status" id="skills-status">
				Loading skills...
			</div>
			<!-- Antigravity only: opt-in switch that exposes these skills to agy via ~/.gemini/config/skills.json -->
			<label class="agy-only skills-share-row" title="Writes an 'inherits' entry to ~/.gemini/config/skills.json. Affects every agy session on this machine.">
				<input type="checkbox" id="agy-share-skills" onchange="updateAgySetting('agy.shareClaudeSkills', this.checked)">
				<span>Share these skills with Antigravity</span>
				<span id="agy-share-skills-hint" class="skills-share-hint"></span>
			</label>
			<div id="skillsList" class="skills-list">
				<!-- Skills will be dynamically populated -->
			</div>
		</div>
	</div>

	<!-- Settings modal -->
	<div id="settingsModal" class="tools-modal" style="display: none;">
		<div class="tools-modal-content" style="max-height: 80vh;">
			<div class="tools-modal-header">
				<span>Claude Code Chat Settings</span>
				<button class="tools-close-btn" onclick="hideSettingsModal()">✕</button>
			</div>
			<div class="tools-list">
				<h3 style="margin-top: 0; margin-bottom: 16px; font-size: 14px; font-weight: 600;">MCP Configuration</h3>
				<div>
					<p style="font-size: 11px; color: var(--vscode-descriptionForeground); margin: 0;">
						Model Context Protocol (MCP) allows Claude Code to connect to external systems and services for enhanced capabilities like databases, APIs, and tools.
					</p>
				</div>
				<div class="settings-group">
					<div class="tool-item">
						<input type="checkbox" id="mcp-enabled" onchange="updateSettings()">
						<label for="mcp-enabled">Enable MCP Integration</label>
					</div>
					
					<div id="mcpOptions" style="margin-left: 24px; margin-top: 12px; display: none;">
						<!-- Status bar -->
						<div id="mcpStatusBar" style="margin-bottom: 12px; padding: 8px; background: var(--vscode-panel-background); border: 1px solid var(--vscode-panel-border); border-radius: 4px;">
							<div style="display: flex; align-items: center; justify-content: space-between; gap: 6px;">
								<div id="mcpStatusText" style="font-size: 12px; flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">
									<span style="opacity: 0.8;">Status:</span> <span id="mcpStatusValue" style="font-weight: 500;">Not configured</span>
								</div>
								<div style="flex-shrink: 0;">
									<button class="btn outlined" onclick="testMcpConnection()" style="font-size: 12px; padding: 4px 14px;">
										Test
									</button>
								</div>
							</div>
						</div>

						<!-- ========== Global configuration section ========== -->
						<div id="mcpGlobalSection" style="margin-bottom: 16px;">
							<div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; padding-bottom: 4px; border-bottom: 1px solid var(--vscode-panel-border);">
								<span style="font-size: 12px; font-weight: 600; color: var(--vscode-foreground);">User (Global)</span>
								<span style="font-size: 10px; color: var(--vscode-descriptionForeground);">All projects</span>
							</div>
							<div id="mcpGlobalServersList" style="margin-bottom: 8px;">
								<!-- Global MCP server list -->
							</div>
							<div style="display: flex; gap: 8px; align-items: center; flex-wrap: wrap;">
								<button class="btn outlined" onclick="addMcpServer('global')" style="font-size: 11px; padding: 4px 10px;">
									+ Add MCP Server
								</button>
								<button class="btn outlined" onclick="addHttpMcpServer('global')" style="font-size: 11px; padding: 4px 10px;">
									+ Add MCP Server(Http)
								</button>
								<select id="mcpGlobalTemplateSelector" onchange="addMcpFromTemplate('global')" style="font-size: 11px; padding: 4px 10px; background: var(--vscode-dropdown-background); color: var(--vscode-dropdown-foreground); border: 1px solid var(--vscode-dropdown-border); border-radius: 4px;">
									<option value="">Add from template...</option>
									<option value="sequential-thinking">Sequential Thinking</option>
									<option value="context7">Context7</option>
									<option value="playwright">Playwright</option>
									<option value="shadcn">shadcn/ui</option>
									<option value="grok-assistant">Grok Assistant</option>
									<option value="gemini-assistant">Gemini Assistant</option>
								</select>
							</div>
						</div>

						<!-- ========== Workspace configuration section ========== -->
						<div id="mcpWorkspaceSection" style="margin-bottom: 12px;">
							<div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; padding-bottom: 4px; border-bottom: 1px solid var(--vscode-panel-border);">
								<span style="font-size: 12px; font-weight: 600; color: var(--vscode-foreground);">Workspace</span>
								<span style="font-size: 10px; color: var(--vscode-descriptionForeground);">This project only</span>
							</div>
							<div id="mcpWorkspaceServersList" style="margin-bottom: 8px;">
								<!-- Workspace MCP server list -->
							</div>
							<div style="display: flex; gap: 8px; align-items: center; flex-wrap: wrap;">
								<button class="btn outlined" onclick="addMcpServer('workspace')" style="font-size: 11px; padding: 4px 10px;">
									+ Add MCP Server
								</button>
								<button class="btn outlined" onclick="addHttpMcpServer('workspace')" style="font-size: 11px; padding: 4px 10px;">
									+ Add MCP Server(Http)
								</button>
								<select id="mcpWorkspaceTemplateSelector" onchange="addMcpFromTemplate('workspace')" style="font-size: 11px; padding: 4px 10px; background: var(--vscode-dropdown-background); color: var(--vscode-dropdown-foreground); border: 1px solid var(--vscode-dropdown-border); border-radius: 4px;">
									<option value="">Add from template...</option>
									<option value="sequential-thinking">Sequential Thinking</option>
									<option value="context7">Context7</option>
									<option value="playwright">Playwright</option>
									<option value="shadcn">shadcn/ui</option>
									<option value="grok-assistant">Grok Assistant</option>
									<option value="gemini-assistant">Gemini Assistant</option>
								</select>
							</div>
						</div>

						<!-- Keep original mcpServersList for compatibility, but hidden -->
						<div id="mcpServersList" style="display: none;">
							<!-- For backward compatibility -->
						</div>
						<div style="margin-top: 12px; padding: 8px; background: rgba(255, 255, 255, 0.05); border-radius: 4px;">
							<p style="font-size: 11px; color: var(--vscode-descriptionForeground); margin: 0;">
								📘 <strong>Quick Start:</strong> Select a template above or manually add your MCP server. 
								Learn more about available MCP servers at 
								<a href="https://github.com/modelcontextprotocol/servers" style="color: var(--vscode-textLink-foreground);">MCP Servers Repository</a>
							</p>
							<p style="font-size: 11px; color: var(--vscode-descriptionForeground); margin: 8px 0 0 0;">
								💡 <strong>How it works:</strong> MCP servers extend Claude's capabilities. For example, add the SQLite server to query databases, or the filesystem server to access files outside the workspace.
							</p>
						</div>
					</div>
				</div>

				<h3 style="margin-top: 24px; margin-bottom: 16px; font-size: 14px; font-weight: 600;">🦾 AI Assistant</h3>
				<div>
					<p style="font-size: 11px; color: var(--vscode-descriptionForeground); margin: 0;">
						Securely manage your AI integration keys. When enabled, keys will be automatically injected into the corresponding MCP servers.
					</p>
				</div>
				<div class="settings-group">
					<!-- Gemini Sub-section -->
					<div class="tool-item">
						<input type="checkbox" id="gemini-enabled" onchange="toggleGeminiOptions()">
						<label for="gemini-enabled" style="font-weight: 600;">Gemini</label>
					</div>
					<div id="geminiOptions" style="margin-left: 24px; margin-top: 12px; display: none;">
						<!-- Primary auth mode radio: API Key vs Vertex AI -->
						<div style="margin-bottom: 12px;">
							<label style="display: inline-flex; align-items: center; margin-right: 16px; font-size: 12px; cursor: pointer;">
								<input type="radio" name="gemini-auth-mode" value="api-key" checked onchange="switchGeminiAuthMode('api-key')" style="margin-right: 4px;">
								API Key (AI Studio)
							</label>
							<label style="display: inline-flex; align-items: center; font-size: 12px; cursor: pointer;">
								<input type="radio" name="gemini-auth-mode" value="vertex" onchange="switchGeminiAuthMode('vertex')" style="margin-right: 4px;">
								Vertex AI (GCP Project)
							</label>
						</div>

						<!-- Option A: API Key (AI Studio) -->
						<div id="gemini-apikey-panel" style="margin-bottom: 8px;">
							<div style="display: flex; align-items: center; gap: 4px;">
								<input type="password" id="gemini-api-key" placeholder="AIza..."
									style="flex: 1; padding: 6px 8px; font-size: 12px; background: var(--vscode-input-background); color: var(--vscode-input-foreground); border: 1px solid var(--vscode-input-border); border-radius: 4px;"
									onchange="updateGeminiApiKey()">
								<button onclick="deleteGeminiApiKey()" title="Delete saved key"
									style="padding: 4px 8px; font-size: 12px; background: transparent; color: var(--vscode-errorForeground); border: 1px solid var(--vscode-input-border); border-radius: 4px; cursor: pointer;">✕</button>
							</div>
							<p style="font-size: 11px; color: var(--vscode-descriptionForeground); margin: 4px 0 0 0;">
								🔒 Stored in VS Code SecretStorage.
								💡 Get your key from <a href="https://aistudio.google.com/apikey" style="color: var(--vscode-textLink-foreground);">Google AI Studio</a>
							</p>
						</div>

						<!-- Option B: Vertex AI (GCP Project) — contains sub-mode radio -->
						<div id="gemini-vertex-panel" style="margin-bottom: 8px; margin-top: 4px; margin-left: 20px; padding-left: 12px; border-left: 2px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.3)); display: none;">
							<!-- Sub-mode radio: Import JSON vs ADC -->
							<div style="margin-bottom: 10px;">
								<label style="display: inline-flex; align-items: center; margin-right: 16px; font-size: 12px; cursor: pointer;">
									<input type="radio" name="gemini-vertex-sub-mode" value="vertex-json" checked onchange="switchVertexSubMode('vertex-json')" style="margin-right: 4px;">
									Import JSON Key File
								</label>
								<label style="display: inline-flex; align-items: center; font-size: 12px; cursor: pointer;">
									<input type="radio" name="gemini-vertex-sub-mode" value="adc" onchange="switchVertexSubMode('adc')" style="margin-right: 4px;">
									Use ADC (gcloud auth)
								</label>
							</div>

							<!-- Sub-panel: Import JSON -->
							<div id="gemini-vertex-json-panel" style="margin-bottom: 8px;">
								<div style="display: flex; align-items: center; gap: 8px;">
									<button onclick="importVertexCredentials()"
										style="padding: 4px 12px; font-size: 12px; background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); border: none; border-radius: 4px; cursor: pointer;">
										📁 Import JSON Key File
									</button>
									<span id="vertex-status" style="font-size: 11px; color: var(--vscode-descriptionForeground);">— Not imported</span>
									<button id="vertex-delete-btn" onclick="deleteVertexCredentials()" title="Delete imported credentials"
										style="padding: 4px 8px; font-size: 12px; background: transparent; color: var(--vscode-errorForeground); border: 1px solid var(--vscode-input-border); border-radius: 4px; cursor: pointer; display: none;">✕</button>
								</div>
								<p style="font-size: 11px; color: var(--vscode-descriptionForeground); margin: 4px 0 0 0;">
									🔒 JSON content stored in VS Code SecretStorage.
									💡 Export from <a href="https://console.cloud.google.com/iam-admin/serviceaccounts" style="color: var(--vscode-textLink-foreground);">Google Cloud Console</a>: IAM → Service Accounts → Keys → Add Key → JSON
								</p>
							</div>

							<!-- Sub-panel: ADC -->
							<div id="gemini-adc-panel" style="margin-bottom: 8px; display: none;">
								<label for="gemini-adc-project" style="display: block; font-size: 12px; margin-bottom: 4px;">GCP Project ID</label>
								<input type="text" id="gemini-adc-project" placeholder="my-project-123"
									style="width: 100%; box-sizing: border-box; padding: 6px 8px; font-size: 12px; background: var(--vscode-input-background); color: var(--vscode-input-foreground); border: 1px solid var(--vscode-input-border); border-radius: 4px;"
									onchange="updateVertexProjectFromInput('gemini-adc-project')">
								<p style="font-size: 11px; color: var(--vscode-descriptionForeground); margin: 4px 0 0 0;">
									💡 ADC mode: no credentials stored. Run <code>gcloud auth application-default login</code> in your terminal first.
								</p>
							</div>
						</div>
					</div>

					<!-- Grok Sub-section -->
					<div class="tool-item" style="margin-top: 12px;">
						<input type="checkbox" id="grok-enabled" onchange="toggleGrokOptions()">
						<label for="grok-enabled" style="font-weight: 600;">Grok</label>
					</div>
					<div id="grokOptions" style="margin-left: 24px; margin-top: 12px; display: none;">
						<div style="margin-bottom: 8px;">
							<label for="grok-api-key" style="display: block; font-size: 12px; margin-bottom: 4px;">Grok API Key</label>
							<div style="display: flex; align-items: center; gap: 4px;">
								<input type="password" id="grok-api-key" placeholder="xai-..."
									style="flex: 1; padding: 6px 8px; font-size: 12px; background: var(--vscode-input-background); color: var(--vscode-input-foreground); border: 1px solid var(--vscode-input-border); border-radius: 4px;"
									onchange="updateGrokApiKey()">
								<button onclick="deleteGrokApiKey()" title="Delete saved key"
									style="padding: 4px 8px; font-size: 12px; background: transparent; color: var(--vscode-errorForeground); border: 1px solid var(--vscode-input-border); border-radius: 4px; cursor: pointer;">✕</button>
							</div>
							<p style="font-size: 11px; color: var(--vscode-descriptionForeground); margin: 4px 0 0 0;">
								🔒 Stored in VS Code SecretStorage.
								💡 Get your key from <a href="https://console.x.ai/" style="color: var(--vscode-textLink-foreground);">console.x.ai</a>
							</p>
						</div>
					</div>

					<!-- Codex Sub-section (prompt only: Claude calls the local codex CLI via Bash) -->
					<div class="tool-item" style="margin-top: 12px;">
						<input type="checkbox" id="codex-enabled" onchange="toggleCodexIntegration()">
						<label for="codex-enabled" style="font-weight: 600;">Codex</label>
					</div>
					<div id="codexOptions" style="margin-left: 24px; margin-top: 8px; display: none;">
						<p id="codex-status" style="font-size: 11px; margin: 0 0 4px 0;"></p>
						<p style="font-size: 11px; color: var(--vscode-descriptionForeground); margin: 0;">
							💡 Claude can hand tasks to OpenAI Codex via <code>codex exec</code> (read-only unless you ask it to edit files).
							Just ask, e.g. "have Codex review this change".
						</p>
					</div>

					<!-- Antigravity CLI (agy) -->
					<div class="settings-subsection agy-settings-subsection">
						<div style="font-weight: 600; font-size: 12px;"><span class="engine-badge">✦</span>Antigravity CLI</div>
						<p id="agy-detect-status" style="font-size: 11px; color: var(--vscode-descriptionForeground); margin: 4px 0 8px 0;"></p>
						<div style="margin-bottom: 8px;">
							<label for="agy-executable-path" style="display: block; font-size: 11px; margin-bottom: 3px;">Executable path (leave empty to auto-detect)</label>
							<input type="text" id="agy-executable-path" placeholder="e.g. ~/.gemini/bin/agy.exe" style="width: 100%; padding: 5px 8px; font-size: 12px; background: var(--vscode-input-background); color: var(--vscode-input-foreground); border: 1px solid var(--vscode-input-border); border-radius: 4px;" onchange="updateAgySetting('agy.executablePath', this.value)">
						</div>
						<div style="margin-bottom: 8px;">
							<label for="agy-permission-mode" style="display: block; font-size: 11px; margin-bottom: 3px;">Permission mode</label>
							<select id="agy-permission-mode" style="width: 100%; padding: 5px 8px; font-size: 12px; background: var(--vscode-input-background); color: var(--vscode-input-foreground); border: 1px solid var(--vscode-input-border); border-radius: 4px;" onchange="updateAgySetting('agy.permissionMode', this.value)">
								<option value="skip">Auto-approve all tools (--dangerously-skip-permissions)</option>
								<option value="settings">Follow ~/.gemini/antigravity-cli/settings.json rules (--mode accept-edits)</option>
							</select>
						</div>
						<div style="margin-bottom: 8px;">
							<label style="font-size: 11px; display: inline-flex; align-items: center; gap: 6px; cursor: pointer;">
								<input type="checkbox" id="agy-suppress-flash" onchange="updateAgySetting('agy.suppressAutoUpdateFlash', this.checked)">
								Suppress Windows console flash from agy auto-update
							</label>
						</div>
						<div style="margin-bottom: 4px;">
							<label style="font-size: 11px; display: inline-flex; align-items: center; gap: 6px; cursor: pointer;">
								<input type="checkbox" id="agy-share-skills-settings" onchange="updateAgySetting('agy.shareClaudeSkills', this.checked)">
								Share Claude Code skills with Antigravity
							</label>
						</div>
						<div style="margin-bottom: 4px;">
							<label style="font-size: 11px; display: inline-flex; align-items: center; gap: 6px; cursor: pointer;">
								<input type="checkbox" id="agy-share-mcp" onchange="updateAgySetting('agy.sharePluginMcp', this.checked)">
								Share plugin MCP servers with Antigravity
							</label>
							<p id="agy-share-mcp-hint" style="font-size: 11px; color: var(--vscode-descriptionForeground); margin: 2px 0 0 22px;"></p>
						</div>
						<div style="margin-bottom: 4px;">
							<label style="font-size: 11px; display: inline-flex; align-items: center; gap: 6px; cursor: pointer;">
								<input type="checkbox" id="agy-share-memory" onchange="updateAgySetting('agy.shareClaudeMemory', this.checked)">
								Share Claude Code project memory (MEMORY.md) with Antigravity
							</label>
						</div>
						<div style="margin-bottom: 6px;">
							<label style="font-size: 11px; display: inline-flex; align-items: center; gap: 6px; cursor: pointer;">
								<input type="checkbox" id="agy-auto-agents-md" onchange="updateAgySetting('agy.autoManageAgentsMd', this.checked)">
								Auto-manage Antigravity runtime rules (AGENTS.md / GEMINI.md)
							</label>
						</div>
						<p style="font-size: 11px; color: var(--vscode-descriptionForeground); margin: 0 0 8px 0;">
							💡 Skills &amp; MCP switches edit <code>~/.gemini/config/</code> (also read by terminal <code>agy</code> and Antigravity IDE; MCP keys stay out of disk). Project memory sharing injects your workspace's Claude <code>MEMORY.md</code> hot index without modifying global config, and auto-managed runtime rules use <code>GEMINI.md</code> whenever <code>CLAUDE.md</code> imports <code>@AGENTS.md</code>.
						</p>
						<button type="button" class="btn outlined" onclick="refreshAgyModels()" style="font-size: 11px; padding: 3px 10px;">Re-detect</button>
					</div>
				</div>

				<h3 style="margin-top: 24px; margin-bottom: 16px; font-size: 14px; font-weight: 600;">API Configuration</h3>
				<div>
					<p style="font-size: 11px; color: var(--vscode-descriptionForeground); margin: 0;">
						Configure custom API endpoint for Claude. Useful for third-party API services or enterprise deployments.
					</p>
				</div>
				<div class="settings-group">
					<div class="tool-item">
						<input type="checkbox" id="api-useCustomAPI" onchange="toggleApiOptions()">
						<label for="api-useCustomAPI">Use Custom API Endpoint</label>
					</div>
					
					<div id="apiOptions" style="margin-left: 24px; margin-top: 12px; display: none;">
						<div style="margin-bottom: 12px;">
							<label for="api-key" style="display: block; font-size: 12px; margin-bottom: 4px;">API Key</label>
							<div style="display: flex; gap: 6px; align-items: center;">
								<input type="password" id="api-key" placeholder="sk-ant-xxxxxxxxxx" style="flex: 1; min-width: 0; padding: 6px 8px; font-size: 12px; background: var(--vscode-input-background); color: var(--vscode-input-foreground); border: 1px solid var(--vscode-input-border); border-radius: 4px;" onchange="updateSettings(); updateApiKeyPreview();">
								<button type="button" id="api-key-toggle" onclick="toggleApiKeyVisibility()" title="Show/Hide API Key" style="flex: none; padding: 6px 8px; font-size: 12px; background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); border: 1px solid var(--vscode-input-border); border-radius: 4px; cursor: pointer;">👁</button>
								<button type="button" onclick="clearApiKey()" title="Clear API Key" style="flex: none; padding: 6px 8px; font-size: 12px; background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); border: 1px solid var(--vscode-input-border); border-radius: 4px; cursor: pointer;">Clear</button>
							</div>
							<div id="api-key-preview" style="font-size: 11px; color: var(--vscode-descriptionForeground); margin-top: 4px;"></div>
						</div>
						<div style="margin-bottom: 12px;">
							<label for="api-baseUrl" style="display: block; font-size: 12px; margin-bottom: 4px;">Base URL</label>
							<input type="text" id="api-baseUrl" placeholder="https://v3.codesome.cn" value="https://api.anthropic.com" style="width: 100%; padding: 6px 8px; font-size: 12px; background: var(--vscode-input-background); color: var(--vscode-input-foreground); border: 1px solid var(--vscode-input-border); border-radius: 4px;" onchange="updateSettings()">
						</div>
						<div style="margin-bottom: 12px;">
							<label for="api-cliCommand" style="display: block; font-size: 12px; margin-bottom: 4px;">CLI Command Name</label>
							<input type="text" id="api-cliCommand" placeholder="claude" value="claude" style="width: 100%; padding: 6px 8px; font-size: 12px; background: var(--vscode-input-background); color: var(--vscode-input-foreground); border: 1px solid var(--vscode-input-border); border-radius: 4px;" onchange="updateSettings()">
						</div>
						<div style="padding: 8px; background: rgba(255, 255, 255, 0.05); border-radius: 4px;">
							<p style="font-size: 11px; color: var(--vscode-descriptionForeground); margin: 0;">
								🔒 Your API key will be stored securely in VS Code settings.
							</p>
							<p style="font-size: 11px; color: var(--vscode-descriptionForeground); margin: 4px 0 0 0;">
								💡 If using a mirror service, set CLI Command Name accordingly (e.g., 'xxxxclaude')
							</p>
						</div>
					</div>
				</div>

				<h3 style="margin-top: 24px; margin-bottom: 16px; font-size: 14px; font-weight: 600;">Custom Slash Commands</h3>
				<div>
					<p style="font-size: 11px; color: var(--vscode-descriptionForeground); margin: 0;">
						Add your own custom slash commands that will appear in the commands modal. Define shortcuts for frequently used terminal commands.
					</p>
				</div>
				<div class="settings-group">
					<div style="margin-top: 12px;">
						<button class="mcp-template-btn" onclick="showCustomCommandsModal()" style="margin-bottom: 8px;">
							Manage Custom Commands
						</button>
					</div>
					<div id="custom-commands-list" style="margin-top: 12px; display: none;">
						<!-- Custom commands will be listed here -->
					</div>
				</div>
				
			</div>
		</div>
	</div>

	<!-- Model selector modal -->
	<div id="modelModal" class="tools-modal" style="display: none;">
		<!-- Picker + Config panel: side by side when wide enough, otherwise Config replaces the picker -->
		<div class="model-popover-group" id="modelPopoverGroup">
		<div class="tools-modal-content model-picker-card">
			<div class="tools-modal-header">
				<span>Enforce Model</span>
				<div class="model-header-actions">
					<button class="model-config-btn" id="modelConfigBtn" aria-pressed="false" onclick="toggleModelConfig()" title="Choose which models are shown and their effort level">
						<svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M9.1 1l.4 2a5 5 0 0 1 1.3.7l1.9-.7 1.1 1.9-1.5 1.3a5 5 0 0 1 0 1.6l1.5 1.3-1.1 1.9-1.9-.7a5 5 0 0 1-1.3.7l-.4 2H6.9l-.4-2a5 5 0 0 1-1.3-.7l-1.9.7-1.1-1.9 1.5-1.3a5 5 0 0 1 0-1.6L2.2 4.9l1.1-1.9 1.9.7a5 5 0 0 1 1.3-.7l.4-2h2.2zM8 5.8A2.2 2.2 0 1 0 8 10.2 2.2 2.2 0 0 0 8 5.8z"/></svg>
						Config <i class="model-config-chev">›</i>
					</button>
					<button class="tools-close-btn" onclick="hideModelModal()">✕</button>
				</div>
			</div>
			<div class="engine-switch" id="engineSwitch" role="tablist">
				<button type="button" class="engine-tab on" id="engineTabClaude" role="tab" onclick="requestEngine('claude')">Claude Code</button>
				<button type="button" class="engine-tab" id="engineTabAgy" role="tab" onclick="requestEngine('agy')">✦ Antigravity</button>
			</div>
			<div class="engine-status" id="engineStatus"></div>
			<div class="model-explanatory-text" id="modelExplanatoryText">
				This overrides your default model setting for this conversation only.
			</div>
			<div class="tools-list" id="claudeModelList">
				<div class="tool-item" data-model="claude-fable-5-2" onclick="selectModel('claude-fable-5-2')">
					<input type="radio" name="model" id="model-fable-5-2" value="claude-fable-5-2">
					<label for="model-fable-5-2">
						<div class="model-title">Fable 5.2 - Latest flagship (Mythos-class)</div>
						<div class="model-description">
							$8/$40 · hardest & longest-running tasks · 1M context · requires CLI 2.1.321+
						</div>
					</label>
				</div>
				<div class="tool-item" data-model="claude-fable-5-1" onclick="selectModel('claude-fable-5-1')">
					<input type="radio" name="model" id="model-fable-5-1" value="claude-fable-5-1">
					<label for="model-fable-5-1">
						<div class="model-title">Fable 5.1 - Previous flagship</div>
						<div class="model-description">
							$10/$50 · agentic coding & research · 1M context
						</div>
					</label>
				</div>
				<div class="tool-item" data-model="claude-fable-5" onclick="selectModel('claude-fable-5')">
					<input type="radio" name="model" id="model-fable-5" value="claude-fable-5">
					<label for="model-fable-5">
						<div class="model-title">Fable 5 - Flagship (Mythos-class)</div>
						<div class="model-description">
							Most capable model for long-horizon agentic work · 1M context
						</div>
					</label>
				</div>
				<div class="tool-item" data-model="claude-opus-5-5" onclick="selectModel('claude-opus-5-5')">
					<input type="radio" name="model" id="model-opus-5-5" value="claude-opus-5-5">
					<label for="model-opus-5-5">
						<div class="model-title">Opus 5.5 - Latest Opus flagship</div>
						<div class="model-description">
							Matches Fable 5.1 at much lower cost · 1M context · fast & concise
						</div>
					</label>
				</div>
				<div class="tool-item" data-model="claude-opus-5" onclick="selectModel('claude-opus-5')">
					<input type="radio" name="model" id="model-opus-5" value="claude-opus-5">
					<label for="model-opus-5">
						<div class="model-title">Opus 5 - Previous Opus flagship</div>
						<div class="model-description">
							$5/$25 · 1M context · requires CLI 2.1.219+
						</div>
					</label>
				</div>
				<div class="tool-item" data-model="claude-opus-4-8" onclick="selectModel('claude-opus-4-8')">
					<input type="radio" name="model" id="model-opus-4-8" value="claude-opus-4-8">
					<label for="model-opus-4-8">
						<div class="model-title">Opus 4.8 - Latest flagship model</div>
						<div class="model-description">
							Adaptive thinking, 4× better code self-check & 1M context
						</div>
					</label>
				</div>
				<div class="tool-item" data-model="claude-opus-4-7" onclick="selectModel('claude-opus-4-7')">
					<input type="radio" name="model" id="model-opus-4-7" value="claude-opus-4-7">
					<label for="model-opus-4-7">
						<div class="model-title">Opus 4.7 - Previous flagship model</div>
						<div class="model-description">
							Enhanced vision, self-verification & 1M context
						</div>
					</label>
				</div>
				<div class="tool-item" data-model="claude-opus-4-6" onclick="selectModel('claude-opus-4-6')">
					<input type="radio" name="model" id="model-opus-4-6" value="claude-opus-4-6">
					<label for="model-opus-4-6">
						<div class="model-title">Opus 4.6 - Previous flagship model</div>
						<div class="model-description">
							Adaptive Thinking & 1M context window
						</div>
					</label>
				</div>
				<div class="tool-item" data-model="claude-opus-4-5-20251101" onclick="selectModel('claude-opus-4-5-20251101')">
					<input type="radio" name="model" id="model-opus-4-5" value="claude-opus-4-5-20251101">
					<label for="model-opus-4-5">
						<div class="model-title">Opus 4.5 - Legacy flagship model</div>
						<div class="model-description">
							200K context · no effort control
						</div>
					</label>
				</div>
				<div class="tool-item" data-model="opusplan" onclick="selectModel('opusplan')">
					<input type="radio" name="model" id="model-opusplan" value="opusplan">
					<label for="model-opusplan">
						<div class="model-title">Opus Plan - Smart hybrid mode</div>
						<div class="model-description">
							Uses Opus for planning, Sonnet for code
						</div>
					</label>
				</div>
				<div class="tool-item" data-model="claude-sonnet-5-5" onclick="selectModel('claude-sonnet-5-5')">
					<input type="radio" name="model" id="model-sonnet-5-5" value="claude-sonnet-5-5">
					<label for="model-sonnet-5-5">
						<div class="model-title">Sonnet 5.5 - Latest Sonnet</div>
						<div class="model-description">
							$2/$10 · fast everyday coding & agents · 1M context · requires CLI 2.1.284+
						</div>
					</label>
				</div>
				<div class="tool-item" data-model="claude-sonnet-5" onclick="selectModel('claude-sonnet-5')">
					<input type="radio" name="model" id="model-sonnet-5" value="claude-sonnet-5">
					<label for="model-sonnet-5">
						<div class="model-title">Sonnet 5 - Previous Sonnet</div>
						<div class="model-description">
							Best for agentic coding · higher token cost (new tokenizer)
						</div>
					</label>
				</div>
				<div class="tool-item" data-model="claude-sonnet-4-6" onclick="selectModel('claude-sonnet-4-6')">
					<input type="radio" name="model" id="model-sonnet-4-6" value="claude-sonnet-4-6">
					<label for="model-sonnet-4-6">
						<div class="model-title">Sonnet 4.6 - Latest intelligent model</div>
						<div class="model-description">
							Adaptive Thinking & 1M context window
						</div>
					</label>
				</div>
				<div class="tool-item" data-model="claude-sonnet-4-5-20250929" onclick="selectModel('claude-sonnet-4-5-20250929')">
					<input type="radio" name="model" id="model-sonnet-4-5" value="claude-sonnet-4-5-20250929">
					<label for="model-sonnet-4-5">
						<div class="model-title">Sonnet 4.5 - Legacy Sonnet model</div>
						<div class="model-description">
							200K context · no effort control
						</div>
					</label>
				</div>
				<div class="tool-item" data-model="claude-haiku-5-5" onclick="selectModel('claude-haiku-5-5')">
					<input type="radio" name="model" id="model-haiku-5-5" value="claude-haiku-5-5">
					<label for="model-haiku-5-5">
						<div class="model-title">Haiku 5.5 - Fastest & cheapest</div>
						<div class="model-description">
							$0.10/$0.50 (5x above 100K prompt) · 1M context · requires CLI 2.1.293+
						</div>
					</label>
				</div>
				<div class="tool-item" data-model="claude-haiku-4-5-20251001" onclick="selectModel('claude-haiku-4-5-20251001')">
					<input type="radio" name="model" id="model-haiku-4-5" value="claude-haiku-4-5-20251001">
					<label for="model-haiku-4-5">
						<div class="model-title">Haiku 4.5 - Cost-effective model</div>
						<div class="model-description">
							Fast responses with great value for money
						</div>
					</label>
				</div>
				<div class="tool-item" data-model="default" onclick="selectModel('default')">
					<input type="radio" name="model" id="model-default" value="default">
					<label for="model-default">
						<div class="model-title">Default - User configured</div>
						<div class="model-description">
							Uses the model configured in your settings
						</div>
					</label>
				</div>
			</div>
			<div class="tools-list" id="agyModelList" style="display: none;"></div>
			<div class="model-picker-footer" id="modelPickerFooter"></div>
		</div>

		<!-- Model Config panel: per-model visibility + effort (rows rendered by renderModelConfig) -->
		<div class="tools-modal-content model-config-card" id="modelConfigPanel">
			<div class="model-config-inner">
				<div class="tools-modal-header model-config-header">
					<button class="model-config-back" onclick="closeModelConfig()" title="Back to model list">‹</button>
					<span>Model Config</span>
					<button class="tools-close-btn" onclick="closeModelConfigPanel()" title="Close config">✕</button>
				</div>
				<div class="model-config-body" id="modelConfigBody"></div>
				<div class="model-config-footer">
					<div>Changing effort mid-conversation resets the prompt cache, except on Opus 5.5 and Fable 5.1.</div>
					<div class="model-config-env-note" id="modelConfigEnvNote" style="display: none;"></div>
					<div class="model-config-footer-row">
						<span id="modelConfigCount"></span>
						<button class="model-config-link" onclick="resetModelConfig()">Reset all</button>
					</div>
				</div>
			</div>
		</div>
		</div>
	</div>

	<!-- Compute Mode Selection Modal -->
	<div id="modeModal" class="tools-modal" style="display: none;">
		<div class="tools-modal-content" style="width: 400px;">
			<div class="tools-modal-header">
				<span>Compute Mode</span>
				<button class="tools-close-btn" onclick="hideModeModal()">✕</button>
			</div>
			<div class="model-explanatory-text">
				Choose how Claude Code allocates models for background tasks
			</div>
			<div class="tools-list">
				<div class="tool-item" onclick="selectMode('auto')">
					<input type="radio" name="mode" id="mode-auto" value="auto" checked>
					<label for="mode-auto">
						<div class="model-title">Auto - Smart allocation</div>
						<div class="model-description">
							System automatically uses Haiku to save compute (Anthropic)
						</div>
					</label>
				</div>
				<div class="tool-item" onclick="selectMode('max')">
					<input type="radio" name="mode" id="mode-max" value="max">
					<label for="mode-max">
						<div class="model-title">Max - Maximum performance</div>
						<div class="model-description">
							Prevents system from auto-switching to Haiku, enforces Sonnet 5.5
						</div>
					</label>
				</div>

				<!-- Advanced settings section (always visible) -->
				<div class="advanced-settings-divider"></div>
				<div class="advanced-settings-section">
					<div class="advanced-settings-title">Advanced Settings</div>
					<div class="tool-item enhance-subagents-item">
						<input type="checkbox" id="enhance-subagents" onchange="toggleEnhanceSubagents()">
						<label for="enhance-subagents">
							<div class="model-title">Enhance Subagents</div>
							<div class="model-description">
								Use a stronger model for all subagent operations (higher cost)
							</div>
						</label>
					</div>
					<!-- Subagent model picker (only active when Enhance Subagents is checked) -->
					<div id="subagent-model-options" class="subagent-model-options" style="display: none;">
						<div class="tool-item">
							<input type="radio" name="subagent-model" id="subagent-model-opus55" value="claude-opus-5-5" onchange="selectSubagentModel('claude-opus-5-5')">
							<label for="subagent-model-opus55">
								<div class="model-title">Opus 5.5</div>
								<div class="model-description">Strongest subagents · about 2x Sonnet 5.5 cost, burns usage faster</div>
							</label>
						</div>
						<div class="tool-item">
							<input type="radio" name="subagent-model" id="subagent-model-55" value="claude-sonnet-5-5" checked onchange="selectSubagentModel('claude-sonnet-5-5')">
							<label for="subagent-model-55">
								<div class="model-title">Sonnet 5.5</div>
								<div class="model-description">Default subagent model (needs CLI 2.1.284+)</div>
							</label>
						</div>
						<div class="tool-item">
							<input type="radio" name="subagent-model" id="subagent-model-5" value="claude-sonnet-5" onchange="selectSubagentModel('claude-sonnet-5')">
							<label for="subagent-model-5">
								<div class="model-title">Sonnet 5</div>
								<div class="model-description">Previous Sonnet (needs CLI 2.1.197+)</div>
							</label>
						</div>
					</div>
				</div>
			</div>
		</div>
	</div>

	<!-- Thinking intensity modal -->
	<div id="thinkingIntensityModal" class="tools-modal" style="display: none;">
		<div class="tools-modal-content" style="width: 450px;">
			<div class="tools-modal-header">
				<span>Thinking Mode Intensity</span>
				<button class="tools-close-btn" onclick="hideThinkingIntensityModal()">✕</button>
			</div>
			<div class="thinking-modal-description">
				Configure the intensity of thinking mode. Higher levels provide more detailed reasoning but consume more tokens.
			</div>
			<div class="tools-list">
				<div class="thinking-slider-container">
					<input type="range" min="0" max="4" value="0" step="1" class="thinking-slider" id="thinkingIntensitySlider" oninput="updateThinkingIntensityDisplay(this.value)">
					<div class="slider-labels">
						<div class="slider-label active" id="thinking-label-0" onclick="setThinkingIntensityValue(0)">Think</div>
						<div class="slider-label" id="thinking-label-1" onclick="setThinkingIntensityValue(1)">Think Hard</div>
						<div class="slider-label" id="thinking-label-2" onclick="setThinkingIntensityValue(2)">Think Harder</div>
						<div class="slider-label" id="thinking-label-3" onclick="setThinkingIntensityValue(3)">Ultrathink</div>
						<div class="slider-label" id="thinking-label-4" onclick="setThinkingIntensityValue(4)">Sequential (MCP)</div>
					</div>
				</div>
				<div class="thinking-modal-actions">
					<button class="confirm-btn" onclick="confirmThinkingIntensity()">Confirm</button>
				</div>
			</div>
		</div>
	</div>

	<!-- Language selection modal -->
	<div id="languageModal" class="tools-modal" style="display: none;">
		<div class="tools-modal-content" style="width: 420px;">
			<div class="tools-modal-header">
				<span>Select Language</span>
				<button class="tools-close-btn" onclick="hideLanguageModal()">✕</button>
			</div>
			<!-- Settings area: Only communicate option -->
			<div class="language-settings-area">
				<label class="language-checkbox-wrapper" onclick="toggleOnlyCommunicate()">
					<input type="checkbox" id="onlyCommunicateCheckbox">
					<span class="language-checkmark"></span>
					<span class="language-checkbox-text">Only communicate</span>
				</label>
				<p class="language-modal-description" id="languageModalDescription">
					The language for CC to communicate & write code-comments.
				</p>
			</div>
			<div class="tools-list">
				<div class="tool-item" onclick="selectLanguage('zh')">
					<input type="radio" name="language" id="language-zh" value="zh">
					<label for="language-zh">
						<div class="language-title">中文</div>
						<div class="language-description">用中文与您交流</div>
					</label>
				</div>
				<div class="tool-item" onclick="selectLanguage('es')">
					<input type="radio" name="language" id="language-es" value="es">
					<label for="language-es">
						<div class="language-title">Español</div>
						<div class="language-description">Comunicarse en español</div>
					</label>
				</div>
				<div class="tool-item" onclick="selectLanguage('ar')">
					<input type="radio" name="language" id="language-ar" value="ar">
					<label for="language-ar">
						<div class="language-title">العربية</div>
						<div class="language-description">التواصل بالعربية</div>
					</label>
				</div>
				<div class="tool-item" onclick="selectLanguage('fr')">
					<input type="radio" name="language" id="language-fr" value="fr">
					<label for="language-fr">
						<div class="language-title">Français</div>
						<div class="language-description">Communiquer en français</div>
					</label>
				</div>
				<div class="tool-item" onclick="selectLanguage('de')">
					<input type="radio" name="language" id="language-de" value="de">
					<label for="language-de">
						<div class="language-title">Deutsch</div>
						<div class="language-description">Auf Deutsch kommunizieren</div>
					</label>
				</div>
				<div class="tool-item" onclick="selectLanguage('ja')">
					<input type="radio" name="language" id="language-ja" value="ja">
					<label for="language-ja">
						<div class="language-title">日本語</div>
						<div class="language-description">日本語で会話する</div>
					</label>
				</div>
				<div class="tool-item" onclick="selectLanguage('ko')">
					<input type="radio" name="language" id="language-ko" value="ko">
					<label for="language-ko">
						<div class="language-title">한국어</div>
						<div class="language-description">한국어로 대화하기</div>
					</label>
				</div>
			</div>
		</div>
	</div>

	<!-- Slash commands modal -->
	<div id="slashCommandsModal" class="tools-modal" style="display: none;">
		<div class="tools-modal-content">
			<div class="tools-modal-header">
				<span>Claude Code Commands</span>
				<button class="tools-close-btn" onclick="hideSlashCommandsModal()">✕</button>
			</div>
			<div class="slash-commands-info">
				<p>These commands require the Claude CLI and will open in VS Code terminal. Return here after completion.</p>
			</div>
			<div class="slash-commands-list">
			<div class="slash-command-item" onclick="executeSlashCommand('help')">
					<div class="slash-command-icon">❓</div>
					<div class="slash-command-content">
						<div class="slash-command-title">/help</div>
						<div class="slash-command-description">Get usage help</div>
					</div>
				</div>
				<div class="slash-command-item" onclick="executeSlashCommand('status')">
					<div class="slash-command-icon">📊</div>
					<div class="slash-command-content">
						<div class="slash-command-title">/status</div>
						<div class="slash-command-description">View account and system statuses</div>
					</div>
				</div>
				<div class="slash-command-item" onclick="executeSlashCommand('review')">
					<div class="slash-command-icon">👀</div>
					<div class="slash-command-content">
						<div class="slash-command-title">/review</div>
						<div class="slash-command-description">Request code review</div>
					</div>
				</div>
				<div class="slash-command-item" onclick="executeSlashCommand('ultrareview')">
					<div class="slash-command-icon">🔬</div>
					<div class="slash-command-content">
						<div class="slash-command-title">/ultrareview</div>
						<div class="slash-command-description">Deep code review with bug detection & design analysis (Opus 4.7+)</div>
					</div>
				</div>
				<div class="slash-command-item" onclick="executeSlashCommand('memory')">
					<div class="slash-command-icon">🧠</div>
					<div class="slash-command-content">
						<div class="slash-command-title">/memory</div>
						<div class="slash-command-description">Edit CLAUDE.md memory files</div>
					</div>
				</div>
				<div class="slash-command-item" onclick="executeSlashCommand('mcp')">
					<div class="slash-command-icon">🔌</div>
					<div class="slash-command-content">
						<div class="slash-command-title">/mcp</div>
						<div class="slash-command-description">Manage MCP server connections and OAuth authentication</div>
					</div>
				</div>
				<div class="slash-command-item" onclick="executeSlashCommand('config')">
					<div class="slash-command-icon">⚙️</div>
					<div class="slash-command-content">
						<div class="slash-command-title">/config</div>
						<div class="slash-command-description">View/modify configuration</div>
					</div>
				</div>
				<div class="slash-command-item" onclick="executeSlashCommand('cost')">
					<div class="slash-command-icon">💰</div>
					<div class="slash-command-content">
						<div class="slash-command-title">/cost</div>
						<div class="slash-command-description">Show token usage statistics</div>
					</div>
				</div>
				<div class="slash-command-item" onclick="executeSlashCommand('doctor')">
					<div class="slash-command-icon">🩺</div>
					<div class="slash-command-content">
						<div class="slash-command-title">/doctor</div>
						<div class="slash-command-description">Checks the health of your Claude Code installation</div>
					</div>
				</div>
				<div class="slash-command-item" onclick="executeSlashCommand('bug')">
					<div class="slash-command-icon">🐛</div>
					<div class="slash-command-content">
						<div class="slash-command-title">/bug</div>
						<div class="slash-command-description">Report bugs (sends conversation to Anthropic)</div>
					</div>
				</div>
				<div class="slash-command-item" onclick="executeSlashCommand('login')">
					<div class="slash-command-icon">🔑</div>
					<div class="slash-command-content">
						<div class="slash-command-title">/login</div>
						<div class="slash-command-description">Switch Anthropic accounts</div>
					</div>
				</div>
				<div class="slash-command-item" onclick="executeSlashCommand('logout')">
					<div class="slash-command-icon">🚪</div>
					<div class="slash-command-content">
						<div class="slash-command-title">/logout</div>
						<div class="slash-command-description">Sign out from your Anthropic account</div>
					</div>
				</div>
				<div class="slash-command-item" onclick="executeSlashCommand('terminal-setup')">
					<div class="slash-command-icon">⌨️</div>
					<div class="slash-command-content">
						<div class="slash-command-title">/terminal-setup</div>
						<div class="slash-command-description">Install Shift+Enter key binding for newlines</div>
					</div>
				</div>
				<div class="slash-command-item" onclick="executeSlashCommand('vim')">
					<div class="slash-command-icon">📝</div>
					<div class="slash-command-content">
						<div class="slash-command-title">/vim</div>
						<div class="slash-command-description">Enter vim mode for alternating insert and command modes</div>
					</div>
				</div>
				
				<!-- Custom Commands Section -->
				<div id="customCommandsSection" style="display: none;">
					<div style="padding: 10px 15px; border-top: 1px solid var(--vscode-panel-border); margin-top: 10px;">
						<div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
							<span style="font-size: 12px; font-weight: 600; color: var(--vscode-foreground);">Your Custom Commands</span>
							<button class="manage-btn" onclick="hideSlashCommandsModal(); showCustomCommandsModal();" style="font-size: 11px; padding: 2px 8px;">Manage</button>
						</div>
						<div id="customCommandsList">
							<!-- Custom commands will be dynamically added here -->
						</div>
					</div>
				</div>
				
				<div class="slash-command-item custom-command-item">
					<div class="slash-command-icon">⚡</div>
					<div class="slash-command-content">
						<div class="slash-command-title">Custom Command</div>
						<div class="slash-command-description">
							<div class="custom-command-input-container">
								<span class="command-prefix">/</span>
								<input type="text" 
									   class="custom-command-input" 
									   id="customCommandInput"
									   placeholder="enter-command" 
									   onkeydown="handleCustomCommandKeydown(event)"
									   onclick="event.stopPropagation()">
							</div>
						</div>
					</div>
				</div>
			</div>
		</div>
	</div>


	<!-- Custom Commands Management Modal -->
	<div id="customCommandsModal" class="tools-modal" style="display: none;">
		<div class="tools-modal-content" style="width: 600px; max-height: 80vh;">
			<div class="tools-modal-header">
				<span>Manage Custom Commands</span>
				<button class="tools-close-btn" onclick="hideCustomCommandsModal()">✕</button>
			</div>
			<div style="padding: 20px;">
				<p style="font-size: 12px; color: var(--vscode-descriptionForeground); margin-bottom: 16px;">
					Create custom slash commands for frequently used terminal commands. These will appear in the slash commands menu.
				</p>
				
				<!-- Add/Edit Command Form -->
				<div style="background: var(--vscode-editor-background); border: 1px solid var(--vscode-panel-border); border-radius: 4px; padding: 16px; margin-bottom: 16px;">
					<h4 style="margin: 0 0 12px 0; font-size: 13px;">Add New Command</h4>
					<input type="hidden" id="commandId" value="">
					<div style="margin-bottom: 12px;">
						<label style="display: block; font-size: 11px; margin-bottom: 4px;">Command Name (without /)</label>
						<input type="text" id="commandName" placeholder="e.g., test" style="width: 100%; padding: 6px; background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border); color: var(--vscode-input-foreground); border-radius: 2px;">
					</div>
					<div style="margin-bottom: 12px;">
						<label style="display: block; font-size: 11px; margin-bottom: 4px;">Description</label>
						<input type="text" id="commandDescription" placeholder="e.g., Run test suite" style="width: 100%; padding: 6px; background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border); color: var(--vscode-input-foreground); border-radius: 2px;">
					</div>
					<div style="margin-bottom: 12px;">
						<label style="display: block; font-size: 11px; margin-bottom: 4px;">Command to Execute</label>
						<input type="text" id="commandValue" placeholder="e.g., npm test" style="width: 100%; padding: 6px; background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border); color: var(--vscode-input-foreground); border-radius: 2px;">
					</div>
					<div style="margin-bottom: 12px;">
						<label style="display: block; font-size: 11px; margin-bottom: 4px;">Icon (Emoji, optional)</label>
						<input type="text" id="commandIcon" placeholder="e.g., 🧪" maxlength="2" style="width: 60px; padding: 6px; background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border); color: var(--vscode-input-foreground); border-radius: 2px;">
					</div>
					<div style="display: flex; gap: 8px;">
						<button onclick="saveCustomCommand()" style="padding: 6px 12px; background: var(--vscode-button-background); color: var(--vscode-button-foreground); border: none; border-radius: 2px; cursor: pointer;">Save Command</button>
						<button onclick="clearCommandForm()" style="padding: 6px 12px; background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); border: none; border-radius: 2px; cursor: pointer;">Clear</button>
					</div>
				</div>
				
				<!-- Existing Commands List -->
				<div>
					<h4 style="margin: 16px 0 12px 0; font-size: 13px;">Existing Commands</h4>
					<div id="existingCommandsList" style="max-height: 300px; overflow-y: auto;">
						<!-- Commands will be listed here -->
					</div>
				</div>
			</div>
		</div>
	</div>

	<!-- Hooks management modal -->
	<div id="hooksModal" class="tools-modal" style="display: none;">
		<div class="tools-modal-content hooks-modal-content">
			<div class="tools-modal-header">
				<span>Hooks Management</span>
				<div style="display: flex; gap: 8px; align-items: center;">
					<button class="btn outlined" id="hook-templates-btn"
							onclick="showHookTemplates()"
							title="Quick templates"
							style="font-size: 11px; padding: 2px 8px;">
						Templates
					</button>
					<button class="btn outlined" id="refresh-hooks-btn"
							onclick="handleRefreshHooks()"
							title="Refresh hook list"
							style="font-size: 11px; padding: 2px 8px;">
						Refresh
					</button>
					<button class="tools-close-btn" onclick="hideHooksModal()">x</button>
				</div>
			</div>

			<!-- Templates dropdown (hidden by default) -->
			<div id="hookTemplatesContainer" style="display: none; padding: 8px 12px; border-bottom: 1px solid var(--vscode-panel-border);">
				<div style="display: flex; align-items: center; gap: 8px; margin-bottom: 6px;">
					<span style="font-size: 11px; opacity: 0.7;">Apply to:</span>
					<select id="hookTemplateScopeSelect" style="padding: 3px 8px; font-size: 12px; background: var(--vscode-dropdown-background); color: var(--vscode-dropdown-foreground); border: 1px solid var(--vscode-dropdown-border); border-radius: 3px;">
						<option value="project" style="background: var(--vscode-dropdown-background); color: var(--vscode-dropdown-foreground);">Project</option>
						<option value="global" style="background: var(--vscode-dropdown-background); color: var(--vscode-dropdown-foreground);">Global</option>
					</select>
				</div>
				<div id="hookTemplatesList" style="display: flex; flex-direction: column; gap: 4px;">
					<!-- Templates will be dynamically populated -->
				</div>
			</div>

			<div class="hooks-status" id="hooks-status">
				Loading hooks...
			</div>
			<div id="hooksList" class="skills-list">
				<!-- Hooks will be dynamically populated -->
			</div>
		</div>
	</div>
  `;
}

/**
 * Generate HTML for HTTP/SSE MCP server configuration form
 * @returns HTML string
 */
export function getHttpMcpServerFormHtml(): string {
	return `
		<div class="mcp-server-form http-form" style="padding: 12px; background: var(--vscode-editor-background);">
			<!-- Server type indicator -->
			<div style="margin-bottom: 12px; color: var(--vscode-descriptionForeground); font-size: 11px;">
				HTTP/SSE Server
			</div>

			<!-- Server Name -->
			<div class="form-group" style="margin-bottom: 12px;">
				<label style="display: block; margin-bottom: 4px; font-size: 12px;">Server Name *</label>
				<input type="text"
					   class="mcp-server-name"
					   placeholder="e.g., my-http-server"
					   style="width: 100%; padding: 4px 8px; font-size: 12px;
							  background: var(--vscode-input-background);
							  color: var(--vscode-input-foreground);
							  border: 1px solid var(--vscode-input-border);
							  border-radius: 2px;">
			</div>

			<!-- Transport Type -->
			<div class="form-group" style="margin-bottom: 12px;">
				<label style="display: block; margin-bottom: 4px; font-size: 12px;">Transport Type *</label>
				<div style="display: flex; gap: 16px;">
					<label style="font-size: 12px; cursor: pointer;">
						<input type="radio" name="transport-type" value="http" checked> HTTP
					</label>
					<label style="font-size: 12px; cursor: pointer;">
						<input type="radio" name="transport-type" value="sse"> SSE
					</label>
				</div>
			</div>

			<!-- Server URL -->
			<div class="form-group" style="margin-bottom: 12px;">
				<label style="display: block; margin-bottom: 4px; font-size: 12px;">Server URL *</label>
				<input type="url"
					   class="mcp-server-url"
					   placeholder="http://example.com:3000/mcp"
					   style="width: 100%; padding: 4px 8px; font-size: 12px;
							  background: var(--vscode-input-background);
							  color: var(--vscode-input-foreground);
							  border: 1px solid var(--vscode-input-border);
							  border-radius: 2px;">
			</div>

			<!-- Headers -->
			<div class="form-group" style="margin-bottom: 12px;">
				<label style="display: block; margin-bottom: 4px; font-size: 12px;">HTTP Headers (Optional)</label>
				<div class="headers-container" style="background: var(--vscode-input-background);
													  border: 1px solid var(--vscode-input-border);
													  border-radius: 2px; padding: 8px; min-height: 40px;
													  max-height: 200px; overflow-y: auto;">
					<!-- Headers will be dynamically added here -->
				</div>
				<button class="btn outlined add-header-btn"
						style="font-size: 11px; padding: 2px 8px; margin-top: 8px;">
					+ Add Header
				</button>
			</div>

			<!-- Security warning -->
			<div style="margin-top: 12px; padding: 8px;
						background: var(--vscode-inputValidation-warningBackground);
						border-left: 3px solid var(--vscode-inputValidation-warningBorder);
						font-size: 11px; color: var(--vscode-inputValidation-warningForeground);">
				⚠️ Warning: Sensitive information (e.g., Authorization tokens) will be saved in your local settings.json file. Please keep it secure.
			</div>
		</div>
	`;
}