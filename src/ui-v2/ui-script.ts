/**
 * This file contains the complete JavaScript code extracted from the UI system.
 * The script is exported as a string constant for use in the HTML template.
 */

export const uiScript = `
		const vscode = acquireVsCodeApi();
		const messagesDiv = document.getElementById('messages');
		const messageInput = document.getElementById('messageInput');
		const sendBtn = document.getElementById('sendBtn');
		const statusDiv = document.getElementById('status');
		const statusTextDiv = document.getElementById('statusText');
		const filePickerModal = document.getElementById('filePickerModal');
		const fileSearchInput = document.getElementById('fileSearchInput');
		const fileList = document.getElementById('fileList');
		const imageBtn = document.getElementById('imageBtn');

		let isProcessRunning = false;
		let filteredFiles = [];
		let selectedFileIndex = -1;
		let fileSearchRequestId = 0;
		let fileSearchDebounceTimer = null;
		let savedCursorPos = 0; // Saved cursor position when file picker opens
		let planModeEnabled = false;
		let thinkingModeEnabled = false;
		let languageModeEnabled = false;
		let selectedLanguage = null;
		let onlyCommunicateEnabled = false;  // Communicate only mode: code comments remain in English
		let currentMode = 'auto'; // Current compute mode

		// Undo/Redo history management
		let inputHistory = [''];
		let historyPosition = 0;
		let isUpdatingFromHistory = false;

		// Scroll control: auto-scroll is disabled when the user scrolls up,
		// and re-enabled when they scroll back near the bottom.
		// Works cross-platform (Windows visible scrollbar, macOS overlay scrollbar,
		// mouse wheel, trackpad, keyboard — all trigger the scroll event).
		let autoScrollEnabled = true;
		let isProgrammaticScroll = false;
		const SCROLL_BOTTOM_THRESHOLD = 50; // px from bottom to re-enable auto-scroll

		// Compact state flag: used to determine whether to show compacting message when sessionCleared
		let isCompacting = false;

		/**
		 * Smart scroll to bottom — only scrolls when user hasn't scrolled up
		 */
		function scrollToBottom() {
			if (autoScrollEnabled) {
				isProgrammaticScroll = true;
				messagesDiv.scrollTop = messagesDiv.scrollHeight;
				requestAnimationFrame(() => { isProgrammaticScroll = false; });
			}
		}

		/**
		 * Initialize scroll-pinning behavior via the scroll event.
		 * If the user scrolls up (away from the bottom), auto-scroll is paused.
		 * When they scroll back to within SCROLL_BOTTOM_THRESHOLD of the bottom,
		 * auto-scroll resumes.
		 */
		function initScrollbarInteraction() {
			messagesDiv.addEventListener('scroll', () => {
				if (isProgrammaticScroll) return;
				const distanceFromBottom = messagesDiv.scrollHeight - messagesDiv.scrollTop - messagesDiv.clientHeight;
				autoScrollEnabled = distanceFromBottom < SCROLL_BOTTOM_THRESHOLD;
			});
		}
		
		// Store image path to webview URI mapping
		const imagePathMap = new Map();

		// Show compacting message (with yellow progress bar animation)
		function showCompactingMessage(text) {
			console.log('[Compact] showCompactingMessage called with:', text);
			// If compacting message already exists, remove it first
			hideCompactingMessage();

			const compactingDiv = document.createElement('div');
			compactingDiv.id = 'compacting-message';
			compactingDiv.className = 'message system compacting-message';
			compactingDiv.innerHTML = \`
				<div class="compacting-content">
					<span class="compacting-icon">⚡</span>
					<span class="compacting-text">\${text}</span>
				</div>
				<div class="compacting-progress-bar"></div>
			\`;
			messagesDiv.appendChild(compactingDiv);
			console.log('[Compact] Compacting message added to DOM, messagesDiv children:', messagesDiv.children.length);
			scrollToBottom();
		}

		// Hide compacting message
		function hideCompactingMessage() {
			console.log('[Compact] hideCompactingMessage called');
			const compactingDiv = document.getElementById('compacting-message');
			if (compactingDiv) {
				console.log('[Compact] Removing compacting message from DOM');
				compactingDiv.remove();
			} else {
				console.log('[Compact] No compacting message found to remove');
			}
		}

		// HTML escape function - uses string replacement for performance
		function escapeHtml(text) {
			if (!text) return '';
			return String(text)
				.replace(/&/g, '&amp;')
				.replace(/</g, '&lt;')
				.replace(/>/g, '&gt;')
				.replace(/"/g, '&quot;')
				.replace(/'/g, '&#039;');
		}

		// Generic modal open/close helpers
		function openModal(modalId) {
			const m = document.getElementById(modalId);
			if (m) m.style.display = 'flex';
		}
		function closeModal(modalId) {
			const m = document.getElementById(modalId);
			if (m) m.style.display = 'none';
		}

		// Escape string for safe insertion into onclick attribute JS string (single-quoted)
		function escapeForOnclick(str) {
			const jsEscaped = str.replace(/\\\\/g, '\\\\\\\\').replace(/'/g, "\\\\'");
			return escapeHtml(jsEscaped);
		}

		function addMessage(content, type = 'claude', bubbleEngine) {
			// bubbleEngine: engine that produced this message (replayed history); live bubbles use the active engine
			const msgEngine = bubbleEngine === 'agy' || bubbleEngine === 'claude' ? bubbleEngine : activeEngine;
			const messageDiv = document.createElement('div');
			messageDiv.className = \`message \${type}\`;
			// Tag assistant bubbles produced via the Antigravity engine so CSS can recolor them
			if (type === 'claude' && msgEngine === 'agy') {
				messageDiv.classList.add('agy');
			}

			// Add header for main message types (excluding system)
			if (type === 'user' || type === 'claude' || type === 'error') {
				const headerDiv = document.createElement('div');
				headerDiv.className = 'message-header';
				
				const iconDiv = document.createElement('div');
				iconDiv.className = \`message-icon \${type}\`;
				
				const labelDiv = document.createElement('div');
				labelDiv.className = 'message-label';
				
				// Set icon and label based on type
				switch(type) {
					case 'user':
						iconDiv.textContent = '🐒';  // Monkey icon for user
						labelDiv.textContent = 'You';
						break;
					case 'claude':
						// Same eye icon for every engine; Antigravity bubbles are told apart by the blue accent (.message.claude.agy)
						iconDiv.textContent = '👁️';
						if (msgEngine === 'agy' && !/^claude/i.test(currentModel)) {
							labelDiv.textContent = 'Gemini';
						} else if (msgEngine === 'agy') {
							labelDiv.textContent = 'Claude (AGY)';
						} else {
							labelDiv.textContent = 'Claude';
						}
						break;
					case 'error':
						iconDiv.textContent = '⚠️';
						labelDiv.textContent = 'Error';
						break;
				}
				
				// Add copy button
				const copyBtn = document.createElement('button');
				copyBtn.className = 'copy-btn';
				copyBtn.title = 'Copy message';
				copyBtn.onclick = () => copyMessageContent(messageDiv);
				copyBtn.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M16 1H4c-1.1 0-2 .9-2 2v14h2V3h12V1zm3 4H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm0 16H8V7h11v14z"/></svg>';
				
				headerDiv.appendChild(iconDiv);
				headerDiv.appendChild(labelDiv);
				headerDiv.appendChild(copyBtn);
				messageDiv.appendChild(headerDiv);
			}
			
			// Add content
			const contentDiv = document.createElement('div');
			contentDiv.className = 'message-content';
			
			if(type == 'user' || type === 'claude' || type === 'thinking'){
				// User messages are escaped in parseSimpleMarkdown, Claude messages may contain formatted HTML
				const processedContent = type === 'claude' ? convertFileLinksToClickable(content) : content;
				contentDiv.innerHTML = processedContent;
			} else if (type === 'system' && content.includes('class="request-stats"')) {
				// Special handling for request stats to render HTML
				contentDiv.innerHTML = content;
			} else {
				const preElement = document.createElement('pre');
				preElement.textContent = content;
				contentDiv.appendChild(preElement);
			}
			
			messageDiv.appendChild(contentDiv);
			messagesDiv.appendChild(messageDiv);
			scrollToBottom();  // Use smart scroll function
			return messageDiv;
		}


		function addToolUseMessage(data) {
			const messageDiv = document.createElement('div');
			messageDiv.className = 'message tool';
			
			// Create modern header with icon
			const headerDiv = document.createElement('div');
			headerDiv.className = 'tool-header';
			
			const iconDiv = document.createElement('div');
			iconDiv.className = 'tool-icon';
			
			const toolInfoElement = document.createElement('div');
			toolInfoElement.className = 'tool-info';
			let toolName = data.toolInfo.replace('🔧 Executing: ', '');
			
			// Get the correct icon for this tool
			const toolIcon = getToolStatusIcon(data.toolName || toolName);
			iconDiv.textContent = toolIcon;

			// Apply tool-specific gradient background color
			iconDiv.style.background = getToolGradient(data.toolName || toolName);

			// Apply tool-specific color bar gradient via CSS variable
			messageDiv.style.setProperty('--tool-bar-gradient', getToolGradient(data.toolName || toolName));

			// Replace TodoWrite with more user-friendly name
			if (toolName === 'TodoWrite') {
				toolName = 'Update Todos';
			}
			toolInfoElement.textContent = toolName;
			
			headerDiv.appendChild(iconDiv);
			headerDiv.appendChild(toolInfoElement);
			messageDiv.appendChild(headerDiv);
			
			if (data.rawInput) {
				const inputElement = document.createElement('div');
				inputElement.className = 'tool-input';
				
				const contentDiv = document.createElement('div');
				contentDiv.className = 'tool-input-content';
				
				// Handle TodoWrite specially or format raw input
				if (data.toolName === 'TodoWrite' && data.rawInput.todos) {
					let todos = data.rawInput.todos;
					// When ToolSearch hasn't loaded the schema, todos arrives as a JSON string instead of array
					if (typeof todos === 'string') {
						try { todos = JSON.parse(todos); } catch(e) { todos = null; }
					}
					let todoHtml = '<div>Todo List Update:</div>';
					if (Array.isArray(todos)) {
						for (const todo of todos) {
							const status = todo.status === 'completed' ? '✅' :
								todo.status === 'in_progress' ? '🔄' : '⏳';
							const label = todo.activeForm || todo.content || '';
							todoHtml += '<div>' + status + ' ' + escapeHtml(label) + '</div>';
						}
					}
					contentDiv.innerHTML = todoHtml;
				} else {
					// Format raw input with expandable content for long values
					// Use diff format for Edit, MultiEdit, and Write tools, regular format for others
					if (data.toolName === 'Edit') {
						contentDiv.innerHTML = formatEditToolDiff(data.rawInput);
					} else if (data.toolName === 'MultiEdit') {
						contentDiv.innerHTML = formatMultiEditToolDiff(data.rawInput);
					} else if (data.toolName === 'Write') {
						contentDiv.innerHTML = formatWriteToolDiff(data.rawInput);
					} else {
						contentDiv.innerHTML = formatToolInputUI(data.rawInput);
					}
				}
				
				inputElement.appendChild(contentDiv);
				messageDiv.appendChild(inputElement);
			} else if (data.toolInput) {
				// Fallback for pre-formatted input
				const inputElement = document.createElement('div');
				inputElement.className = 'tool-input';
				
				const labelDiv = document.createElement('div');
				labelDiv.className = 'tool-input-label';
				labelDiv.textContent = 'INPUT';
				inputElement.appendChild(labelDiv);
				
				const contentDiv = document.createElement('div');
				contentDiv.className = 'tool-input-content';
				contentDiv.textContent = data.toolInput;
				inputElement.appendChild(contentDiv);
				messageDiv.appendChild(inputElement);
			}
			
			messagesDiv.appendChild(messageDiv);
			scrollToBottom();  // Use smart scroll function
		}



		function addToolResultMessage(data) {
			// Clear tool status when result is received
			clearToolStatus();

			// Hide marked tool results
			// AskUserQuestion: CLI auto-returns error and re-displays in plain text, no need to show error
			// Read, Edit, etc.: Success results don't need to be displayed
			if (data.hidden) {
				// Don't hide MCP thinking results - we want to show them
				if (data.toolName && data.toolName.startsWith('mcp__') && data.toolName.includes('thinking')) {
					// Continue to show the result
				} else {
					// Hide AskUserQuestion errors and other hidden tools
					return;
				}
			}

			const messageDiv = document.createElement('div');
			messageDiv.className = data.isError ? 'message error' : 'message tool-result';
			
			// Create header
			const headerDiv = document.createElement('div');
			headerDiv.className = 'message-header';
			
			const iconDiv = document.createElement('div');
			iconDiv.className = data.isError ? 'message-icon error' : 'message-icon';
			iconDiv.style.background = data.isError ? 
				'linear-gradient(135deg, #e74c3c 0%, #c0392b 100%)' : 
				'linear-gradient(135deg, #1cc08c 0%, #16a974 100%)';
			iconDiv.textContent = data.isError ? '❌' : '✅';
			
			const labelDiv = document.createElement('div');
			labelDiv.className = 'message-label';
			labelDiv.textContent = data.isError ? 'Error' : 'Result';
			
			headerDiv.appendChild(iconDiv);
			headerDiv.appendChild(labelDiv);
			messageDiv.appendChild(headerDiv);
			
			// Add content
			const contentDiv = document.createElement('div');
			contentDiv.className = 'message-content';
			
			// Check if it's a tool result and truncate appropriately
			let content = data.content;
			
			// Special handling for MCP thinking tools - render as Markdown
			if (data.toolName && data.toolName.startsWith('mcp__') && data.toolName.includes('thinking')) {
				// Escape HTML first to prevent XSS, then render Markdown formatting
				contentDiv.innerHTML = parseSimpleMarkdown(escapeHtml(content), imagePathMap);
			} else if (content.length > 200 && !data.isError) {
				const truncateAt = 197;
				const truncated = content.substring(0, truncateAt);
				const resultId = 'result_' + Math.random().toString(36).substr(2, 9);
				
				const preElement = document.createElement('pre');
				preElement.innerHTML = '<span id="' + resultId + '_visible">' + escapeHtml(truncated) + '</span>' +
									   '<span id="' + resultId + '_ellipsis">...</span>' +
									   '<span id="' + resultId + '_hidden" style="display: none;">' + escapeHtml(content.substring(truncateAt)) + '</span>';
				contentDiv.appendChild(preElement);
				
				// Add expand button container
				const expandContainer = document.createElement('div');
				expandContainer.className = 'diff-expand-container';
				const expandButton = document.createElement('button');
				expandButton.className = 'diff-expand-btn';
				expandButton.textContent = 'Show more';
				expandButton.setAttribute('onclick', 'toggleResultExpansion(\\'' + resultId + '\\\')');
				expandContainer.appendChild(expandButton);
				contentDiv.appendChild(expandContainer);
			} else {
				const preElement = document.createElement('pre');
				preElement.textContent = content;
				contentDiv.appendChild(preElement);
			}
			
			messageDiv.appendChild(contentDiv);
			messagesDiv.appendChild(messageDiv);
			scrollToBottom();  // Use smart scroll function
			return messageDiv;
		}

		function formatToolInputUI(input) {
			if (!input || typeof input !== 'object') {
				const str = String(input);
				if (str.length > 100) {
					const truncateAt = 97;
					const truncated = str.substring(0, truncateAt);
					const inputId = 'input_' + Math.random().toString(36).substr(2, 9);
					
					return '<span id="' + inputId + '_visible">' + escapeHtml(truncated) + '</span>' +
						   '<span id="' + inputId + '_ellipsis">...</span>' +
						   '<span id="' + inputId + '_hidden" style="display: none;">' + escapeHtml(str.substring(truncateAt)) + '</span>' +
						   '<div class="diff-expand-container">' +
						   '<button class="diff-expand-btn" onclick="toggleResultExpansion(\\\'' + inputId + '\\\')">Show more</button>' +
						   '</div>';
				}
				return str;
			}

			// Special handling for Read tool - always show file path in special format
			// but also show other parameters like offset and limit
			const isReadTool = input.file_path && (input.hasOwnProperty('offset') || input.hasOwnProperty('limit'));

			let result = '';
			let isFirst = true;
			for (const [key, value] of Object.entries(input)) {
				const valueStr = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
				
				if (!isFirst) result += '\\n';
				isFirst = false;
				
				// Special formatting for file_path
				if (key === 'file_path') {
					const formattedPath = formatFilePath(valueStr);
					const normalizedPath = normalizePathForHtml(valueStr);
					result += '<div class="diff-file-path" onclick="openFileInEditor(\\\'' + escapeHtml(normalizedPath) + '\\\')">' + formattedPath + '</div>';
				} else if (isReadTool && (key === 'offset' || key === 'limit')) {
					// Always show offset and limit for Read tool
					result += '<strong>' + key + ':</strong> ' + valueStr;
				} else if (valueStr.length > 100) {
					const truncated = valueStr.substring(0, 97) + '...';
					result += '<strong>' + key + ':</strong> ' + truncated;
				} else {
					result += '<strong>' + key + ':</strong> ' + valueStr;
				}
			}
			return result;
		}

		function formatEditToolDiff(input) {
			if (!input || typeof input !== 'object') {
				return formatToolInputUI(input);
			}

			// Check if this is an Edit tool (has file_path, old_string, new_string)
			if (!input.file_path || !input.old_string || !input.new_string) {
				return formatToolInputUI(input);
			}

			// Format file path with better display
			const formattedPath = formatFilePath(input.file_path);
			const normalizedPath = normalizePathForHtml(input.file_path);
			let result = '<div class="diff-file-path" onclick="openFileInEditor(\\\'' + escapeHtml(normalizedPath) + '\\\')">' + formattedPath + '</div>\\n';

			// Create diff view
			const oldLines = input.old_string.split('\\n');
			const newLines = input.new_string.split('\\n');
			const allLines = [...oldLines.map(line => ({type: 'removed', content: line})), 
							 ...newLines.map(line => ({type: 'added', content: line}))];
			
			const maxLines = 6;
			const shouldTruncate = allLines.length > maxLines;
			const visibleLines = shouldTruncate ? allLines.slice(0, maxLines) : allLines;
			const hiddenLines = shouldTruncate ? allLines.slice(maxLines) : [];
			
			result += '<div class="diff-container">';
			result += '<div class="diff-header">Changes:</div>';
			
			// Create a unique ID for this diff
			const diffId = 'diff_' + Math.random().toString(36).substr(2, 9);
			
			// Show visible lines
			result += '<div id="' + diffId + '_visible">';
			for (const line of visibleLines) {
				const prefix = line.type === 'removed' ? '- ' : '+ ';
				const cssClass = line.type === 'removed' ? 'removed' : 'added';
				result += '<div class="diff-line ' + cssClass + '">' + prefix + escapeHtml(line.content) + '</div>';
			}
			result += '</div>';
			
			// Show hidden lines (initially hidden)
			if (shouldTruncate) {
				result += '<div id="' + diffId + '_hidden" style="display: none;">';
				for (const line of hiddenLines) {
					const prefix = line.type === 'removed' ? '- ' : '+ ';
					const cssClass = line.type === 'removed' ? 'removed' : 'added';
					result += '<div class="diff-line ' + cssClass + '">' + prefix + escapeHtml(line.content) + '</div>';
				}
				result += '</div>';
				
				// Add expand button
				result += '<div class="diff-expand-container">';
				result += '<button class="diff-expand-btn" onclick="toggleDiffExpansion(\\\'' + diffId + '\\\')">Show ' + hiddenLines.length + ' more lines</button>';
				result += '</div>';
			}
			
			result += '</div>';
			
			// Add other properties if they exist
			for (const [key, value] of Object.entries(input)) {
				if (key !== 'file_path' && key !== 'old_string' && key !== 'new_string') {
					const valueStr = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
					result += '\\n<strong>' + key + ':</strong> ' + valueStr;
				}
			}
			
			return result;
		}

		function formatMultiEditToolDiff(input) {
			if (!input || typeof input !== 'object') {
				return formatToolInputUI(input);
			}

			// Check if this is a MultiEdit tool (has file_path and edits array)
			if (!input.file_path || !input.edits || !Array.isArray(input.edits)) {
				return formatToolInputUI(input);
			}

			// Format file path with better display
			const formattedPath = formatFilePath(input.file_path);
			const normalizedPath = normalizePathForHtml(input.file_path);
			let result = '<div class="diff-file-path" onclick="openFileInEditor(\\\'' + escapeHtml(normalizedPath) + '\\\')">' + formattedPath + '</div>\\n';

			// Count total lines across all edits for truncation
			let totalLines = 0;
			for (const edit of input.edits) {
				if (edit.old_string && edit.new_string) {
					const oldLines = edit.old_string.split('\\n');
					const newLines = edit.new_string.split('\\n');
					totalLines += oldLines.length + newLines.length;
				}
			}

			const maxLines = 6;
			const shouldTruncate = totalLines > maxLines;
			
			result += '<div class="diff-container">';
			result += '<div class="diff-header">Changes (' + input.edits.length + ' edit' + (input.edits.length > 1 ? 's' : '') + '):</div>';
			
			// Create a unique ID for this diff
			const diffId = 'multiedit_' + Math.random().toString(36).substr(2, 9);
			
			let currentLineCount = 0;
			let visibleEdits = [];
			let hiddenEdits = [];
			
			// Determine which edits to show/hide based on line count
			for (let i = 0; i < input.edits.length; i++) {
				const edit = input.edits[i];
				if (!edit.old_string || !edit.new_string) continue;
				
				const oldLines = edit.old_string.split('\\n');
				const newLines = edit.new_string.split('\\n');
				const editLines = oldLines.length + newLines.length;
				
				if (shouldTruncate && currentLineCount + editLines > maxLines && visibleEdits.length > 0) {
					hiddenEdits.push(edit);
				} else {
					visibleEdits.push(edit);
					currentLineCount += editLines;
				}
			}
			
			// Show visible edits
			result += '<div id="' + diffId + '_visible">';
			for (let i = 0; i < visibleEdits.length; i++) {
				const edit = visibleEdits[i];
				if (i > 0) result += '<div class="diff-edit-separator"></div>';
				result += formatSingleEdit(edit, i + 1);
			}
			result += '</div>';
			
			// Show hidden edits (initially hidden)
			if (hiddenEdits.length > 0) {
				result += '<div id="' + diffId + '_hidden" style="display: none;">';
				for (let i = 0; i < hiddenEdits.length; i++) {
					const edit = hiddenEdits[i];
					result += '<div class="diff-edit-separator"></div>';
					result += formatSingleEdit(edit, visibleEdits.length + i + 1);
				}
				result += '</div>';
				
				// Add expand button
				result += '<div class="diff-expand-container">';
				result += '<button class="diff-expand-btn" onclick="toggleDiffExpansion(\\\'' + diffId + '\\\')">Show ' + hiddenEdits.length + ' more edit' + (hiddenEdits.length > 1 ? 's' : '') + '</button>';
				result += '</div>';
			}
			
			result += '</div>';
			
			// Add other properties if they exist
			for (const [key, value] of Object.entries(input)) {
				if (key !== 'file_path' && key !== 'edits') {
					const valueStr = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
					result += '\\n<strong>' + key + ':</strong> ' + valueStr;
				}
			}
			
			return result;
		}

		function formatSingleEdit(edit, editNumber) {
			let result = '<div class="single-edit">';
			result += '<div class="edit-number">Edit #' + editNumber + '</div>';
			
			// Create diff view for this single edit
			const oldLines = edit.old_string.split('\\n');
			const newLines = edit.new_string.split('\\n');
			
			// Show removed lines
			for (const line of oldLines) {
				result += '<div class="diff-line removed">- ' + escapeHtml(line) + '</div>';
			}
			
			// Show added lines
			for (const line of newLines) {
				result += '<div class="diff-line added">+ ' + escapeHtml(line) + '</div>';
			}
			
			result += '</div>';
			return result;
		}

		function formatWriteToolDiff(input) {
			if (!input || typeof input !== 'object') {
				return formatToolInputUI(input);
			}

			// Check if this is a Write tool (has file_path and content)
			if (!input.file_path || !input.content) {
				return formatToolInputUI(input);
			}

			// Format file path with better display
			const formattedPath = formatFilePath(input.file_path);
			const normalizedPath = normalizePathForHtml(input.file_path);
			let result = '<div class="diff-file-path" onclick="openFileInEditor(\\\'' + escapeHtml(normalizedPath) + '\\\')">' + formattedPath + '</div>\\n';

			// Create diff view showing all content as additions
			const contentLines = input.content.split('\\n');
			
			const maxLines = 6;
			const shouldTruncate = contentLines.length > maxLines;
			const visibleLines = shouldTruncate ? contentLines.slice(0, maxLines) : contentLines;
			const hiddenLines = shouldTruncate ? contentLines.slice(maxLines) : [];
			
			result += '<div class="diff-container">';
			result += '<div class="diff-header">New file content:</div>';
			
			// Create a unique ID for this diff
			const diffId = 'write_' + Math.random().toString(36).substr(2, 9);
			
			// Show visible lines (all as additions)
			result += '<div id="' + diffId + '_visible">';
			for (const line of visibleLines) {
				result += '<div class="diff-line added">+ ' + escapeHtml(line) + '</div>';
			}
			result += '</div>';
			
			// Show hidden lines (initially hidden)
			if (shouldTruncate) {
				result += '<div id="' + diffId + '_hidden" style="display: none;">';
				for (const line of hiddenLines) {
					result += '<div class="diff-line added">+ ' + escapeHtml(line) + '</div>';
				}
				result += '</div>';
				
				// Add expand button
				result += '<div class="diff-expand-container">';
				result += '<button class="diff-expand-btn" onclick="toggleDiffExpansion(\\\'' + diffId + '\\\')">Show ' + hiddenLines.length + ' more lines</button>';
				result += '</div>';
			}
			
			result += '</div>';
			
			// Add other properties if they exist
			for (const [key, value] of Object.entries(input)) {
				if (key !== 'file_path' && key !== 'content') {
					const valueStr = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
					result += '\\n<strong>' + key + ':</strong> ' + valueStr;
				}
			}
			
			return result;
		}

		// Normalize file path, replace backslashes with forward slashes
		// This avoids backslashes being interpreted as escape characters in HTML onclick attributes
		function normalizePathForHtml(filePath) {
			return filePath.replace(/\\\\/g, '/');
		}

		function openFileInEditor(filePath) {
			vscode.postMessage({
				type: 'openFile',
				filePath: filePath
			});
		}

		function formatFilePath(filePath) {
			if (!filePath) return '';
			
			// Extract just the filename
			const parts = filePath.split('/');
			const fileName = parts[parts.length - 1];
			
			return '<span class="file-path-truncated" title="' + escapeHtml(filePath) + '" data-file-path="' + escapeHtml(filePath) + '">' + 
				   '<span class="file-icon">📄</span>' + escapeHtml(fileName) + '</span>';
		}

		function toggleDiffExpansion(diffId) {
			const hiddenDiv = document.getElementById(diffId + '_hidden');
			const button = document.querySelector('[onclick*="' + diffId + '"]');
			
			if (hiddenDiv && button) {
				if (hiddenDiv.style.display === 'none') {
					hiddenDiv.style.display = 'block';
					button.textContent = 'Show less';
				} else {
					hiddenDiv.style.display = 'none';
					const hiddenLines = hiddenDiv.querySelectorAll('.diff-line').length;
					button.textContent = 'Show ' + hiddenLines + ' more lines';
				}
			}
		}

		function toggleResultExpansion(resultId) {
			const hiddenDiv = document.getElementById(resultId + '_hidden');
			const ellipsis = document.getElementById(resultId + '_ellipsis');
			const button = document.querySelector('[onclick*="toggleResultExpansion(\\'' + resultId + '\\\')"]');
			
			if (hiddenDiv && button) {
				if (hiddenDiv.style.display === 'none') {
					hiddenDiv.style.display = 'inline';
					if (ellipsis) ellipsis.style.display = 'none';
					button.textContent = 'Show less';
				} else {
					hiddenDiv.style.display = 'none';
					if (ellipsis) ellipsis.style.display = 'inline';
					button.textContent = 'Show more';
				}
			}
		}

		function sendMessage() {
			const text = messageInput.value.trim();
			if (text) {
				vscode.postMessage({
					type: 'sendMessage',
					text: text,
					planMode: planModeEnabled,
					thinkingMode: thinkingModeEnabled,
					languageMode: languageModeEnabled,
					selectedLanguage: selectedLanguage,
					onlyCommunicate: onlyCommunicateEnabled  // Communicate only mode
				});
				
				messageInput.value = '';
				// Reset history after sending
				inputHistory = [''];
				historyPosition = 0;
			}
		}
		
		// Undo/Redo functionality
		function addToHistory(value) {
			if (isUpdatingFromHistory) return;
			
			// Remove any history after current position
			inputHistory = inputHistory.slice(0, historyPosition + 1);
			
			// Only add if different from current position
			if (inputHistory[historyPosition] !== value) {
				inputHistory.push(value);
				historyPosition = inputHistory.length - 1;
				
				// Limit history size to prevent memory issues
				const maxHistorySize = 100;
				if (inputHistory.length > maxHistorySize) {
					inputHistory = inputHistory.slice(-maxHistorySize);
					historyPosition = inputHistory.length - 1;
				}
			}
		}
		
		function performUndo() {
			if (historyPosition > 0) {
				// Save current state if we're at the end
				if (historyPosition === inputHistory.length - 1) {
					inputHistory[historyPosition] = messageInput.value;
				}
				
				historyPosition--;
				isUpdatingFromHistory = true;
				messageInput.value = inputHistory[historyPosition];
				adjustTextareaHeight();
				isUpdatingFromHistory = false;
			}
		}
		
		function performRedo() {
			if (historyPosition < inputHistory.length - 1) {
				historyPosition++;
				isUpdatingFromHistory = true;
				messageInput.value = inputHistory[historyPosition];
				adjustTextareaHeight();
				isUpdatingFromHistory = false;
			}
		}

		function togglePlanMode() {
			planModeEnabled = !planModeEnabled;
			const switchElement = document.getElementById('planModeSwitch');
			// Get textarea wrapper for toggling purple border style
			const textareaWrapper = document.querySelector('.textarea-wrapper');
			if (planModeEnabled) {
				switchElement.classList.add('active');
				// When Plan Mode is active, input border turns purple
				textareaWrapper?.classList.add('plan-mode-active');
			} else {
				switchElement.classList.remove('active');
				// When Plan Mode is off, restore default border
				textareaWrapper?.classList.remove('plan-mode-active');
			}
		}

		function toggleThinkingMode() {
			thinkingModeEnabled = !thinkingModeEnabled;
			const switchElement = document.getElementById('thinkingModeSwitch');
			const toggleLabel = document.getElementById('thinkingModeLabel');
			if (thinkingModeEnabled) {
				switchElement.classList.add('active');
				// Show thinking intensity selection modal
				showThinkingIntensityModal();
			} else {
				switchElement.classList.remove('active');
				// Reset to default "Thinking Mode" label
				if (toggleLabel) {
					toggleLabel.textContent = 'Thinking Mode';
				}
				// Save disabled state to settings
				vscode.postMessage({
					type: 'updateSettings',
					settings: {
						'thinking.enabled': false
					}
				});
			}
		}

		function handleLanguageLabelClick() {
			// If language mode is already enabled, show the modal
			if (languageModeEnabled) {
				showLanguageModal();
			} else {
				// Otherwise, enable it (same as clicking the switch)
				toggleLanguageMode();
			}
		}
		
		function toggleLanguageMode() {
			languageModeEnabled = !languageModeEnabled;
			const switchElement = document.getElementById('languageModeSwitch');
			const toggleLabel = document.getElementById('languageModeLabel');
			if (languageModeEnabled) {
				switchElement.classList.add('active');
				// Show language selection modal when language mode is enabled
				showLanguageModal();
			} else {
				switchElement.classList.remove('active');
				selectedLanguage = null;
				// Reset to default "Language Mode" when turned off
				if (toggleLabel) {
					toggleLabel.textContent = 'Language Mode';
				}
				// Save disabled state to settings
				vscode.postMessage({
					type: 'updateSettings',
					settings: {
						'language.enabled': false,
						'language.selected': null
					}
				});
			}
		}


		let totalCost = 0;
		let totalTokensInput = 0;
		let totalTokensOutput = 0;
		let requestCount = 0;
		let isProcessing = false;
		let isInPlanMode = false;  // Whether Claude is in Plan Mode
		let requestStartTime = null;
		let requestTimer = null;
		let spinnerFrame = 0;
		const spinnerFrames = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
		let lastContextTokens = 0; // Latest real context occupancy from backend (0 = unknown)
		let contextLimit = 0; // Indicator denominator from backend = min(configured window, model window); 0 = unknown
		let rateLimit5h = null; // { utilization, status, resetsAt, updatedAt } from backend; null = never received (e.g. API key login)
		let rateLimit7d = null; // Same shape, for the weekly (seven_day) limit
		let rateLimitAgy = null; // { gemini: { fiveHour, sevenDay }, claude_gpt: { fiveHour, sevenDay }, updatedAt }
		let statusEngine = 'claude';
		
		// Tool execution tracking
		let currentToolExecution = null;
		let toolExecutionStartTime = null;
		let toolStatusElement = null;
		let toolTimerInterval = null;

		function updateStatus(text, state = 'ready') {
			if (state === 'processing' || state === 'planning') {
				// Both Processing and Planning states show spinner animation
				const spinner = spinnerFrames[spinnerFrame % spinnerFrames.length];
				statusTextDiv.textContent = spinner + ' ' + text;
			} else {
				statusTextDiv.textContent = text;
			}
			statusDiv.className = 'status ' + state;
		}

		function updateStatusWithTotals() {
			if (isProcessing) {
				// While processing, show tokens and elapsed time
				const totalTokens = totalTokensInput + totalTokensOutput;
				const tokensStr = totalTokens > 0 ?
					\`\${totalTokens.toLocaleString()} tokens\` : '0 tokens';

				let elapsedStr = '';
				if (requestStartTime) {
					const elapsedSeconds = Math.floor((Date.now() - requestStartTime) / 1000);
					elapsedStr = \` • \${elapsedSeconds}s\`;
				}

				// In Plan Mode show "Planning" (purple light), otherwise show "Processing" (yellow light)
				if (isInPlanMode) {
					const statusText = \`Planning • \${tokensStr}\${elapsedStr}\`;
					updateStatus(statusText, 'planning');
				} else {
					const statusText = \`Processing • \${tokensStr}\${elapsedStr}\`;
					updateStatus(statusText, 'processing');
				}
			} else {
				// When ready, show full info
				// Both engines show the session cost (Antigravity's is an API-list-price estimate)
				const costStr = totalCost > 0 ? \`$\${totalCost.toFixed(4)}\` : '$0.00';
				const totalTokens = totalTokensInput + totalTokensOutput;
				const tokensStr = totalTokens > 0 ?
					\`\${totalTokens.toLocaleString()} tokens\` : '0 tokens';
				const requestStr = requestCount > 0 ? \`\${requestCount} requests\` : '';

				const statusText = \`Ready • \${costStr} • \${tokensStr}\${requestStr ? \` • \${requestStr}\` : ''}\`;
				updateStatus(statusText, 'ready');
			}
		}

		// Update context window indicator from globals (lastContextTokens / contextLimit).
		// Shows the latest real value — no only-grow guard: a drop after compaction
		// is correct information (PRD updatePRDv18 F1.4). Before the backend sends
		// any data (contextLimit === 0) it shows a full bar (100% remaining) —
		// the tooltip still marks the value as unknown until real usage arrives.
		// "Week ◔" and "5h ◔" rings for the subscription's weekly and 5-hour limits, left of Compact.
		// Each is an empty string (hidden) until its first rate_limit_event data arrives.
		// Normalises a rate-limit window for display: past the reset time the window
		// has started over (0%), a rejected window reads as full (100%).
		function rateLimitWindowView(state) {
			const expired = !!(state.resetsAt && Date.now() / 1000 > state.resetsAt);
			let percent = expired ? 0 : Math.max(0, Math.min(100, Math.round(state.utilization * 100)));
			const status = expired ? 'allowed' : state.status;
			if (status === 'rejected') {
				percent = 100;
			}
			return { percent, status, expired };
		}

		// "Resets at Mon 01:14 (in 3h 3m)" / "Reset at 09:00" / '' when the window has no reset time
		function describeResetTime(state, view) {
			if (!state.resetsAt) {
				return '';
			}
			const resetDate = new Date(state.resetsAt * 1000);
			let resetClock = String(resetDate.getHours()).padStart(2, '0') + ':' + String(resetDate.getMinutes()).padStart(2, '0');
			// Resets on another day (weekly, or a 5h window crossing midnight) get the weekday
			if (resetDate.toDateString() !== new Date().toDateString()) {
				resetClock = resetDate.toLocaleDateString('en-US', { weekday: 'short' }) + ' ' + resetClock;
			}
			if (view.expired) {
				return 'Reset at ' + resetClock;
			}
			const minutesLeft = Math.max(1, Math.ceil((resetDate.getTime() - Date.now()) / 60000));
			let leftText;
			if (minutesLeft < 60) {
				leftText = minutesLeft + ' min';
			} else if (minutesLeft < 1440) {
				leftText = Math.floor(minutesLeft / 60) + 'h ' + (minutesLeft % 60) + 'm';
			} else {
				leftText = Math.floor(minutesLeft / 1440) + 'd ' + Math.floor((minutesLeft % 1440) / 60) + 'h';
			}
			return 'Resets at ' + resetClock + ' (in ' + leftText + ')';
		}

		function buildRateLimitRingHtml(state, label, title, options) {
			if (!state || typeof state.utilization !== 'number') {
				return '';
			}
			const theme = options && options.theme === 'blue' ? 'blue' : 'green';
			const view = rateLimitWindowView(state);
			const percent = view.percent;
			const status = view.status;

			let color = theme === 'blue' ? '#42A5F5' : '#66BB6A'; // Blue (agy) or Green (Claude)
			if (percent >= 90) {
				color = '#EF5350'; // Red
			} else if (percent >= 70) {
				color = '#FFCA28'; // Yellow
			}
			if (status === 'allowed_warning' && percent < 90) {
				color = '#FFCA28';
			} else if (status === 'rejected') {
				color = '#EF5350';
			}

			const radius = 6;
			const circumference = 2 * Math.PI * radius;
			const filled = (circumference * percent / 100).toFixed(2);
			const trackStroke = theme === 'blue' ? 'rgba(66, 165, 245, 0.22)' : 'rgba(255, 255, 255, 0.15)';

			// Two lines like the Context Window tooltip: usage, then when the window resets.
			// Antigravity hands in a ready-made multi-group tooltip instead (options.tooltip).
			let tooltip;
			if (options && options.tooltip) {
				tooltip = options.tooltip;
			} else {
				tooltip = title + ': ' + percent + '% used';
				const resetText = describeResetTime(state, view);
				if (resetText) {
					tooltip += '\\n' + resetText;
				}
			}
			// Antigravity rings stay clickable (manual refresh) but the tooltip does not advertise it

			const extraStyle = options && options.onclick ? ' cursor: pointer;' : '';
			const onclickAttr = options && options.onclick ? \` onclick="\${options.onclick}"\` : '';

			return \`
				<div class="rate-limit-ring" style="display: flex; align-items: center; gap: 5px;\${extraStyle}"\${onclickAttr} title="\${escapeHtml(tooltip)}">
					<span class="usage-label" style="color: var(--vscode-descriptionForeground); opacity: 0.8;">\${label}</span>
					<svg width="14" height="14" viewBox="0 0 16 16" style="transform: rotate(-90deg); display: block;">
						<circle cx="8" cy="8" r="\${radius}" fill="none" stroke="\${trackStroke}" stroke-width="2.5"></circle>
						<circle cx="8" cy="8" r="\${radius}" fill="none" stroke="\${color}" stroke-width="2.5"
							stroke-dasharray="\${filled} \${circumference.toFixed(2)}" style="transition: stroke-dasharray 0.3s ease;"></circle>
					</svg>
				</div>
			\`;
		}

		function refreshAgyUsage() {
			vscode.postMessage({ type: 'refreshAgyUsage' });
		}

		// Keep the reset countdown and the post-reset 0% current without new events
		setInterval(() => {
			if (rateLimit5h || rateLimit7d || rateLimitAgy) {
				updateContextIndicator();
			}
		}, 60000);

		function updateContextIndicator() {
			// Find or create token indicator container
			let indicatorContainer = document.getElementById('tokenUsageIndicator');
			if (!indicatorContainer) {
				// If not exists, create and add to input modes area
				const inputModes = document.querySelector('.input-modes');
				if (inputModes) {
					indicatorContainer = document.createElement('div');
					indicatorContainer.id = 'tokenUsageIndicator';
					indicatorContainer.className = 'token-usage-indicator';
					indicatorContainer.style.marginLeft = 'auto'; // Push to far right
					inputModes.appendChild(indicatorContainer);
				} else {
					return; // If input modes area not found, exit
				}
			}

			const hasData = contextLimit > 0 && lastContextTokens > 0;
			const usedPercentage = hasData ? Math.min(100, (lastContextTokens / contextLimit) * 100) : 0;
			const remainingPercentage = hasData ? Math.max(0, Math.round(100 - usedPercentage)) : null;

			// Determine color based on remaining percentage
			let barColor = '#66BB6A'; // Green
			if (remainingPercentage !== null) {
				if (remainingPercentage < 20) {
					barColor = '#EF5350'; // Red
				} else if (remainingPercentage < 60) {
					barColor = '#FFCA28'; // Yellow
				}
			}

			// Unknown state (no usage data yet) renders as a full bar (100%):
			// a fresh/restored session has its whole window available, and a full
			// green bar reads better than an empty "--" placeholder.
			const percentLabel = remainingPercentage !== null ? remainingPercentage + '%' : '100%';
			const barWidth = remainingPercentage !== null ? remainingPercentage : 100;

			const agyMode = activeEngine === 'agy';
			// Antigravity quota is per model group (Gemini vs Claude+GPT). The ring shows the
			// group the current model draws from; the tooltip lists both groups, current one first.
			const agyGroupKey = /^(claude|gpt)/i.test(currentModel) ? 'claude_gpt' : 'gemini';
			const agyGroup = agyMode && rateLimitAgy ? rateLimitAgy[agyGroupKey] : null;
			const buildAgyTooltip = (windowKey, title) => {
				const order = agyGroupKey === 'claude_gpt' ? ['claude_gpt', 'gemini'] : ['gemini', 'claude_gpt'];
				let text = 'Antigravity · ' + title + ' per model group';
				for (const key of order) {
					const name = key === 'claude_gpt' ? 'Claude/GPT' : 'Gemini';
					const marker = key === agyGroupKey ? '▸ ' : '· ';
					const st = rateLimitAgy && rateLimitAgy[key] ? rateLimitAgy[key][windowKey] : null;
					if (!st || typeof st.utilization !== 'number') {
						text += '\\n' + marker + name + ': no data yet';
						continue;
					}
					const view = rateLimitWindowView(st);
					const resetText = describeResetTime(st, view);
					text += '\\n' + marker + name + ': ' + view.percent + '% used (' + (100 - view.percent) + '% left)'
						+ (resetText ? ' · ' + resetText : '');
				}
				return text + '\\n▸ = group of the current model (shown in the ring)';
			};
			const ring7d = agyMode
				? buildRateLimitRingHtml(agyGroup && agyGroup.sevenDay, 'Week', 'Weekly limit', { theme: 'blue', tooltip: buildAgyTooltip('sevenDay', 'weekly limit'), onclick: 'refreshAgyUsage()' })
				: buildRateLimitRingHtml(rateLimit7d, 'Week', 'Weekly limit');
			const ring5h = agyMode
				? buildRateLimitRingHtml(agyGroup && agyGroup.fiveHour, '5h', '5-hour limit', { theme: 'blue', tooltip: buildAgyTooltip('fiveHour', '5-hour limit'), onclick: 'refreshAgyUsage()' })
				: buildRateLimitRingHtml(rateLimit5h, '5h', '5-hour limit');

			// Update indicator content
			indicatorContainer.innerHTML = \`
				<div class="usage-display" style="display: inline-flex; align-items: center; gap: 12px;">
					\${ring7d}
					\${ring5h}
					<div style="display: flex; align-items: center; gap: 6px;">
						<span class="compact-label" style="color: var(--vscode-descriptionForeground); opacity: 0.8;">Compact</span>
						<div class="mode-switch" id="compactButton" onclick="compactConversation()" title="Compact context"></div>
					</div>
					<div style="display: inline-flex; flex-direction: column; align-items: flex-start;">
						<div style="display: flex; align-items: center; gap: 6px;">
							<span class="usage-label" style="color: var(--vscode-descriptionForeground); opacity: 0.8;">Context Window</span>
							<span class="usage-label" style="color: var(--vscode-descriptionForeground); opacity: 0.8;">\${percentLabel}</span>
						</div>
						<div style="
							width: 100px;
							height: 4px;
							background-color: rgba(255, 255, 255, 0.15);
							border-radius: 2px;
							margin-top: 2px;
							overflow: hidden;
							position: relative;
						">
							<div style="
								width: \${barWidth}%;
								height: 100%;
								background-color: \${barColor};
								transition: width 0.3s ease, background-color 0.3s ease;
								border-radius: 2px;
							"></div>
						</div>
					</div>
				</div>
			\`;

			// Add tooltip
			const usageDisplay = indicatorContainer.querySelector('.usage-display');
			if (usageDisplay) {
				if (hasData) {
					const usedK = Math.round(lastContextTokens / 1000);
					const totalK = Math.round(contextLimit / 1000);
					usageDisplay.title = \`Used: \${usedK}K / \${totalK}K tokens\nRemaining: \${percentLabel}\`;
				} else {
					usageDisplay.title = 'Context usage unknown — waiting for first message';
				}
			}
		}

		function startRequestTimer() {
			requestStartTime = Date.now();
			spinnerFrame = 0;
			// Update status every 100ms for smooth real-time display
			requestTimer = setInterval(() => {
				if (isProcessing) {
					spinnerFrame++;
					updateStatusWithTotals();
				}
			}, 100);
		}

		function stopRequestTimer() {
			if (requestTimer) {
				clearInterval(requestTimer);
				requestTimer = null;
			}
			requestStartTime = null;
		}
		
		// Tool execution status functions
		function updateToolStatus(data) {
			console.log('updateToolStatus called with:', data);
			if (!data || !data.status) return;
			
			// Clear any existing timer
			if (toolTimerInterval) {
				clearInterval(toolTimerInterval);
				toolTimerInterval = null;
			}
			
			// Start timing for this tool
			toolExecutionStartTime = Date.now();
			currentToolExecution = data;
			
			// Create or update status element
			createOrUpdateToolStatusBar(data);
			
			// Start timer to update elapsed time
			toolTimerInterval = setInterval(() => {
				updateToolExecutionTime();
			}, 100);
		}
		
		function createOrUpdateToolStatusBar(data) {
			console.log('createOrUpdateToolStatusBar called');
			// Find the last message element
			const messages = messagesDiv.children;
			if (messages.length === 0) {
				console.log('No messages found');
				return;
			}
			
			const lastMessage = messages[messages.length - 1];
			console.log('Last message element:', lastMessage);
			
			// Check if we already have a status bar
			let statusBar = lastMessage.querySelector('.tool-status-bar');
			if (!statusBar) {
				statusBar = document.createElement('div');
				statusBar.className = 'tool-status-bar';
				lastMessage.appendChild(statusBar);
			}
			
			// Update status bar content
			const statusIcon = getToolStatusIcon(data.toolName);
			const initialHtml = '<div class="tool-status-content">' +
				'<span class="tool-status-icon">' + statusIcon + '</span>' +
				'<span class="tool-status-text">' + data.status + '</span>' +
				'<span class="tool-status-time"> • 0s</span>' +
				'</div>';
			statusBar.innerHTML = initialHtml;
			toolStatusElement = statusBar;
		}
		
		function updateToolExecutionTime() {
			if (!toolStatusElement || !toolExecutionStartTime) return;
			
			const elapsed = Math.floor((Date.now() - toolExecutionStartTime) / 1000);
			const timeElement = toolStatusElement.querySelector('.tool-status-time');
			if (timeElement) {
				timeElement.textContent = ' • ' + elapsed + 's';
			}
		}
		
		function clearToolStatus() {
			if (toolTimerInterval) {
				clearInterval(toolTimerInterval);
				toolTimerInterval = null;
			}
			if (toolStatusElement) {
				// Fade out the status bar
				toolStatusElement.style.opacity = '0.5';
			}
			currentToolExecution = null;
			toolExecutionStartTime = null;
		}
		
		function getToolStatusIcon(toolName) {
			const iconMap = {
				// Core tools (v2.1.72+)
				'Agent': '👻',           // Ghost icon for AI subagent
				'Task': '👻',            // Legacy alias for Agent
				'Bash': '💻',
				'Read': '📖',
				'Edit': '✏️',
				'Write': '📝',
				'Grep': '🔎',
				'Glob': '📁',
				'TodoWrite': '✅',
				'WebFetch': '🌐',
				'WebSearch': '🔍',
				'NotebookEdit': '📔',
				'ToolSearch': '🔎',
				'PowerShell': '💻',      // Windows shell tool (CLI 2.1.120+)
				'LSP': '🧭',
				'Monitor': '📡',
				'Workflow': '🧩',
				// Task list (TaskCreate/Get/List/Update replace TodoWrite when CLAUDE_CODE_ENABLE_TASKS is not 0)
				'TaskCreate': '📋',
				'TaskUpdate': '☑️',
				'TaskList': '🗂️',
				'TaskGet': '🔖',
				// Background tasks & agents
				'TaskStop': '💀',
				'SendMessage': '✉️',
				'ListAgents': '👥',
				// Scheduling & notifications
				'CronCreate': '⏰',
				'CronDelete': '⏰',
				'CronList': '⏰',
				'ScheduleWakeup': '⏰',
				'PushNotification': '🔔',
				'SendUserFile': '📎',
				// MCP helpers
				'WaitForMcpServers': '⏳',
				'ListMcpResourcesTool': '📚',
				'ReadMcpResourceTool': '📚',
				// User interaction & modes
				'AskUserQuestion': '🤔',
				'Skill': '🛠️',
				'EnterPlanMode': '📐',
				'ExitPlanMode': '🚀',
				'EnterWorktree': '🌿',
				'ExitWorktree': '🔙',
				// Legacy tools (backward compat)
				'TaskOutput': '📤',      // Removed in CLI 2.1.277
				'MultiEdit': '📑',
				'KillShell': '💀',
				'NotebookRead': '📓',
				'LS': '📂'
			};
			// Handle other MCP tools
			if (toolName && toolName.startsWith('mcp__')) {
				// Provide default icons for different types of MCP tools
				if (toolName.includes('thinking')) return '🧠';
				if (toolName.includes('gemini')) return '💫';  // Sparkle icon for Gemini AI tools
				if (toolName.includes('grok')) return '🛰️';  // Satellite icon for Grok AI tools
				if (toolName.includes('search')) return '🔍';
				if (toolName.includes('database') || toolName.includes('sql')) return '🗄️';
				if (toolName.includes('file')) return '📁';
				return '🔧'; // Default icon for MCP tools (wrench)
			}
			return iconMap[toolName] || '🔧';
		}

		// Get tool-specific gradient color based on tool name
		// Colors are intentionally darker/muted for dark mode UI
		function getToolGradient(toolName) {
			const colorMap = {
				// Special tools with unique colors (darker/muted for dark mode)
				'AskUserQuestion': 'linear-gradient(135deg, #be185d 0%, #9d174d 100%)',  // Dark pink - user interaction
				'Agent': 'linear-gradient(135deg, #a855f7 0%, #7c3aed 100%)',            // Muted violet - AI subagent
				'Task': 'linear-gradient(135deg, #a855f7 0%, #7c3aed 100%)',             // Legacy alias for Agent
				'EnterPlanMode': 'linear-gradient(135deg, #0284c7 0%, #1d4ed8 100%)',    // Darker blue - planning
				'ExitPlanMode': 'linear-gradient(135deg, #64748b 0%, #475569 100%)',     // Darker gray - neutral
				'EnterWorktree': 'linear-gradient(135deg, #059669 0%, #047857 100%)',    // Green - worktree
				'ExitWorktree': 'linear-gradient(135deg, #64748b 0%, #475569 100%)',     // Gray - exit
				'TaskOutput': 'linear-gradient(135deg, #059669 0%, #047857 100%)',       // Darker green - output
				'TaskStop': 'linear-gradient(135deg, #64748b 0%, #475569 100%)',         // Darker gray - utility cleanup
				'Workflow': 'linear-gradient(135deg, #a855f7 0%, #7c3aed 100%)',         // Muted violet - orchestrates subagents
				'SendMessage': 'linear-gradient(135deg, #a855f7 0%, #7c3aed 100%)',      // Muted violet - agent messaging
				'ToolSearch': 'linear-gradient(135deg, #0891b2 0%, #0e7490 100%)',       // Cyan - search/load
				'Skill': 'linear-gradient(135deg, #ea580c 0%, #c2410c 100%)',            // Industrial orange - skill/tool
				// Default purple gradient for other tools (slightly darker)
				'default': 'linear-gradient(135deg, #6366f1 0%, #4f46e5 100%)'
			};
			return colorMap[toolName] || colorMap['default'];
		}

		// Real-time token display
		let tokenDisplayElement = null;
		
		function updateRealTimeTokenDisplay(tokenData) {
			console.log('updateRealTimeTokenDisplay called with:', tokenData);
			// Find or create token display element
			const messages = messagesDiv.children;
			if (messages.length === 0) return;
			
			// Look for the last Claude message that doesn't already have a token display
			let targetMessage = null;
			for (let i = messages.length - 1; i >= 0; i--) {
				if (messages[i].classList.contains('claude')) {
					// Skip if this message already has a token display with content
					const existingDisplay = messages[i].querySelector('.real-time-token-display');
					if (!existingDisplay || existingDisplay.innerHTML === '') {
						targetMessage = messages[i];
						console.log('Found target Claude message at index:', i);
						break;
					}
				}
			}
			
			if (!targetMessage) {
				console.log('No suitable Claude message found for token display');
				return;
			}
			
			// Check if we already have a token display
			let tokenDisplay = targetMessage.querySelector('.real-time-token-display');
			if (!tokenDisplay) {
				tokenDisplay = document.createElement('div');
				tokenDisplay.className = 'real-time-token-display';
				targetMessage.appendChild(tokenDisplay);
			}
			
			// Calculate current usage
			const currentInputTokens = tokenData.currentInputTokens || 0;
			const currentOutputTokens = tokenData.currentOutputTokens || 0;
			const currentTotal = currentInputTokens + currentOutputTokens;
			
			// Format cache info
			let cacheInfo = '';
			if (tokenData.cacheCreationTokens || tokenData.cacheReadTokens) {
				const cacheItems = [];
				if (tokenData.cacheCreationTokens) cacheItems.push(tokenData.cacheCreationTokens.toLocaleString() + ' cached');
				if (tokenData.cacheReadTokens) cacheItems.push(tokenData.cacheReadTokens.toLocaleString() + ' from cache');
				cacheInfo = ' • ' + cacheItems.join(' • ');
			}
			
			// Update display with animated counter
			const html = '<div class="token-display-content">' +
				'<span class="token-icon">🪙</span>' +
				'<span class="token-text">' +
					'<span class="token-input">' + currentInputTokens.toLocaleString() + ' in</span>' +
					'<span class="token-separator">→</span>' +
					'<span class="token-output">' + currentOutputTokens.toLocaleString() + ' out</span>' +
					'<span class="token-total">(' + currentTotal.toLocaleString() + ' total)</span>' +
					(cacheInfo ? '<span class="token-cache">' + cacheInfo + '</span>' : '') +
				'</span>' +
				'</div>';
			
			tokenDisplay.innerHTML = html;
			tokenDisplayElement = tokenDisplay;
		}

		// Auto-resize textarea
		function adjustTextareaHeight() {
			// Store current height to minimize visual jumps
			const currentHeight = messageInput.style.height;
			
			// Temporarily reset height to calculate new height
			messageInput.style.height = 'auto';
			
			// Get computed styles
			const computedStyle = getComputedStyle(messageInput);
			const lineHeight = parseFloat(computedStyle.lineHeight);
			const paddingTop = parseFloat(computedStyle.paddingTop);
			const paddingBottom = parseFloat(computedStyle.paddingBottom);
			const borderTop = parseFloat(computedStyle.borderTopWidth);
			const borderBottom = parseFloat(computedStyle.borderBottomWidth);
			
			// Calculate heights
			const scrollHeight = messageInput.scrollHeight;
			const maxRows = 5;
			const minHeight = lineHeight + paddingTop + paddingBottom + borderTop + borderBottom;
			const maxHeight = (lineHeight * maxRows) + paddingTop + paddingBottom + borderTop + borderBottom;
			
			// Calculate new height
			let newHeight;
			let newOverflow;
			
			if (scrollHeight <= maxHeight) {
				newHeight = Math.max(scrollHeight, minHeight) + 'px';
				newOverflow = 'hidden';
			} else {
				newHeight = maxHeight + 'px';
				newOverflow = 'auto';
			}
			
			// Only update if height actually changed
			if (newHeight !== currentHeight) {
				messageInput.style.height = newHeight;
			} else {
				// Restore the original height if no change needed
				messageInput.style.height = currentHeight;
			}
			
			messageInput.style.overflowY = newOverflow;
		}

		messageInput.addEventListener('input', (e) => {
			adjustTextareaHeight();
			// Track history for undo/redo
			addToHistory(messageInput.value);
		});
		
		messageInput.addEventListener('keydown', (e) => {
			if (e.key === 'Enter' && !e.shiftKey) {
				e.preventDefault();
				sendMessage();
			} else if (e.key === '@' && !e.ctrlKey && !e.metaKey) {
				// Don't prevent default, let @ be typed first
				setTimeout(() => {
					showFilePicker();
				}, 0);
			} else if (e.key === 'Escape' && filePickerModal.style.display === 'flex') {
				e.preventDefault();
				hideFilePicker();
			} else if (e.key === 'v' && (e.ctrlKey || e.metaKey)) {
				// Handle Ctrl+V/Cmd+V explicitly in case paste event doesn't fire
				// Don't prevent default - let browser handle it first
				setTimeout(() => {
					// If value hasn't changed, manually trigger paste
					const currentValue = messageInput.value;
					setTimeout(() => {
						if (messageInput.value === currentValue) {
							// Value didn't change, request clipboard from VS Code
							vscode.postMessage({
								type: 'getClipboardText'
							});
						}
					}, 50);
				}, 0);
			} else if (e.key === 'z' && (e.ctrlKey || e.metaKey) && !e.shiftKey) {
				// Undo (Ctrl+Z / Cmd+Z)
				e.preventDefault();
				performUndo();
			} else if ((e.key === 'y' && (e.ctrlKey || e.metaKey)) || 
					   (e.key === 'z' && (e.ctrlKey || e.metaKey) && e.shiftKey)) {
				// Redo (Ctrl+Y / Cmd+Y or Ctrl+Shift+Z / Cmd+Shift+Z)
				e.preventDefault();
				performRedo();
			}
		});

		// Add explicit paste event handler for better clipboard support in VSCode webviews
		messageInput.addEventListener('paste', async (e) => {
			e.preventDefault();
			
			try {
				// Try to get clipboard data from the event first
				const clipboardData = e.clipboardData;
				let hasImage = false;
				let text = '';
				
				if (clipboardData) {
					// Check for image data first
					const items = clipboardData.items;
					if (items) {
						for (let i = 0; i < items.length; i++) {
							const item = items[i];
							// Check if this is an image
							if (item.type.indexOf('image') !== -1) {
								hasImage = true;
								const blob = item.getAsFile();
								if (blob) {
									// Send image data to VS Code extension to save
									const reader = new FileReader();
									reader.onload = function(event) {
										const base64 = event.target.result.split(',')[1]; // Remove data:image/png;base64, prefix
										vscode.postMessage({
											type: 'pasteImage',
											imageData: base64,
											mimeType: item.type
										});
									};
									reader.readAsDataURL(blob);
									return; // Exit after handling image
								}
							}
						}
					}
					
					// If no image, try to get text
					if (!hasImage) {
						text = clipboardData.getData('text/plain');
					}
				}
				
				// If no text from event, try navigator.clipboard API
				if (!text && !hasImage && navigator.clipboard && navigator.clipboard.readText) {
					try {
						text = await navigator.clipboard.readText();
					} catch (err) {
						console.log('Clipboard API failed:', err);
					}
				}
				
				// If still no text, request from VS Code extension
				if (!text && !hasImage) {
					vscode.postMessage({
						type: 'getClipboardText'
					});
					return;
				}
				
				// Insert text at cursor position
				if (text) {
					const start = messageInput.selectionStart;
					const end = messageInput.selectionEnd;
					const currentValue = messageInput.value;
					
					const newValue = currentValue.substring(0, start) + text + currentValue.substring(end);
					messageInput.value = newValue;
					
					// Set cursor position after pasted text
					const newCursorPos = start + text.length;
					messageInput.setSelectionRange(newCursorPos, newCursorPos);
					
					// Trigger input event to adjust height
					messageInput.dispatchEvent(new Event('input', { bubbles: true }));
				}
			} catch (error) {
				console.error('Paste error:', error);
			}
		});

		// Handle context menu paste
		messageInput.addEventListener('contextmenu', (e) => {
			// Don't prevent default - allow context menu to show
			// but ensure paste will work when selected
		});

		// Initialize textarea height
		adjustTextareaHeight();
		
		// Add drag and drop support for images
		const dropZone = messageInput;
		let dragCounter = 0;
		
		// Prevent default drag behaviors
		['dragenter', 'dragover', 'dragleave', 'drop'].forEach(eventName => {
			dropZone.addEventListener(eventName, preventDefaults, false);
			document.body.addEventListener(eventName, preventDefaults, false);
		});
		
		function preventDefaults(e) {
			e.preventDefault();
			e.stopPropagation();
		}
		
		// Highlight drop area when item is dragged over it
		['dragenter', 'dragover'].forEach(eventName => {
			dropZone.addEventListener(eventName, (e) => {
				// Check if dragging files
				if (e.dataTransfer.items && e.dataTransfer.items.length > 0) {
					// Check if any item is a file
					for (let i = 0; i < e.dataTransfer.items.length; i++) {
						if (e.dataTransfer.items[i].kind === 'file') {
							if (eventName === 'dragenter') {
								dragCounter++;
							}
							dropZone.classList.add('drag-over');
							break;
						}
					}
				}
			}, false);
		});
		
		dropZone.addEventListener('dragleave', (e) => {
			dragCounter--;
			if (dragCounter === 0) {
				dropZone.classList.remove('drag-over');
			}
		}, false);
		
		// Handle dropped files
		dropZone.addEventListener('drop', handleDrop, false);
		
		function handleDrop(e) {
			dragCounter = 0;
			dropZone.classList.remove('drag-over');
			
			const dt = e.dataTransfer;
			const files = dt.files;
			
			handleFiles(files);
		}
		
		function handleFiles(files) {
			const imageFiles = [];
			const textFiles = [];
			
			// Separate images from other files
			for (let i = 0; i < files.length; i++) {
				const file = files[i];
				if (file.type.startsWith('image/')) {
					imageFiles.push(file);
				} else {
					textFiles.push(file);
				}
			}
			
			// Handle image files
			if (imageFiles.length > 0) {
				imageFiles.forEach(file => {
					const reader = new FileReader();
					reader.onload = function(event) {
						const base64 = event.target.result.split(',')[1];
						vscode.postMessage({
							type: 'pasteImage',
							imageData: base64,
							mimeType: file.type,
							fileName: file.name
						});
					};
					reader.readAsDataURL(file);
				});
			}
			
			// Handle text files by adding their paths
			if (textFiles.length > 0) {
				// For text files, we can't get the full path in web context
				// So we'll just notify the user
				const fileNames = textFiles.map(f => f.name).join(', ');
				vscode.postMessage({
					type: 'info',
					data: 'To reference files, use @ to open the file picker. Dropped files: ' + fileNames
				});
			}
		}

		// File picker event listeners
		fileSearchInput.addEventListener('input', (e) => {
			filterFiles(e.target.value);
		});

		fileSearchInput.addEventListener('keydown', (e) => {
			if (e.key === 'ArrowDown') {
				e.preventDefault();
				selectedFileIndex = Math.min(selectedFileIndex + 1, filteredFiles.length - 1);
				renderFileList();
			} else if (e.key === 'ArrowUp') {
				e.preventDefault();
				selectedFileIndex = Math.max(selectedFileIndex - 1, -1);
				renderFileList();
			} else if (e.key === 'Enter' && selectedFileIndex >= 0) {
				e.preventDefault();
				selectFile(filteredFiles[selectedFileIndex]);
			} else if (e.key === 'Escape') {
				e.preventDefault();
				hideFilePicker();
			}
		});

		// Close modal when clicking outside
		filePickerModal.addEventListener('click', (e) => {
			if (e.target === filePickerModal) {
				hideFilePicker();
			}
		});

		// Tools modal functions
		function showToolsModal() {
			openModal('toolsModal');
		}

		function hideToolsModal() {
			closeModal('toolsModal');
		}

		// Close tools modal when clicking outside
		document.getElementById('toolsModal').addEventListener('click', (e) => {
			if (e.target === document.getElementById('toolsModal')) {
				hideToolsModal();
			}
		});

		// ========== Plugins Modal Functions ==========

	/**
	 * Show plugins modal
	 * Request plugin list from backend
	 */
	function showPluginsModal() {
		console.log('[Plugins] showPluginsModal called');
		openModal('pluginsModal');
		// Request plugin list from backend
		console.log('[Plugins] Requesting plugin list from backend');
		vscode.postMessage({ type: 'getInstalledPlugins' });
	}

	/**
	 * Hide plugins modal
	 */
	function hidePluginsModal() {
		closeModal('pluginsModal');
	}

	/**
	 * Update plugins list content
	 * @param {Array} plugins - Plugin list
	 * @param {boolean} isRefresh - Whether this is a refresh operation
	 */
	function updatePluginsList(plugins, isRefresh) {
		console.log('[Plugins] updatePluginsList called with', plugins?.length, 'plugins');

		const listContainer = document.getElementById('pluginsList');
		const infoContainer = document.getElementById('plugins-info');

		// Update plugin list
		if (listContainer) {
			listContainer.innerHTML = renderPluginsList(plugins);
		}

		// Update info bar
		if (infoContainer) {
			infoContainer.textContent = plugins.length + ' plugin(s) installed';
		}

		// If refresh operation, restore refresh button state
		if (isRefresh) {
			const refreshBtn = document.getElementById('refresh-plugins-btn');
			if (refreshBtn) {
				refreshBtn.classList.remove('loading');
				refreshBtn.disabled = false;
			}
		}
	}

	/**
	 * Render plugins list
	 * @param {Array} plugins - Plugin list
	 * @returns {string} HTML string
	 */
	function renderPluginsList(plugins) {
		if (!plugins || plugins.length === 0) {
			return '<div style="text-align: center; padding: 40px 20px; color: var(--vscode-descriptionForeground);">No plugins installed</div>';
		}

		return plugins.map(function(plugin) {
			const displayName = plugin.name || 'Unknown Plugin';
			const description = plugin.description || 'No description available';
			return '<div class="tool-item">' +
				'<input type="checkbox" checked disabled>' +
				'<label>' +
				'<div class="plugin-name">' + displayName + '</div>' +
				'<div class="plugin-description">' + description + '</div>' +
				'</label>' +
				'</div>';
		}).join('');
	}

	/**
	 * Handle refresh button click
	 */
	function handleRefreshPlugins() {
		console.log('[Plugins] Refresh button clicked');
		const refreshBtn = document.getElementById('refresh-plugins-btn');
		if (refreshBtn) {
			// Show loading state
			refreshBtn.classList.add('loading');
			refreshBtn.disabled = true;
		}

		// Send refresh request to backend
		vscode.postMessage({ type: 'refreshPlugins' });
	}

	// Close plugins modal (click on background)
	document.getElementById('pluginsModal').addEventListener('click', function(e) {
		if (e.target === document.getElementById('pluginsModal')) {
			hidePluginsModal();
		}
	});

	// ========== Skills Modal Functions ==========

	/**
	 * Show skills modal
	 * Request skill list from backend
	 */
	function showSkillsModal() {
		console.log('[Skills] showSkillsModal called');
		openModal('skillsModal');
		// Update status to loading
		const statusEl = document.getElementById('skills-status');
		if (statusEl) {
			statusEl.textContent = 'Loading skills...';
		}
		// Request skill list from backend
		console.log('[Skills] Requesting skill list from backend');
		vscode.postMessage({ type: 'getInstalledSkills' });
	}

	/**
	 * Hide skills modal
	 */
	function hideSkillsModal() {
		closeModal('skillsModal');
	}

	/**
	 * Handle refresh skills button click
	 */
	function handleRefreshSkills() {
		console.log('[Skills] Refresh button clicked');
		const refreshBtn = document.getElementById('refresh-skills-btn');
		if (refreshBtn) {
			// Show loading state
			refreshBtn.disabled = true;
		}
		// Update status
		const statusEl = document.getElementById('skills-status');
		if (statusEl) {
			statusEl.textContent = 'Refreshing...';
		}
		// Send refresh request to backend
		vscode.postMessage({ type: 'refreshSkills' });
	}

	/**
	 * Update skills list content
	 * @param {Array} skills - Skill list from backend
	 */
	function updateSkillsList(skills) {
		console.log('[Skills] updateSkillsList called with', skills?.length, 'skills');

		const listContainer = document.getElementById('skillsList');
		const statusEl = document.getElementById('skills-status');

		if (!skills) {
			skills = [];
		}

		// Group skills by scope
		const workspaceSkills = skills.filter(function(s) { return s.scope === 'workspace'; });
		const userSkills = skills.filter(function(s) { return s.scope === 'user'; });
		const pluginSkills = skills.filter(function(s) { return s.scope === 'plugin'; });

		// Update status bar
		if (statusEl) {
			const totalCount = skills.length;
			const scopeCount = (workspaceSkills.length > 0 ? 1 : 0) +
							   (userSkills.length > 0 ? 1 : 0) +
							   (pluginSkills.length > 0 ? 1 : 0);
			statusEl.textContent = 'Loaded ' + totalCount + ' skill(s) across ' + scopeCount + ' scope(s)';
		}

		// Render skills list
		if (listContainer) {
			listContainer.innerHTML = renderSkillsList(workspaceSkills, userSkills, pluginSkills);
		}

		// Restore refresh button state
		const refreshBtn = document.getElementById('refresh-skills-btn');
		if (refreshBtn) {
			refreshBtn.disabled = false;
		}
	}

	/**
	 * Render skills list HTML
	 * @param {Array} workspaceSkills - Workspace scope skills
	 * @param {Array} userSkills - User scope skills
	 * @param {Array} pluginSkills - Plugin scope skills
	 * @returns {string} HTML string
	 */
	function renderSkillsList(workspaceSkills, userSkills, pluginSkills) {
		var html = '';

		// Workspace skills section
		html += '<details class="skill-category" open>';
		html += '<summary class="skill-category-header workspace">';
		html += '<span class="collapse-indicator">▶</span>';
		html += '<span class="category-title">Workspace</span>';
		html += '<span class="category-path">this project only</span>';
		html += '</summary>';
		html += '<div class="skill-category-content">';
		if (workspaceSkills.length === 0) {
			html += '<div class="skill-empty-state">No workspace skills found</div>';
		} else {
			html += renderSkillItems(workspaceSkills, false, false);
		}
		html += '</div></details>';

		// User skills section
		html += '<details class="skill-category" open>';
		html += '<summary class="skill-category-header user">';
		html += '<span class="collapse-indicator">▶</span>';
		html += '<span class="category-title">User Global</span>';
		html += '<span class="category-path">all projects</span>';
		html += '</summary>';
		html += '<div class="skill-category-content">';
		if (userSkills.length === 0) {
			html += '<div class="skill-empty-state">No user skills found</div>';
		} else {
			html += renderSkillItems(userSkills, false, false);
		}
		html += '</div></details>';

		// Plugin skills section (collapsed by default)
		html += '<details class="skill-category">';
		html += '<summary class="skill-category-header plugin">';
		html += '<span class="collapse-indicator">▶</span>';
		html += '<span class="category-title">Plugin Skills</span>';
		html += '<span class="category-count">(' + pluginSkills.length + ')</span>';
		html += '</summary>';
		html += '<div class="skill-category-content">';
		if (pluginSkills.length === 0) {
			html += '<div class="skill-empty-state">No plugin skills found</div>';
		} else {
			html += renderSkillItems(pluginSkills, true, true);
		}
		html += '</div></details>';

		return html;
	}

	/**
	 * Handle copy skill button click
	 * Copies "Use skills: {skillName}" to clipboard
	 */
	function handleCopySkill(event, skillName) {
		event.stopPropagation();  // Prevent triggering skill item click

		var text = 'Use skills: ' + skillName;
		navigator.clipboard.writeText(text).then(function() {
			showCopyFeedback(event.currentTarget);
		}).catch(function(err) {
			console.error('[Skills] Copy failed:', err);
		});
	}

	/**
	 * Show copy success feedback
	 * Changes icon to checkmark, then reverts after 1.5s
	 */
	function showCopyFeedback(button) {
		var icon = button.querySelector('.codicon');
		if (!icon) return;

		icon.classList.remove('codicon-copy');
		icon.classList.add('codicon-check');

		setTimeout(function() {
			icon.classList.remove('codicon-check');
			icon.classList.add('codicon-copy');
		}, 1500);
	}

	/**
	 * Render individual skill items
	 * Click on item copies skill name, toggle button on right for enable/disable
	 * @param {Array} skills - Skills to render
	 * @param {boolean} showPluginBadge - Whether to show plugin badge
	 * @param {boolean} isPlugin - Whether these are plugin skills (not toggleable)
	 * @returns {string} HTML string
	 */
	function renderSkillItems(skills, showPluginBadge, isPlugin) {
		return skills.map(function(skill) {
			var isDisabled = skill.enabled === false;
			var classes = 'skill-item';
			if (skill.isOverridden) {
				classes += ' skill-overridden';
			}
			if (isDisabled) {
				classes += ' is-disabled';
			}

			// Escape skill name for use in onclick handlers
			var escapedSkillName = escapeHtml(skill.name).replace(/'/g, "\\\\'");

			// Container div - click on item also copies
			var html = '<div class="' + classes + '" data-skill-name="' + escapeHtml(skill.name) + '" data-skill-scope="' + skill.scope + '" onclick="handleSkillCopy(event, \\\'' + escapedSkillName + '\\\')">';

			// Main content area
			html += '<div class="skill-content">';

			// First row: skill name + state button (left) | copy button + plugin badge (right)
			html += '<div class="skill-header-row">';

			// Left part: name + state button (merged Enabled/Disabled)
			html += '<div class="skill-header-left">';
			html += '<span class="skill-name-text">' + escapeHtml(skill.name) + '</span>';

			// Single state toggle button for workspace/user skills (shows current state, click to toggle)
			if (!isPlugin) {
				var btnClass = isDisabled ? 'is-disabled' : 'is-enabled';
				var btnText = isDisabled ? 'Disabled' : 'Enabled';
				html += '<button class="skill-state-btn ' + btnClass + '" onclick="handleSkillToggle(event, \\\'' + escapedSkillName + '\\\')">' + btnText + '</button>';
			}
			html += '</div>';

			// Right part: copy button + optional plugin badge
			html += '<div class="skill-header-right">';

			// Plugin badge (if applicable)
			if (showPluginBadge && skill.pluginName) {
				html += '<span class="skill-plugin-badge">' + escapeHtml(skill.pluginName) + '</span>';
			}

			// Copy button for ALL skills (including plugins)
			html += '<button class="skill-copy-btn" onclick="handleSkillCopy(event, \\\'' + escapedSkillName + '\\\')" title="Copy: Use skills: ' + escapeHtml(skill.name) + '">';
			html += '<svg class="icon-clipboard" width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M4 4.5a.5.5 0 0 1 .5-.5h7a.5.5 0 0 1 .5.5v7a.5.5 0 0 1-.5.5h-7a.5.5 0 0 1-.5-.5v-7zM4.5 3A1.5 1.5 0 0 0 3 4.5v7A1.5 1.5 0 0 0 4.5 13h7a1.5 1.5 0 0 0 1.5-1.5v-7A1.5 1.5 0 0 0 11.5 3h-7z"/><path d="M10 1h-4a2 2 0 0 0-2 2h1a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1h1a2 2 0 0 0-2-2z"/></svg>';
			html += '<svg class="icon-check" width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M13.854 3.646a.5.5 0 0 1 0 .708l-7 7a.5.5 0 0 1-.708 0l-3.5-3.5a.5.5 0 1 1 .708-.708L6.5 10.293l6.646-6.647a.5.5 0 0 1 .708 0z"/></svg>';
			html += '</button>';
			html += '</div>';

			html += '</div>'; // end skill-header-row

			// Second row: description
			if (skill.description) {
				html += '<div class="skill-description">' + escapeHtml(skill.description) + '</div>';
			} else {
				html += '<div class="skill-description" style="opacity: 0.5;">No description</div>';
			}

			html += '</div>'; // end skill-content

			html += '</div>'; // end skill-item
			return html;
		}).join('');
	}

	/**
	 * Handle copy - triggered by clicking item or copy button
	 */
	function handleSkillCopy(event, skillName) {
		// Don't copy if state toggle button was clicked
		if (event.target.closest('.skill-state-btn')) {
			return;
		}
		event.stopPropagation();  // Prevent event bubbling

		var text = 'Use skills: ' + skillName;
		navigator.clipboard.writeText(text).then(function() {
			// Find copy button in this skill item and show feedback
			var skillItem = event.currentTarget.closest ? event.currentTarget.closest('.skill-item') : event.currentTarget;
			var copyBtn = skillItem.querySelector('.skill-copy-btn');
			if (copyBtn) {
				copyBtn.classList.add('copied');
				setTimeout(function() {
					copyBtn.classList.remove('copied');
				}, 1500);
			}
			console.log('[Skills] Copied:', text);
		}).catch(function(err) {
			console.error('[Skills] Copy failed:', err);
		});
	}

	/**
	 * Handle toggle button click - enable/disable skill
	 * Only works for workspace and user skills (not plugins)
	 */
	function handleSkillToggle(event, skillName) {
		event.stopPropagation();  // Prevent triggering skill item click (copy)

		// Get skill scope from parent skill-item
		var skillItem = event.target.closest('.skill-item');
		var scope = skillItem.getAttribute('data-skill-scope');

		console.log('[Skills] Toggle skill:', skillName, 'scope:', scope);
		vscode.postMessage({
			type: 'toggleSkillState',
			skillName: skillName,
			scope: scope
		});
	}


	// Close skills modal (click on background)
	document.getElementById('skillsModal').addEventListener('click', function(e) {
		if (e.target === document.getElementById('skillsModal')) {
			hideSkillsModal();
		}
	});

	// ── Hooks management functions ──────────────────────────────────────

	var currentHooks = [];

	function showHooksModal() {
		openModal('hooksModal');
		var status = document.getElementById('hooks-status');
		if (status) { status.textContent = 'Loading hooks...'; }
		vscode.postMessage({ type: 'getConfiguredHooks' });
	}

	function hideHooksModal() {
		closeModal('hooksModal');
	}

	function handleRefreshHooks() {
		var btn = document.getElementById('refresh-hooks-btn');
		if (btn) { btn.disabled = true; btn.textContent = 'Refreshing...'; }
		vscode.postMessage({ type: 'refreshHooks' });
	}

	function updateHooksList(hooks) {
		hooks = hooks || [];
		currentHooks = hooks;

		// Restore refresh button
		var btn = document.getElementById('refresh-hooks-btn');
		if (btn) { btn.disabled = false; btn.textContent = 'Refresh'; }

		// Group by scope: merge project + project-local into "Project"
		var globalHooks = hooks.filter(function(h) { return h.scope === 'global'; });
		var projectHooks = hooks.filter(function(h) { return h.scope === 'project' || h.scope === 'project-local'; });

		// Update status
		var enabledCount = hooks.filter(function(h) { return h.enabled; }).length;
		var statusEl = document.getElementById('hooks-status');
		if (statusEl) {
			statusEl.textContent = hooks.length === 0 ? 'No hooks configured' : 'Loaded ' + hooks.length + ' hook(s)';
		}

		// Toolbar button always shows "Hooks: All" (matching Skills/Plugins behavior)


		// Render list: Project on top, Global on bottom
		var listEl = document.getElementById('hooksList');
		if (listEl) {
			listEl.innerHTML = renderHooksScopeGroup('project', 'Project', '.claude/settings.json', projectHooks, projectHooks.length > 0) +
				renderHooksScopeGroup('global', 'Global', '~/.claude/settings.json', globalHooks, globalHooks.length > 0);
		}
	}

	function renderHooksScopeGroup(scope, title, pathDesc, hooks, openByDefault) {
		var headerClass = (scope === 'global') ? 'user' : 'workspace';
		if (hooks.length === 0) {
			return '<details class="skill-category">' +
				'<summary class="skill-category-header ' + headerClass + '">' +
				'<span class="collapse-indicator">▶</span>' +
				'<span class="category-title">' + escapeHtml(title) + ' (0)</span>' +
				'<span class="category-path">' + escapeHtml(pathDesc) + '</span>' +
				'</summary>' +
				'<div class="skill-category-content"><div style="padding: 8px 12px; font-size: 11px; opacity: 0.5;">No hooks configured</div></div>' +
				'</details>';
		}
		return '<details class="skill-category"' + (openByDefault ? ' open' : '') + '>' +
			'<summary class="skill-category-header ' + headerClass + '">' +
			'<span class="collapse-indicator">▶</span>' +
			'<span class="category-title">' + escapeHtml(title) + ' (' + hooks.length + ')</span>' +
			'<span class="category-path">' + escapeHtml(pathDesc) + '</span>' +
			'</summary>' +
			'<div class="skill-category-content">' +
			hooks.map(function(h) { return renderHookItem(h); }).join('') +
			'</div></details>';
	}

	function renderHookItem(hook) {
		var hookIdSafe = escapeForOnclick(hook.id);
		var isDisabled = !hook.enabled;
		var itemClass = 'skill-item' + (isDisabled ? ' is-disabled' : '');
		// Get primary field based on hook type
		var primaryField = hook.command || hook.url || hook.prompt || '';
		var displayName = hook.description ? escapeHtml(hook.description) : escapeHtml(primaryField);
		var matcherDisplay = hook.matcher ? escapeHtml(hook.matcher) : '(all)';
		// Build type-aware detail display
		var detailLabel = 'cmd';
		var detailValue = primaryField;
		if (hook.type === 'http') {
			detailLabel = 'url';
			detailValue = hook.url || '';
		} else if (hook.type === 'prompt') {
			detailLabel = 'prompt';
			detailValue = hook.prompt || '';
		} else if (hook.type === 'agent') {
			detailLabel = 'agent';
			detailValue = hook.prompt || '';
		}
		var commandDisplay = escapeHtml(detailValue);
		var btnClass = isDisabled ? 'is-disabled' : 'is-enabled';
		var btnText = isDisabled ? 'Disabled' : 'Enabled';

		return '<div class="' + itemClass + '" data-hook-id="' + escapeHtml(hook.id) + '">' +
			'<div class="skill-content">' +
			'<div class="skill-header-row">' +
			'<div class="skill-header-left">' +
			'<span class="skill-name-text">' + escapeHtml(hook.event) + ': ' + displayName + '</span>' +
			'<button class="skill-state-btn ' + btnClass + '" onclick="handleHookToggle(event, \\'' + hookIdSafe + '\\')">' + btnText + '</button>' +
			'</div>' +
			'<div class="skill-header-right">' +
			'<button class="btn outlined" onclick="deleteHook(\\'' + hookIdSafe + '\\')" style="font-size: 10px; padding: 1px 6px; color: var(--vscode-errorForeground);">Delete</button>' +
			'</div>' +
			'</div>' +
			'<div class="skill-description" title="' + commandDisplay + '">' +
			'matcher: ' + matcherDisplay + '  |  ' + detailLabel + ': ' + commandDisplay +
			'</div>' +
			'</div></div>';
	}

	function handleHookToggle(event, hookId) {
		event.stopPropagation();
		vscode.postMessage({ type: 'toggleHookState', hookId: hookId });
	}

	function deleteHook(hookId) {
		// confirm() may not work in VS Code webview — use direct delete
		vscode.postMessage({ type: 'removeHook', hookId: hookId });
	}


	function showHookTemplates() {
		var container = document.getElementById('hookTemplatesContainer');
		var isVisible = container.style.display !== 'none';
		container.style.display = isVisible ? 'none' : 'block';

		if (!isVisible) {
			vscode.postMessage({ type: 'getHookTemplates' });
		}
	}

	function updateHookTemplates(templates) {
		var listEl = document.getElementById('hookTemplatesList');
		if (!listEl) return;
		listEl.innerHTML = templates.map(function(t) {
			return '<div class="skill-item">' +
				'<div class="skill-content">' +
				'<div class="skill-header-row">' +
				'<div class="skill-header-left">' +
				'<span class="skill-name-text">' + escapeHtml(t.name) + '</span>' +
				'<span style="opacity: 0.7; font-size: 11px;">(' + escapeHtml(t.event) + ')</span>' +
				'</div>' +
				'<div class="skill-header-right">' +
				'<button class="btn outlined" onclick="applyHookTemplate(\\'' + escapeForOnclick(t.name) + '\\')" style="font-size: 10px; padding: 1px 8px;">Use</button>' +
				'</div>' +
				'</div>' +
				'<div class="skill-description">' + escapeHtml(t.description) + '</div>' +
				'</div></div>';
		}).join('');
	}

	function applyHookTemplate(templateName) {
		var scopeSelect = document.getElementById('hookTemplateScopeSelect');
		var scope = scopeSelect ? scopeSelect.value : 'project';
		vscode.postMessage({ type: 'applyHookTemplate', templateName: templateName, scope: scope });
		// Hide templates section after applying
		var container = document.getElementById('hookTemplatesContainer');
		if (container) { container.style.display = 'none'; }
	}

	// Close hooks modal (click on background)
	document.getElementById('hooksModal').addEventListener('click', function(e) {
		if (e.target === document.getElementById('hooksModal')) {
			hideHooksModal();
		}
	});

	// ── End Hooks management ──────────────────────────────────────────


		// Model selector functions
		let currentModel = 'opus'; // Default model

		// Model Config panel state (v4.1.8), filled by the 'modelConfig' message.
		// modelConfigModels mirrors PICKER_MODELS (Claude) or AgyModelCatalog (Antigravity).
		let activeEngine = 'claude';
		let agyStatus = { available: false, path: '', version: '', authRequired: false };
		let agyModels = [];
		let modelConfigModels = [];
		let modelEffortByModel = {};
		let modelHiddenList = [];
		let modelConfigOpen = false;

		function requestEngine(engine) {
			vscode.postMessage({ type: 'setEngine', engine: engine });
		}

		function refreshAgyModels() {
			vscode.postMessage({ type: 'refreshAgyModels' });
		}

		function updateAgySetting(key, value) {
			const settings = {};
			settings[key] = value;
			vscode.postMessage({ type: 'updateSettings', settings: settings });
		}

		function updateEnginePlaceholders() {
			const input = document.getElementById('messageInput');
			if (input) {
				input.placeholder = activeEngine === 'agy'
					? 'Type your message to Antigravity...'
					: 'Type your message to Claude Code...';
			}
			const warn = document.getElementById('betaWarningText');
			if (warn) {
				warn.textContent = activeEngine === 'agy'
					? 'In Beta. All Antigravity tools are allowed. Use at your own risk.'
					: 'In Beta. All Claude Code tools are allowed. Use at your own risk.';
			}
		}

		function updateAgyStatusDisplays() {
			const modalStatus = document.getElementById('engineStatus');
			if (modalStatus) {
				if (activeEngine !== 'agy') {
					modalStatus.innerHTML = '';
				} else if (!agyStatus.available) {
					modalStatus.innerHTML = 'agy CLI not found — <a onclick="refreshAgyModels()">re-detect</a>';
				} else if (agyStatus.authRequired) {
					modalStatus.innerHTML = 'Antigravity is not signed in — run "agy" in a terminal, then <a onclick="refreshAgyModels()">re-detect</a>';
				} else {
					const verSuffix = agyStatus.version ? ' v' + escapeHtml(agyStatus.version) : '';
					modalStatus.innerHTML = 'Using Antigravity CLI' + verSuffix;
				}
			}

			const settingsStatus = document.getElementById('agy-detect-status');
			if (settingsStatus) {
				if (!agyStatus.available) {
					settingsStatus.textContent = 'Not found — install with: irm https://antigravity.google/cli/install.ps1 | iex';
				} else if (agyStatus.authRequired) {
					settingsStatus.textContent = 'Detected but not signed in — run "agy" in a terminal';
				} else {
					const verText = agyStatus.version ? ' (v' + agyStatus.version + ')' : '';
					settingsStatus.textContent = 'Detected: ' + (agyStatus.path || 'agy') + verText;
				}
			}
		}

		function agyModelDescription(info) {
			if (info.group === 'claude_gpt') {
				return 'Via agy · uses Claude/GPT Ultra quota';
			}
			if (info.id === 'gemini-4-neon') {
				return 'Fast frontier coding & reasoning · 1M';
			}
			if (info.id === 'gemini-4-carbon') {
				return 'Deep reasoning flagship · 1M';
			}
			if (info.id === 'gemini-4-hydrogen') {
				return 'Lightweight & high-speed · 1M';
			}
			return '1M context';
		}

		function renderAgyModelList() {
			if (activeEngine !== 'agy') {
				return;
			}
			const container = document.getElementById('agyModelList');
			if (!container) {
				return;
			}
			const geminiItems = agyModels.filter(function(m) { return m.group !== 'claude_gpt'; });
			const claudeItems = agyModels.filter(function(m) { return m.group === 'claude_gpt'; });

			function renderItem(info) {
				const id = info.id;
				const label = info.label || id;
				const desc = agyModelDescription(info);
				const checked = id === currentModel ? ' checked' : '';
				const radioId = 'model-agy-' + escapeHtml(id);
				return '<div class="tool-item" data-model="' + escapeHtml(id) + '" onclick="selectModel(\\'' + escapeForOnclick(id) + '\\')">' +
					'<input type="radio" name="model" id="' + radioId + '" value="' + escapeHtml(id) + '"' + checked + '>' +
					'<label for="' + radioId + '">' +
						'<div class="model-title">' + escapeHtml(label) + '</div>' +
						'<div class="model-description">' + escapeHtml(desc) + '</div>' +
					'</label>' +
				'</div>';
			}

			let html = '';
			geminiItems.forEach(function(info) { html += renderItem(info); });
			if (claudeItems.length > 0) {
				html += '<div class="model-group-label">Claude Models (Google Quota)</div>';
				claudeItems.forEach(function(info) { html += renderItem(info); });
			}
			container.innerHTML = html;
		}

		function getModelRadioId(model) {
			if (activeEngine === 'agy') {
				return 'model-agy-' + model;
			}
			if (model === 'claude-fable-5-2') { return 'model-fable-5-2'; }
			if (model === 'claude-fable-5-1') { return 'model-fable-5-1'; }
			if (model === 'claude-fable-5') { return 'model-fable-5'; }
			if (model === 'claude-opus-5-5') { return 'model-opus-5-5'; }
			if (model === 'claude-opus-5') { return 'model-opus-5'; }
			if (model === 'claude-opus-4-8') { return 'model-opus-4-8'; }
			if (model === 'claude-opus-4-7') { return 'model-opus-4-7'; }
			if (model === 'claude-opus-4-6') { return 'model-opus-4-6'; }
			if (model === 'claude-opus-4-5-20251101') { return 'model-opus-4-5'; }
			if (model === 'claude-sonnet-5-5') { return 'model-sonnet-5-5'; }
			if (model === 'claude-sonnet-5') { return 'model-sonnet-5'; }
			if (model === 'claude-sonnet-4-6') { return 'model-sonnet-4-6'; }
			if (model === 'claude-sonnet-4-5-20250929') { return 'model-sonnet-4-5'; }
			if (model === 'claude-haiku-5-5') { return 'model-haiku-5-5'; }
			if (model === 'claude-haiku-4-5-20251001') { return 'model-haiku-4-5'; }
			return 'model-' + model;
		}

		function showModelSelector() {
			openModal('modelModal');
			renderAgyModelList();
			// Select the current model radio button
			const radioButton = document.getElementById(getModelRadioId(currentModel));
			if (radioButton) {
				radioButton.checked = true;
			}
			updateModelPopoverLayout();
			renderModelPicker();
		}

		function hideModelModal() {
			closeModal('modelModal');
			closeModelConfig();
		}

		// Show compute mode selection modal
		function showModeSelector() {
			openModal('modeModal');
			// Update radio button checked state
			const radioButton = document.getElementById('mode-' + currentMode);
			if (radioButton) {
				radioButton.checked = true;
			}
		}

		// Hide compute mode selection modal
		function hideModeModal() {
			closeModal('modeModal');
		}

		// Select compute mode
		function selectMode(mode) {
			currentMode = mode;

			// Update display text
			const displayNames = {
				'auto': 'Auto',
				'max': 'Max'
			};
			document.getElementById('selectedMode').textContent = displayNames[mode];

			// Update radio button
			const radioButton = document.getElementById('mode-' + mode);
			if (radioButton) {
				radioButton.checked = true;
			}

			// Save to localStorage
			localStorage.setItem('selectedMode', mode);

			// Notify backend (backend will show notification)
			vscode.postMessage({
				type: 'selectMode',
				mode: mode
			});

			// Hide modal
			hideModeModal();
		}

		// Read the currently selected subagent model (fallback to Sonnet 5.5)
		function getSelectedSubagentModel() {
			const radioOpus55 = document.getElementById('subagent-model-opus55');
			if (radioOpus55 && radioOpus55.checked) {
				return 'claude-opus-5-5';
			}
			const radio5 = document.getElementById('subagent-model-5');
			if (radio5 && radio5.checked) {
				return 'claude-sonnet-5';
			}
			return 'claude-sonnet-5-5';
		}

		// Show/hide the subagent model picker based on checkbox state
		function updateSubagentModelOptionsVisibility(isChecked) {
			const options = document.getElementById('subagent-model-options');
			if (options) {
				options.style.display = isChecked ? 'block' : 'none';
			}
		}

		// Handle subagent enhancement toggle (independent logic)
		function toggleEnhanceSubagents() {
			const checkbox = document.getElementById('enhance-subagents');
			if (!checkbox) return;

			const isChecked = checkbox.checked;
			const model = getSelectedSubagentModel();

			// Save to localStorage
			localStorage.setItem('enhanceSubagents', isChecked.toString());
			localStorage.setItem('subagentModel', model);

			// Toggle the model picker visibility
			updateSubagentModelOptionsVisibility(isChecked);

			// Notify backend (independent message)
			vscode.postMessage({
				type: 'updateSubagentMode',
				enabled: isChecked,
				model: model
			});
		}

		// Handle subagent model radio change (only meaningful while enhancement is enabled)
		function selectSubagentModel(model) {
			localStorage.setItem('subagentModel', model);

			const checkbox = document.getElementById('enhance-subagents');
			const isChecked = checkbox ? checkbox.checked : false;

			// Only push to backend when enhancement is currently enabled
			if (isChecked) {
				vscode.postMessage({
					type: 'updateSubagentMode',
					enabled: true,
					model: model
				});
			}
		}

		// Slash commands modal functions
		function showSlashCommandsModal() {
			openModal('slashCommandsModal');
			// Request custom commands from extension
			vscode.postMessage({ type: 'getCustomCommands' });
		}

		function hideSlashCommandsModal() {
			closeModal('slashCommandsModal');
		}

		// Thinking intensity modal functions
		function showThinkingIntensityModal() {
			// Request current settings from VS Code first
			vscode.postMessage({
				type: 'getSettings'
			});
			openModal('thinkingIntensityModal');
		}

		function hideThinkingIntensityModal() {
			closeModal('thinkingIntensityModal');
		}

		// Language modal functions
		function showLanguageModal() {
			// If already enabled and user clicks label, show modal again
			const labelElement = document.getElementById('languageModeLabel');
			if (labelElement && labelElement.textContent !== 'Language Mode') {
				openModal('languageModal');
				return;
			}

			// Request current settings from VS Code first
			vscode.postMessage({
				type: 'getSettings'
			});
			openModal('languageModal');
		}

		function hideLanguageModal() {
			const modal = document.getElementById('languageModal');
			modal.classList.add('modal-closing');
			setTimeout(() => {
				modal.style.display = 'none';
				modal.classList.remove('modal-closing');
			}, 200);
		}

		function selectLanguage(lang) {
			selectedLanguage = lang;
			const toggleLabel = document.getElementById('languageModeLabel');
			
			// Update label with selected language
			const languageNames = {
				'zh': '中文',
				'es': 'Español',
				'ar': 'العربية',
				'fr': 'Français',
				'de': 'Deutsch',
				'ja': '日本語',
				'ko': '한국어'
			};
			
			if (toggleLabel && languageNames[lang]) {
				toggleLabel.textContent = languageNames[lang];
			}
			
			// Check the radio button
			const radioElement = document.getElementById('language-' + lang);
			if (radioElement) {
				radioElement.checked = true;
			}
			
			// Save to settings
			vscode.postMessage({
				type: 'updateSettings',
				settings: {
					'language.enabled': true,
					'language.selected': lang
				}
			});
			
			hideLanguageModal();
		}

		// Toggle "communicate only" mode
		function toggleOnlyCommunicate() {
			const checkbox = document.getElementById('onlyCommunicateCheckbox');
			if (!checkbox) return;

			// Toggle checkbox state (because clicking the label container)
			checkbox.checked = !checkbox.checked;
			onlyCommunicateEnabled = checkbox.checked;

			// Update description text with fade in/out effect
			const descriptionEl = document.getElementById('languageModalDescription');
			if (descriptionEl) {
				descriptionEl.style.opacity = '0.5';
				setTimeout(() => {
					descriptionEl.textContent = onlyCommunicateEnabled
						? 'The language for CC to communicate only.'
						: 'The language for CC to communicate & write code-comments.';
					descriptionEl.style.opacity = '1';
				}, 150);
			}

			// Save settings to VS Code
			vscode.postMessage({
				type: 'updateSettings',
				settings: {
					'language.onlyCommunicate': onlyCommunicateEnabled
				}
			});
		}

		function saveThinkingIntensity() {
			const thinkingSlider = document.getElementById('thinkingIntensitySlider');
			const intensityValues = ['think', 'think-hard', 'think-harder', 'ultrathink', 'sequential-thinking'];
			const thinkingIntensity = intensityValues[thinkingSlider.value] || 'think';

			// Save thinking mode settings to VS Code
			vscode.postMessage({
				type: 'updateSettings',
				settings: {
					'thinking.enabled': true,
					'thinking.intensity': thinkingIntensity
				}
			});
		}

		function updateThinkingModeToggleName(intensityValue) {
			const intensityNames = ['Think', 'Think Hard', 'Think Harder', 'Ultrathink', 'Sequential (MCP)'];
			const modeName = intensityNames[intensityValue] || 'Think';
			const toggleLabel = document.getElementById('thinkingModeLabel');
			if (toggleLabel) {
				toggleLabel.textContent = modeName + ' Mode';
			}
		}

		function updateThinkingIntensityDisplay(value) {
			// Update label highlighting for thinking intensity modal
			for (let i = 0; i < 5; i++) {
				const label = document.getElementById('thinking-label-' + i);
				if (i == value) {
					label.classList.add('active');
				} else {
					label.classList.remove('active');
				}
			}
			
			// Don't update toggle name until user confirms
		}

		function setThinkingIntensityValue(value) {
			// Set slider value for thinking intensity modal
			document.getElementById('thinkingIntensitySlider').value = value;
			
			// Update visual state
			updateThinkingIntensityDisplay(value);
		}

		function confirmThinkingIntensity() {
			// Get the current slider value
			const currentValue = document.getElementById('thinkingIntensitySlider').value;
			
			// Update the toggle name with confirmed selection
			updateThinkingModeToggleName(currentValue);
			
			// Save the current intensity setting
			saveThinkingIntensity();
			
			// Close the modal
			hideThinkingIntensityModal();
		}

		// WSL Alert functions
		function showWSLAlert() {
			const alert = document.getElementById('wslAlert');
			if (alert) {
				alert.style.display = 'block';
			}
		}

		function dismissWSLAlert() {
			const alert = document.getElementById('wslAlert');
			if (alert) {
				alert.style.display = 'none';
			}
			// Send dismiss message to extension to store in globalState
			vscode.postMessage({
				type: 'dismissWSLAlert'
			});
		}

		function openWSLSettings() {
			// Dismiss the alert
			dismissWSLAlert();
			
			// Open settings modal
			toggleSettings();
		}

		function executeSlashCommand(command) {
			// Hide command selection modal
			hideSlashCommandsModal();

			// Clear input field
			messageInput.value = '';

			// Send command to VS Code backend for execution
			vscode.postMessage({
				type: 'executeSlashCommand',
				command: command
			});

			// Don't show message here, backend will send output type message via _executeSlashCommand
		}

		function handleCustomCommandKeydown(event) {
			if (event.key === 'Enter') {
				event.preventDefault();
				const customCommand = event.target.value.trim();
				if (customCommand) {
					executeSlashCommand(customCommand);
					// Clear the input for next use
					event.target.value = '';
				}
			}
		}

		// Custom Commands Functions
		let customCommands = [];

		function showCustomCommandsModal() {
			openModal('customCommandsModal');
			// Request current custom commands from extension
			vscode.postMessage({ type: 'getCustomCommands' });
		}

		function hideCustomCommandsModal() {
			closeModal('customCommandsModal');
			clearCommandForm();
		}

		function clearCommandForm() {
			document.getElementById('commandId').value = '';
			document.getElementById('commandName').value = '';
			document.getElementById('commandDescription').value = '';
			document.getElementById('commandValue').value = '';
			document.getElementById('commandIcon').value = '';
		}

		function saveCustomCommand() {
			const command = {
				id: document.getElementById('commandId').value || null,
				name: document.getElementById('commandName').value.trim(),
				description: document.getElementById('commandDescription').value.trim(),
				command: document.getElementById('commandValue').value.trim(),
				icon: document.getElementById('commandIcon').value.trim() || '⚡'
			};

			// Validate inputs
			if (!command.name || !command.description || !command.command) {
				alert('Please fill in all required fields');
				return;
			}

			// Send to extension
			vscode.postMessage({
				type: 'saveCustomCommand',
				command: command
			});

			// Clear form
			clearCommandForm();
		}

		function editCustomCommand(commandId) {
			const command = customCommands.find(c => c.id === commandId);
			if (command) {
				document.getElementById('commandId').value = command.id;
				document.getElementById('commandName').value = command.name;
				document.getElementById('commandDescription').value = command.description;
				document.getElementById('commandValue').value = command.command;
				document.getElementById('commandIcon').value = command.icon || '';
			}
		}

		function deleteCustomCommand(commandId) {
			console.log('[deleteCustomCommand] Delete button clicked, command ID:', commandId);
			console.log('[deleteCustomCommand] Function type:', typeof deleteCustomCommand);
			console.log('[deleteCustomCommand] Function on window:', typeof window.deleteCustomCommand);

			try {
				// Direct delete without confirmation (for testing)
				console.log('[deleteCustomCommand] Sending delete message to backend');
				vscode.postMessage({
					type: 'deleteCustomCommand',
					commandId: commandId
				});
			} catch (error) {
				console.error('[deleteCustomCommand] Error deleting command:', error);
			}
		}

		function executeCustomCommand(command) {
			vscode.postMessage({
				type: 'executeCustomCommand',
				command: command
			});
			// Close modals
			hideSlashCommandsModal();
			addMessage('user', \`Executing custom command: \${command}. Check the terminal output and return when ready.\`, 'assistant');
		}

		function displayCustomCommands(commands) {
			customCommands = commands;
			
			// Update the list in the management modal
			const existingCommandsList = document.getElementById('existingCommandsList');
			if (existingCommandsList) {
				if (commands.length === 0) {
					existingCommandsList.innerHTML = '<p style="font-size: 11px; color: var(--vscode-descriptionForeground); text-align: center; padding: 20px;">No custom commands yet. Add your first command above!</p>';
				} else {
					existingCommandsList.innerHTML = commands.map(cmd => \`
						<div style="display: flex; align-items: center; justify-content: space-between; padding: 8px; margin-bottom: 4px; background: var(--vscode-editor-background); border: 1px solid var(--vscode-panel-border); border-radius: 4px;">
							<div style="display: flex; align-items: center; gap: 8px;">
								<span style="font-size: 16px;">\${escapeHtml(cmd.icon || '⚡')}</span>
								<div>
									<div style="font-size: 12px; font-weight: 600;">/\${escapeHtml(cmd.name)}</div>
									<div style="font-size: 11px; color: var(--vscode-descriptionForeground);">\${escapeHtml(cmd.description)}</div>
									<div style="font-size: 10px; color: var(--vscode-descriptionForeground); font-family: monospace; margin-top: 2px;">\${escapeHtml(cmd.command)}</div>
								</div>
							</div>
							<div style="display: flex; gap: 4px;">
								<button onclick="editCustomCommand('\${escapeForOnclick(cmd.id)}')" style="padding: 4px 8px; font-size: 11px; background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); border: none; border-radius: 2px; cursor: pointer;">Edit</button>
								<button onclick="deleteCustomCommand('\${escapeForOnclick(cmd.id)}')" style="padding: 4px 8px; font-size: 11px; background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); border: none; border-radius: 2px; cursor: pointer;">Delete</button>
							</div>
						</div>
					\`).join('');
				}
			}

			// Update the list in the slash commands modal
			const customCommandsList = document.getElementById('customCommandsList');
			const customCommandsSection = document.getElementById('customCommandsSection');
			if (customCommandsList && customCommandsSection) {
				if (commands.length > 0) {
					customCommandsSection.style.display = 'block';
					customCommandsList.innerHTML = commands.map(cmd => \`
						<div class="slash-command-item" onclick="executeCustomCommand('\${escapeForOnclick(cmd.command)}')">
							<div class="slash-command-icon">\${escapeHtml(cmd.icon || '⚡')}</div>
							<div class="slash-command-content">
								<div class="slash-command-title">/\${escapeHtml(cmd.name)}</div>
								<div class="slash-command-description">\${escapeHtml(cmd.description)}</div>
							</div>
						</div>
					\`).join('');
				} else {
					customCommandsSection.style.display = 'none';
				}
			}
		}

		function openModelTerminal() {
			vscode.postMessage({
				type: 'openModelTerminal'
			});
			hideModelModal();
		}

		// Model display names (single definition for the entire UI)
		const modelDisplayNames = {
			'opus': 'Opus',
			'claude-fable-5-2': 'Fable 5.2',
			'claude-fable-5-1': 'Fable 5.1',
			'claude-fable-5': 'Fable 5',
			'claude-opus-5-5': 'Opus 5.5',
			'claude-opus-5': 'Opus 5',
			'claude-opus-4-8': 'Opus 4.8',
			'claude-opus-4-7': 'Opus 4.7',
			'claude-opus-4-6': 'Opus 4.6',
			'claude-opus-4-5-20251101': 'Opus 4.5',           // Kept for historical sessions
			'opusplan': 'Opus Plan',
			'sonnet': 'Sonnet',
			'claude-sonnet-5-5': 'Sonnet 5.5',
			'claude-sonnet-5': 'Sonnet 5',
			'claude-sonnet-4-6': 'Sonnet 4.6',
			'claude-sonnet-4-5-20250929': 'Sonnet 4.5',
			'claude-haiku-5-5': 'Haiku 5.5',
			'claude-haiku-4-5-20251001': 'Haiku 4.5',
			'default': 'Default'
		};

		function selectModel(model, fromBackend = false) {
			currentModel = model;

			// Update display text (model name plus its effort level, if set)
			updateModelButtonLabel();
			// The "In use" lock in the Config panel follows the selected model
			renderModelPicker();
			renderModelConfig();
			// Refresh blue quota ring group immediately when switching Gemini <-> Claude/GPT in agy mode
			updateContextIndicator();

			// Only send model selection to VS Code extension when not triggered from backend
			if (!fromBackend) {
				vscode.postMessage({
					type: 'selectModel',
					model: model
				});

				// Save user preference (Claude engine only; agy engine is persisted in workspaceState)
				if (activeEngine === 'claude') {
					localStorage.setItem('selectedModel', model);
				}
			}

			// If modal is open, update radio button state
			const radioButton = document.getElementById(getModelRadioId(model));
			if (radioButton) {
				radioButton.checked = true;
			}

			hideModelModal();
		}

		// Initialize model display (without sending message)
		currentModel = 'claude-sonnet-4-6';  // Default to Sonnet 4.6
		document.getElementById('selectedModel').textContent = modelDisplayNames[currentModel];

		// Close model modal when clicking outside
		document.getElementById('modelModal').addEventListener('click', (e) => {
			if (e.target === document.getElementById('modelModal')) {
				hideModelModal();
			}
		});

		// ===== Model Config panel: per-model visibility + effort =====
		// Side by side needs picker 400 + gap 12 + config 440 + margins (see index.ts)
		const MODEL_CONFIG_SIDE_BY_SIDE_MIN = 880;
		// Levels and tips follow docs/md/claude-code/model-config.md ("Choose an effort level")
		const EFFORT_LEVEL_OPTIONS = [
			{ id: 'auto', short: 'Auto', full: 'Auto', tip: "Don't pass --effort. The CLI uses the level saved with /effort for this model, otherwise the model default." },
			{ id: 'low', short: 'Low', full: 'Low', tip: 'Short, scoped, latency-sensitive tasks.' },
			{ id: 'medium', short: 'Med', full: 'Medium', tip: 'Cost-sensitive work that can trade off some intelligence.' },
			{ id: 'high', short: 'High', full: 'High', tip: 'Balances token usage and intelligence.' },
			{ id: 'xhigh', short: 'xHigh', full: 'xHigh', tip: 'Deeper reasoning at higher token spend.' },
			{ id: 'max', short: 'Max', full: 'Max', tip: 'Deepest reasoning. May show diminishing returns and overthink.' }
		];

		function effortLevelLabel(level) {
			const opt = EFFORT_LEVEL_OPTIONS.find(function(o) { return o.id === level; });
			return opt ? opt.full : level;
		}

		function getModelEffort(model) {
			return modelEffortByModel[model] || 'auto';
		}

		function isEffortAllowed(info, level) {
			if (Array.isArray(info.efforts)) {
				return level === 'auto' || info.efforts.indexOf(level) !== -1;
			}
			if (info.efforts === null) {
				return level === 'auto';
			}
			if (info.effort === 'none' || info.effort === 'cli') {
				return level === 'auto';
			}
			return !(info.effort === 'no-xhigh' && level === 'xhigh');
		}

		function updateModelButtonLabel() {
			const label = document.getElementById('selectedModel');
			let name;
			let prefix = '';
			if (activeEngine === 'agy') {
				const found = agyModels.find(function(m) { return m.id === currentModel; });
				name = (found && found.label) || currentModel;
				prefix = '<span class="engine-badge">✦</span> ';
			} else {
				name = modelDisplayNames[currentModel] || currentModel;
			}
			const level = getModelEffort(currentModel);
			label.innerHTML = prefix + escapeHtml(name) + (level === 'auto'
				? ''
				: ' <span class="model-effort-suffix">· ' + escapeHtml(effortLevelLabel(level)) + '</span>');
		}

		function updateModelPopoverLayout() {
			const group = document.getElementById('modelPopoverGroup');
			group.classList.toggle('stacked', window.innerWidth < MODEL_CONFIG_SIDE_BY_SIDE_MIN);
			group.classList.toggle('config-open', modelConfigOpen);
			document.getElementById('modelConfigBtn').setAttribute('aria-pressed', String(modelConfigOpen));
		}
		window.addEventListener('resize', updateModelPopoverLayout);

		// Hide rows, add effort tags and the "N hidden" footer on the active picker list
		function renderModelPicker(flashModel) {
			const hidden = new Set(modelHiddenList);
			const listSelector = activeEngine === 'agy'
				? '#agyModelList .tool-item[data-model]'
				: '#claudeModelList .tool-item[data-model]';
			document.querySelectorAll(listSelector).forEach(function(item) {
				const model = item.getAttribute('data-model');
				// The model in use stays listed even if another window hid it
				item.classList.toggle('model-hidden', hidden.has(model) && model !== currentModel);
				const level = getModelEffort(model);
				let tag = item.querySelector('.model-effort-tag');
				if (level === 'auto') {
					if (tag) { tag.remove(); }
					return;
				}
				if (!tag) {
					tag = document.createElement('span');
					tag.className = 'model-effort-tag';
					tag.title = 'Effort level';
					item.appendChild(tag);
				}
				tag.textContent = effortLevelLabel(level);
				if (flashModel === model) {
					const flashed = tag;
					flashed.classList.add('flash');
					setTimeout(function() { flashed.classList.remove('flash'); }, 450);
				}
			});

			const hiddenSelector = activeEngine === 'agy'
				? '#agyModelList .tool-item.model-hidden'
				: '#claudeModelList .tool-item.model-hidden';
			const hiddenCount = document.querySelectorAll(hiddenSelector).length;
			const footer = document.getElementById('modelPickerFooter');
			if (!hiddenCount) {
				footer.innerHTML = '';
				return;
			}
			footer.innerHTML = '<span>' + hiddenCount + ' model' + (hiddenCount > 1 ? 's' : '') + ' hidden</span>' +
				(modelConfigOpen ? '' : '<button class="model-config-link" onclick="openModelConfig()">Show in Config</button>');
		}

		function modelConfigSubLine(info) {
			if (activeEngine === 'agy') {
				return info.group === 'claude_gpt' ? 'Via agy · Claude/GPT quota' : 'Via agy · Gemini quota';
			}
			if (info.effort === 'none') { return 'No effort support'; }
			if (info.effort === 'cli') { return 'Follows CLI setting'; }
			if (info.id === 'opusplan') { return 'Both phases'; }
			return info.defaultEffort ? 'Default ' + effortLevelLabel(info.defaultEffort) : '';
		}

		function renderModelConfig() {
			const body = document.getElementById('modelConfigBody');
			if (!body) { return; }
			const hidden = new Set(modelHiddenList);
			let html = '';
			modelConfigModels.forEach(function(info) {
				const model = info.id;
				const name = (activeEngine === 'agy' && info.label) ? info.label : (modelDisplayNames[model] || model);
				const shown = !hidden.has(model);
				const lock = model === currentModel ? 'In use' : (model === 'default' ? 'Always shown' : '');
				html += '<div class="model-cfg-row' + (shown ? '' : ' is-hidden') + '">' +
					'<button class="model-visibility-switch" role="switch" aria-checked="' + shown + '"' +
					' aria-label="Show ' + escapeHtml(name) + ' in model list"' +
					(lock ? ' disabled title="' + escapeHtml(lock) + ' - cannot be hidden"' : ' title="Show in model list"') +
					' data-toggle-model="' + escapeHtml(model) + '"></button>' +
					'<div class="model-cfg-text"><div class="model-cfg-name">' + escapeHtml(name) +
					(lock ? '<span class="model-cfg-badge">' + escapeHtml(lock) + '</span>' : '') + '</div>' +
					'<div class="model-cfg-sub">' + escapeHtml(modelConfigSubLine(info)) + '</div></div>';

				if (info.efforts === null) {
					html += '<div class="model-effort-none">Fixed by model</div>';
				} else if (info.effort === 'none' || info.effort === 'cli') {
					html += '<div class="model-effort-none">' + (info.effort === 'none' ? 'Not available' : 'Set with /effort') + '</div>';
				} else {
					const current = getModelEffort(model);
					html += '<div class="model-effort-seg" role="radiogroup" aria-label="Effort for ' + escapeHtml(name) + '">';
					EFFORT_LEVEL_OPTIONS.forEach(function(opt) {
						const allowed = isEffortAllowed(info, opt.id);
						const tip = allowed ? opt.tip : (activeEngine === 'agy' ? 'Not available on ' + name : 'Not available on ' + name + ' (runs as High)');
						html += '<button role="radio" aria-checked="' + (current === opt.id) + '"' +
							' class="' + (opt.id === 'auto' ? 'auto' : '') + (current === opt.id ? ' on' : '') + '"' +
							(allowed ? '' : ' disabled') + ' title="' + escapeHtml(tip) + '"' +
							' data-model="' + escapeHtml(model) + '" data-level="' + opt.id + '">' + opt.short + '</button>';
					});
					html += '</div>';
				}
				html += '</div>';
			});
			body.innerHTML = html;

			const shownCount = modelConfigModels.filter(function(info) { return !hidden.has(info.id); }).length;
			document.getElementById('modelConfigCount').textContent = shownCount + ' of ' + modelConfigModels.length + ' models shown';
		}

		function openModelConfig() {
			modelConfigOpen = true;
			updateModelPopoverLayout();
			renderModelConfig();
			renderModelPicker();
			// Refresh from the extension: the env override may have changed on disk
			vscode.postMessage({ type: 'getModelConfig' });
		}

		// CLAUDE_CODE_EFFORT_LEVEL outranks the CLI's own per-model levels. The extension
		// clears it for models with an explicit level here, so it only affects models on Auto.
		function renderEffortEnvNote(override) {
			const note = document.getElementById('modelConfigEnvNote');
			if (!override || !override.value) {
				note.style.display = 'none';
				note.textContent = '';
				return;
			}
			note.textContent = 'CLAUDE_CODE_EFFORT_LEVEL=' + override.value + ' is set in ' + override.source +
				'. Models on Auto run at this level; levels picked here still apply.';
			note.style.display = '';
		}

		function closeModelConfig() {
			modelConfigOpen = false;
			updateModelPopoverLayout();
			renderModelPicker();
		}

		function toggleModelConfig() {
			if (modelConfigOpen) {
				closeModelConfig();
			} else {
				openModelConfig();
			}
		}

		// Config panel's close button: in stacked mode it is the only visible card, so close everything
		function closeModelConfigPanel() {
			if (document.getElementById('modelPopoverGroup').classList.contains('stacked')) {
				hideModelModal();
			} else {
				closeModelConfig();
			}
		}

		// Changes are applied locally right away; the backend echoes the saved state back
		function setModelEffort(model, level) {
			if (level === 'auto') {
				delete modelEffortByModel[model];
			} else {
				modelEffortByModel[model] = level;
			}
			renderModelConfig();
			renderModelPicker(model);
			updateModelButtonLabel();
			vscode.postMessage({ type: 'setModelEffort', model: model, level: level });
		}

		function toggleModelHidden(model) {
			const hide = modelHiddenList.indexOf(model) === -1;
			modelHiddenList = hide
				? modelHiddenList.concat([model])
				: modelHiddenList.filter(function(m) { return m !== model; });
			renderModelConfig();
			renderModelPicker();
			vscode.postMessage({ type: 'setModelHidden', model: model, hidden: hide });
		}

		function resetModelConfig() {
			modelEffortByModel = {};
			// Older models go back to hidden, matching the backend's reset
			modelHiddenList = modelConfigModels
				.filter(function(info) { return info.defaultHidden; })
				.map(function(info) { return info.id; });
			renderModelConfig();
			renderModelPicker();
			updateModelButtonLabel();
			vscode.postMessage({ type: 'resetModelConfig' });
		}

		document.getElementById('modelConfigBody').addEventListener('click', function(e) {
			const toggle = e.target.closest('[data-toggle-model]');
			if (toggle) {
				if (!toggle.disabled) { toggleModelHidden(toggle.getAttribute('data-toggle-model')); }
				return;
			}
			const seg = e.target.closest('[data-level]');
			if (seg && !seg.disabled) {
				setModelEffort(seg.getAttribute('data-model'), seg.getAttribute('data-level'));
			}
		});

		// Esc: collapse the Config panel first, then close the picker
		document.addEventListener('keydown', function(e) {
			if (e.key !== 'Escape' || document.getElementById('modelModal').style.display !== 'flex') { return; }
			if (modelConfigOpen) {
				closeModelConfig();
			} else {
				hideModelModal();
			}
		});

		// Stop button functions
		function showStopButton() {
			document.getElementById('stopBtn').style.display = 'flex';
		}

		function hideStopButton() {
			document.getElementById('stopBtn').style.display = 'none';
		}

		function stopRequest() {
			vscode.postMessage({
				type: 'stopRequest'
			});
			// Don't hide immediately - wait for setProcessing(false) from backend
			// This ensures the button stays visible if the process is still running
		}

		// Disable/enable buttons during processing
		function disableButtons() {
			const sendBtn = document.getElementById('sendBtn');
			if (sendBtn) sendBtn.disabled = true;
		}

		function enableButtons() {
			const sendBtn = document.getElementById('sendBtn');
			if (sendBtn) sendBtn.disabled = false;
		}

		// Copy message content function
		function copyMessageContent(messageDiv) {
			const contentDiv = messageDiv.querySelector('.message-content');
			if (contentDiv) {
				// Get text content
				let text = contentDiv.innerText || contentDiv.textContent;

				// Clean up excessive line breaks: replace 3+ consecutive newlines with 2
				text = text.replace(/\\n{3,}/g, '\\n\\n');
				// Trim leading/trailing whitespace
				text = text.trim();

				// Copy to clipboard
				navigator.clipboard.writeText(text).then(() => {
					// Show brief feedback
					const copyBtn = messageDiv.querySelector('.copy-btn');
					const originalHtml = copyBtn.innerHTML;
					copyBtn.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/></svg>';
					copyBtn.style.color = '#4caf50';
					
					setTimeout(() => {
						copyBtn.innerHTML = originalHtml;
						copyBtn.style.color = '';
					}, 1000);
				}).catch(err => {
					console.error('Failed to copy message:', err);
				});
			}
		}

		window.addEventListener('message', event => {
			const message = event.data;

			// Track all message types (for debugging)
			if (message.type !== 'updateTokens') {  // Exclude frequent token update messages
				console.log('[MessageTrace] Received:', message.type, 'messagesDiv children:', messagesDiv.children.length);
			}

			switch (message.type) {
				case 'ready':
					addMessage(message.data, 'system');
					updateStatusWithTotals();
					break;
					
				case 'output':
					if (message.data.trim()) {
						// Escape HTML in Claude output to prevent angle brackets from being treated as tags (e.g., <example> would disappear)
						const escapedClaudeOutput = escapeHtml(message.data);
						const msgEl = addMessage(parseSimpleMarkdown(escapedClaudeOutput, imagePathMap), 'claude', message.engine);
						if (msgEl && message.data.startsWith('⛔ Antigravity blocked:')) {
							msgEl.classList.add('message-denied');
						}
						// Removed token display per user request
					}
					updateStatusWithTotals();
					break;
					
				case 'userInput':
					if (message.data.trim()) {
						// Escape HTML in user messages to prevent angle brackets from being treated as tags (e.g., <div> would disappear)
						const escapedUserInput = escapeHtml(message.data);
						addMessage(parseSimpleMarkdown(escapedUserInput, imagePathMap), 'user');
					}
					break;
					
				case 'loading':
					addMessage(message.data, 'system');
					updateStatusWithTotals();
					break;

				case 'compactStart':
					// New compact start message: set Processing state and show compacting prompt
					// Don't clear message list, just append compacting message after existing messages
					console.log('[Compact] compactStart received');

					// Set Processing state
					isProcessing = true;
					startRequestTimer();
					showStopButton();
					disableButtons();
					updateStatusWithTotals();

					// Show compacting message (append after existing messages)
					showCompactingMessage('Compacting conversation...');
					break;

				case 'compactingStart':
					// Deprecated: kept for backward compatibility
					console.log('[Deprecated] compactingStart received');
					break;

				case 'compactingEnd':
					// Compacting finished, remove compacting message
					console.log('[Compact] compactingEnd received');
					hideCompactingMessage();
					break;

				case 'compactComplete':
					// Compacting fully complete: clear message list, show summary
					// This message is sent after summary is generated
					console.log('[Compact] compactComplete received with summary');

					// First stop Processing state (avoid delay)
					isProcessing = false;
					stopRequestTimer();
					hideStopButton();
					enableButtons();

					// Clear message list (including compacting message)
					messagesDiv.innerHTML = '';
					hideSessionInfo();

					// Show compact summary
					if (message.summary) {
						// Escape HTML to prevent angle brackets from being treated as tags
						const escapedSummary = escapeHtml(message.summary);
						addMessage(parseSimpleMarkdown(escapedSummary, imagePathMap), 'claude');
					}

					// Reset statistics
					totalCost = 0;
					totalTokensInput = 0;
					totalTokensOutput = 0;
					requestCount = 0;
					lastContextTokens = 0;
					updateStatusWithTotals();

					// Reset context indicator (unknown until next real usage arrives)
					updateContextIndicator();
					break;

				case 'setProcessing':
					console.log('[Compact] setProcessing received:', message.data, 'messagesDiv children:', messagesDiv.children.length);
					isProcessing = message.data;
					if (isProcessing) {
						startRequestTimer();
						showStopButton();
						disableButtons();
					} else {
						stopRequestTimer();
						hideStopButton();
						enableButtons();
					}
					updateStatusWithTotals();
					console.log('[Compact] setProcessing done, messagesDiv children:', messagesDiv.children.length);
					break;

				case 'setPlanMode':
					// Triggered when Claude calls EnterPlanMode/ExitPlanMode
					isInPlanMode = message.data;
					console.log('[Compact] setPlanMode:', isInPlanMode);

					// When Claude exits Plan Mode, sync reset the user switch state
					// Prevents "ENTER PLAN MODE" prompt from being added on next message
					if (!isInPlanMode) {
						planModeEnabled = false;
					}

					// Sync Plan First switch state and input border
					const planSwitch = document.getElementById('planModeSwitch');
					const textareaWrapper = document.querySelector('.textarea-wrapper');
					if (isInPlanMode) {
						planSwitch?.classList.add('active');
						textareaWrapper?.classList.add('plan-mode-active');
					} else {
						planSwitch?.classList.remove('active');
						textareaWrapper?.classList.remove('plan-mode-active');
					}

					// Update status bar display
					updateStatusWithTotals();
					break;

				case 'clearLoading':
					// Remove the last loading message
					const messages = messagesDiv.children;
					if (messages.length > 0) {
						const lastMessage = messages[messages.length - 1];
						if (lastMessage.classList.contains('system')) {
							lastMessage.remove();
						}
					}
					updateStatusWithTotals();
					break;
					
				case 'error':
					if (message.data.trim()) {
						const errEl = addMessage(message.data, 'error');
						if (errEl && /not signed in/i.test(message.data)) {
							const contentBox = errEl.querySelector('.message-content');
							if (contentBox) {
								const link = document.createElement('a');
								link.textContent = 'Re-detect';
								link.setAttribute('onclick', 'refreshAgyModels()');
								link.style.cssText = 'display:inline-block;margin-top:6px;color:#42A5F5;cursor:pointer;text-decoration:underline;';
								contentBox.appendChild(link);
							}
						}
					}
					updateStatusWithTotals();
					break;
					
				case 'info':
				case 'system':
					if (typeof message.data === 'string' && message.data.trim()) {
						addMessage(message.data, 'system');
					}
					updateStatusWithTotals();
					break;

				case 'removeLastSystemNotice': {
					// Provider collapsed consecutive engine-switch notices; drop the bubble it removed
					const lastBubble = messagesDiv.lastElementChild;
					if (lastBubble && lastBubble.classList.contains('message') && lastBubble.classList.contains('system')) {
						lastBubble.remove();
					}
					break;
				}
					
				case 'toolUse':
					if (typeof message.data === 'object') {
						addToolUseMessage(message.data);
					} else if (message.data.trim()) {
						addMessage(message.data, 'tool');
					}
					break;
					
				case 'toolStatus':
					console.log('Received toolStatus message:', message.data);
					updateToolStatus(message.data);
					break;
					
				case 'toolResult':
							addToolResultMessage(message.data);
					break;
					
				case 'thinking':
					if (message.data.trim()) {
						// Escape HTML to prevent angle brackets from being treated as tags
						const escapedThinking = escapeHtml(message.data);
						addMessage('💡 Thinking...' + parseSimpleMarkdown(escapedThinking), 'thinking');
					}
					break;
					
				case 'sessionInfo':
					console.log('Session info:', message.data);
					if (message.data.sessionId) {
						showSessionInfo(message.data.sessionId);
						// Show detailed session information
						const sessionDetails = [
							\`🆔 Session ID: \${message.data.sessionId}\`,
							\`🔧 Tools Available: \${message.data.tools.length}\`,
							\`🖥️ MCP Servers: \${message.data.mcpServers ? message.data.mcpServers.length : 0}\`
						];
						//addMessage(sessionDetails.join('\\n'), 'system');
					}
					break;
					
				case 'updateTokens':
					console.log('Tokens updated in real-time:', message.data);
					// Update token totals in real-time
					totalTokensInput = message.data.totalTokensInput || 0;
					totalTokensOutput = message.data.totalTokensOutput || 0;

					// Context occupancy from backend (single source of truth):
					// latest message's input + cache_creation + cache_read (excludes output).
					// Fallback computation covers messages saved by older plugin versions.
					lastContextTokens = (typeof message.data.contextTokens === 'number')
						? message.data.contextTokens
						: (message.data.currentInputTokens || 0) +
						  (message.data.cacheCreationTokens || 0) +
						  (message.data.cacheReadTokens || 0);

					// Denominator from backend = min(configured window, model real window)
					if (typeof message.data.contextLimit === 'number' && message.data.contextLimit > 0) {
						contextLimit = message.data.contextLimit;
					}

					console.log('[Context Window] Latest:', {
						contextTokens: lastContextTokens,
						contextLimit: contextLimit
					});

					// Always render the latest value — dropping after a compact is
					// correct information, so there is no only-grow guard here
					updateContextIndicator();

					// Update status bar immediately with real-time token info
					updateStatusWithTotals();
					break;
					
				case 'updateTotals':
					console.log('Totals updated:', message.data);
					console.log('Cost data received:', {
						totalCost: message.data.totalCost,
						currentCost: message.data.currentCost,
						previousTotalCost: totalCost
					});
					// Update local tracking variables
					totalCost = message.data.totalCost || 0;
					totalTokensInput = message.data.totalTokensInput || 0;
					totalTokensOutput = message.data.totalTokensOutput || 0;
					requestCount = message.data.requestCount || 0;
					if (message.data.engine === 'agy' || message.data.engine === 'claude') {
						statusEngine = message.data.engine;
					} else {
						statusEngine = 'claude';
					}
					
					// Update status bar with new totals
					updateStatusWithTotals();
					
					// Show current request info if available
					if (message.data.currentCost || message.data.currentDuration || message.data.currentTokensInput || message.data.currentTokensOutput) {
						const isAgyTotals = message.data.engine === 'agy';
						const currentCostStr = message.data.currentCost ? \`$\${message.data.currentCost.toFixed(4)}\` : '$0.0000';
						const currentDurationStr = message.data.currentDuration ? \`\${(message.data.currentDuration / 1000).toFixed(1)}s\` : '0.0s';
						const inputTokens = message.data.currentTokensInput || 0;
						const outputTokens = message.data.currentTokensOutput || 0;
						const totalTokens = inputTokens + outputTokens;
						
						// Format similar to the token display but for the request
						const statsIconHtml = isAgyTotals ? '<span class="stats-icon engine-badge">✦</span>' : '<span class="stats-icon">💰</span>';
						// Antigravity: same cost figure, blue, estimated from the model's API list price
						// (the subscription covers it; see AgyPricing). Unknown agy models show the quota label instead.
						const statsCostHtml = isAgyTotals
							? (message.data.currentCost
								? '<span class="stats-cost" title="Estimated at the model\\'s API list price · covered by your Antigravity quota"><span class="stats-cost-value agy">' + currentCostStr + '</span></span>'
								: '<span class="stats-quota">Ultra</span>')
							: '<span class="stats-cost"><span class="stats-cost-value">' + currentCostStr + '</span></span>';
						const tokenHTML = '<div class="request-stats">' +
							statsIconHtml +
							'<span class="stats-text">' +
								'<span class="stats-input">' + inputTokens.toLocaleString() + ' in</span>' +
								'<span class="stats-separator">→</span>' +
								'<span class="stats-output">' + outputTokens.toLocaleString() + ' out</span>' +
								'<span class="stats-total">(' + totalTokens.toLocaleString() + ' total)</span>' +
								statsCostHtml +
								'<span class="stats-duration">' + currentDurationStr + '</span>' +
							'</span>' +
						'</div>';
						addMessage(tokenHTML, 'system');
					}
					break;
					
				case 'sessionResumed':
					console.log('Session resumed:', message.data);
					showSessionInfo(message.data.sessionId);
					addMessage(\`📝 Resumed previous session\\n🆔 Session ID: \${message.data.sessionId}\\n💡 Your conversation history is preserved\`, 'system');
					break;
					
				case 'sessionCleared':
					// Use flag from message to avoid message race condition
					const isCompactingNow = message.isCompacting || false;
					const isProcessingNow = message.isProcessing || false;
					console.log('[Compact] sessionCleared received, message:', JSON.stringify(message));
					console.log('[Compact] isCompactingNow:', isCompactingNow, 'isProcessingNow:', isProcessingNow);

					// If compact operation, set Processing state first (avoid async message race)
					if (isProcessingNow) {
						console.log('[Compact] Setting isProcessing = true');
						isProcessing = true;
						startRequestTimer();
						showStopButton();
						disableButtons();
					}

					// Clear all messages from UI
					console.log('[Compact] Clearing messagesDiv');
					messagesDiv.innerHTML = '';
					hideSessionInfo();

					// If compacting, show compacting message; otherwise show normal new session message
					if (isCompactingNow) {
						console.log('[Compact] About to call showCompactingMessage');
						showCompactingMessage('Compacting conversation...');
						console.log('[Compact] showCompactingMessage called');
					} else {
						addMessage('🆕 Started new session', 'system');
					}

					// Reset totals
					totalCost = 0;
					totalTokensInput = 0;
					totalTokensOutput = 0;
					requestCount = 0;
					lastContextTokens = 0; // Reset context window tracking
					// Redraw the context indicator (aligned with compactComplete/newSession behavior)
					updateContextIndicator();
					console.log('[Compact] Calling updateStatusWithTotals, isProcessing:', isProcessing);
					updateStatusWithTotals();
					console.log('[Compact] sessionCleared handling complete');
					break;
					
				case 'loginRequired':
					addMessage('🔐 Login Required\\n\\nYour Claude API key is invalid or expired.\\nA terminal has been opened - please run the login process there.\\n\\nAfter logging in, come back to this chat to continue.', 'error');
					updateStatus('Login Required', 'error');
					break;
					
				case 'showRestoreOption':
					console.log('Show restore option:', message.data);
					showRestoreContainer(message.data);
					break;
					
				case 'restoreProgress':
					showRestoreProgress(message.data);
					break;

				case 'restoreSuccess':
					showRestoreResult(message.data);
					break;

				case 'rateLimit5h':
					rateLimit5h = message.data || null;
					updateContextIndicator();
					break;

				case 'rateLimit7d':
					rateLimit7d = message.data || null;
					updateContextIndicator();
					break;

				case 'rateLimitAgy':
					rateLimitAgy = message.data || null;
					updateContextIndicator();
					break;

				case 'engineChanged': {
					const payload = message.data || {};
					activeEngine = payload.engine === 'agy' ? 'agy' : 'claude';
					statusEngine = activeEngine;
					if (payload.agy) {
						agyStatus = payload.agy;
					}
					document.body.classList.toggle('engine-agy', activeEngine === 'agy');
					const tabClaude = document.getElementById('engineTabClaude');
					const tabAgy = document.getElementById('engineTabAgy');
					if (tabClaude) { tabClaude.classList.toggle('on', activeEngine === 'claude'); }
					if (tabAgy) { tabAgy.classList.toggle('on', activeEngine === 'agy'); }
					const claudeList = document.getElementById('claudeModelList');
					const agyList = document.getElementById('agyModelList');
					if (claudeList) { claudeList.style.display = activeEngine === 'claude' ? '' : 'none'; }
					if (agyList) { agyList.style.display = activeEngine === 'agy' ? '' : 'none'; }
					if (payload.model) {
						currentModel = payload.model;
					}
					updateAgyStatusDisplays();
					updateEnginePlaceholders();
					renderAgyModelList();
					updateModelButtonLabel();
					renderModelPicker();
					renderModelConfig();
					updateContextIndicator();
					updateStatusWithTotals();
					break;
				}

				case 'restoreError':
					clearRestoreProgress();
					addMessage('❌ ' + message.data, 'error');
					break;
					
				case 'workspaceFiles':
					// Only update if this is the latest request (ignore stale responses)
					if (message.requestId === fileSearchRequestId) {
						filteredFiles = message.data;
						selectedFileIndex = -1;
						renderFileList();
					}
					break;
					
				case 'imagePath':
					// Add the image path to the textarea
					const currentText = messageInput.value;
					const pathIndicator = \`@\${message.path} \`;
					messageInput.value = currentText + pathIndicator;
					messageInput.focus();
					adjustTextareaHeight();

					// Store path to webview URI mapping
					if (message.webviewUri) {
						imagePathMap.set(message.path, message.webviewUri);
					}
					break;
					
				case 'conversationList':
					displayConversationList(message.data);
					break;
				case 'statisticsData':
					displayStatistics(message.data);
					break;
				case 'clipboardText':
					handleClipboardText(message.data);
					break;
				case 'modelSelected':
					// Update the UI with the current model
					currentModel = message.model;
					selectModel(message.model, true);
					break;
				case 'modelConfig':
					if (message.data && message.data.engine === 'agy') {
						agyModels = message.data.models || [];
					}
					modelConfigModels = (message.data && message.data.models) || [];
					modelEffortByModel = (message.data && message.data.effortByModel) || {};
					modelHiddenList = (message.data && message.data.hiddenModels) || [];
					renderEffortEnvNote(message.data && message.data.effortEnvOverride);
					renderAgyModelList();
					renderModelConfig();
					renderModelPicker();
					updateModelButtonLabel();
					break;
				case 'terminalOpened':
					// Display notification about checking the terminal
					addMessage(message.data, 'system');
					break;
				case 'showWSLAlert':
					const wslAlert = document.getElementById('wslAlert');
					if (wslAlert) {
						wslAlert.style.display = 'block';
					}
					break;
				case 'configChanged':
					addMessage(message.data, 'system');
					break;
				case 'platformInfo':
					// Check if user is on Windows and show WSL alert if not dismissed and WSL not already enabled
					if (message.data.isWindows && !message.data.wslAlertDismissed && !message.data.wslEnabled) {
						// Small delay to ensure UI is ready
						setTimeout(() => {
							showWSLAlert();
						}, 1000);
					}
					break;
				case 'mcpStatus':
					updateMcpStatus(message.data);
					break;
				case 'mcpToolsData':
					displayMcpTools(message.data);
					break;
				case 'customCommands':
					displayCustomCommands(message.data);
					break;
				case 'pluginsList':
					// Receive plugin list and show modal
					updatePluginsList(message.data.plugins || [], message.data.refreshed);
					break;
				case 'installedSkillsUpdated':
					// Receive skill list and update modal
					updateSkillsList(message.skills || []);
					break;
				case 'skillStateChanged':
					// Skill state was toggled, refresh the skills list
					console.log('[Skills] State changed:', message.skillName, 'enabled:', message.enabled);
					vscode.postMessage({ type: 'getInstalledSkills' });
					break;
				case 'agySkillsShareState': {
					// Result of the "Share these skills with Antigravity" switch (see AgySkillsBridge)
					const share = message.data || {};
					const shareBox = document.getElementById('agy-share-skills');
					if (shareBox) { shareBox.checked = share.enabled === true && !share.error; }
					const shareBoxSettings = document.getElementById('agy-share-skills-settings');
					if (shareBoxSettings) { shareBoxSettings.checked = share.enabled === true && !share.error; }
					const shareHint = document.getElementById('agy-share-skills-hint');
					if (shareHint) {
						if (share.error) {
							shareHint.textContent = 'Failed: ' + share.error;
						} else if (share.enabled) {
							const dirCount = (share.directories || []).length;
							shareHint.textContent = 'Visible to agy · ' + dirCount + ' director' + (dirCount === 1 ? 'y' : 'ies');
						} else {
							shareHint.textContent = '';
						}
					}
					break;
				}
				case 'agyMcpShareState': {
					// Result of the "Share plugin MCP servers with Antigravity" switch (see AgyMcpBridge)
					const mcpShare = message.data || {};
					const mcpBox = document.getElementById('agy-share-mcp');
					if (mcpBox) { mcpBox.checked = mcpShare.enabled === true && !mcpShare.error; }
					const mcpHint = document.getElementById('agy-share-mcp-hint');
					if (mcpHint) {
						if (mcpShare.error) {
							mcpHint.textContent = 'Failed: ' + mcpShare.error;
						} else if (mcpShare.enabled) {
							const names = mcpShare.names || [];
							let text = names.length > 0
								? 'Shared: ' + names.join(', ')
								: 'No enabled MCP servers to share (check Settings → MCP Servers)';
							if ((mcpShare.skipped || []).length > 0) {
								text += ' · skipped (name already used in your agy config): ' + mcpShare.skipped.join(', ');
							}
							mcpHint.textContent = text;
						} else {
							mcpHint.textContent = '';
						}
					}
					break;
				}
				// Hooks management messages
				case 'configuredHooksUpdated':
					currentHooks = message.hooks || [];
					updateHooksList(currentHooks);
					break;
				case 'hookStateChanged':
				case 'hookAdded':
				case 'hookRemoved':
				case 'hookUpdated':
					// Re-fetch full list after any mutation
					vscode.postMessage({ type: 'getConfiguredHooks' });
					break;
				case 'hookTemplatesUpdated':
					updateHookTemplates(message.templates || []);
					break;
				case 'hookError':
					alert('Hook error: ' + (message.message || 'Unknown error'));
					break;
				case 'operationHistory':
					// Update operation history UI and sync currentOperations
					const allOperations = [...(message.data.active || []), ...(message.data.undone || [])];
					currentOperations = allOperations;
					renderOperationHistory(message.data);
					break;
					
				case 'operationTracked':
					// Add new operation to history
					if (!currentOperations) {
						currentOperations = [];
					}
					// Check if operation already exists to avoid duplicates
					const exists = currentOperations.some(op => op.id === message.data.id);
					if (!exists) {
						currentOperations.push(message.data);
						updateOperationHistoryDisplay();
					}
					break;
					
				case 'operationChanged':
					// Update existing operation
					if (currentOperations) {
						const index = currentOperations.findIndex(op => op.id === message.data.id);
						if (index !== -1) {
							currentOperations[index] = message.data;
							updateOperationHistoryDisplay();
						}
					}
					break;
					
				case 'operationPreview':
					// Display operation preview
					displayOperationPreview(message.data);
					break;
					
				case 'compactBoundary': {
					// CLI compacted the conversation — insert a divider into the
					// message stream; the indicator falls back on the next updateTokens
					const boundaryData = message.data || {};
					const isManualCompact = boundaryData.trigger === 'manual';
					const preTokens = typeof boundaryData.preTokens === 'number' ? boundaryData.preTokens : 0;
					const preTokensStr = preTokens > 0 ? Math.round(preTokens / 1000) + 'K' : '?';
					const compactLabel = (isManualCompact ? '已手动压缩' : '已自动压缩') +
						'（压缩前 ' + preTokensStr + ' tokens）';

					const divider = document.createElement('div');
					divider.className = 'compact-boundary-divider';
					divider.style.cssText = 'display:flex;align-items:center;gap:8px;margin:12px 0;' +
						'color:var(--vscode-descriptionForeground);font-size:11px;opacity:0.8;';
					divider.innerHTML =
						'<div style="flex:1;height:1px;background:var(--vscode-panel-border);"></div>' +
						'<span>🗜️ ' + escapeHtml(compactLabel) + '</span>' +
						'<div style="flex:1;height:1px;background:var(--vscode-panel-border);"></div>';
					messagesDiv.appendChild(divider);
					scrollToBottom();
					break;
				}

				case 'contextReset':
					// Restored history must not show stale context values —
					// indicator goes to "unknown" until the first new message's real usage
					lastContextTokens = 0;
					contextLimit = 0;
					updateContextIndicator();
					break;
			}

			if (message.type === 'settingsData') {
				// Restore Antigravity CLI settings
				const agyPathInput = document.getElementById('agy-executable-path');
				if (agyPathInput) {
					agyPathInput.value = message.data['agy.executablePath'] || '';
				}
				const agyPermSelect = document.getElementById('agy-permission-mode');
				if (agyPermSelect) {
					agyPermSelect.value = message.data['agy.permissionMode'] === 'settings' ? 'settings' : 'skip';
				}
				const agyFlashCheckbox = document.getElementById('agy-suppress-flash');
				if (agyFlashCheckbox) {
					agyFlashCheckbox.checked = message.data['agy.suppressAutoUpdateFlash'] !== false;
				}
				const agyShareSkills = document.getElementById('agy-share-skills');
				if (agyShareSkills) {
					agyShareSkills.checked = message.data['agy.shareClaudeSkills'] === true;
				}
				const agyShareSkillsSettings = document.getElementById('agy-share-skills-settings');
				if (agyShareSkillsSettings) {
					agyShareSkillsSettings.checked = message.data['agy.shareClaudeSkills'] === true;
				}
				const agyShareMcp = document.getElementById('agy-share-mcp');
				if (agyShareMcp) {
					agyShareMcp.checked = message.data['agy.sharePluginMcp'] === true;
				}
				const agyShareMemory = document.getElementById('agy-share-memory');
				if (agyShareMemory) {
					agyShareMemory.checked = message.data['agy.shareClaudeMemory'] !== false;
				}
				const agyAutoAgentsMd = document.getElementById('agy-auto-agents-md');
				if (agyAutoAgentsMd) {
					agyAutoAgentsMd.checked = message.data['agy.autoManageAgentsMd'] !== false;
				}
				updateAgyStatusDisplays();

				// Restore thinking mode settings
				const savedThinkingMode = message.data['thinking.enabled'] || false;
				const thinkingIntensity = message.data['thinking.intensity'] || 'think';
				const intensityValues = ['think', 'think-hard', 'think-harder', 'ultrathink', 'sequential-thinking'];
				const sliderValue = intensityValues.indexOf(thinkingIntensity);

				// Restore thinking mode switch state
				if (savedThinkingMode && !thinkingModeEnabled) {
					thinkingModeEnabled = true;
					const thinkingSwitchElement = document.getElementById('thinkingModeSwitch');
					if (thinkingSwitchElement && !thinkingSwitchElement.classList.contains('active')) {
						thinkingSwitchElement.classList.add('active');
					}
					// Update label to show current intensity
					updateThinkingModeToggleName(sliderValue >= 0 ? sliderValue : 0);
				}

				// Update thinking intensity slider (if modal exists)
				const thinkingIntensitySlider = document.getElementById('thinkingIntensitySlider');
				if (thinkingIntensitySlider) {
					thinkingIntensitySlider.value = sliderValue >= 0 ? sliderValue : 0;
					updateThinkingIntensityDisplay(thinkingIntensitySlider.value);
				} else if (!savedThinkingMode) {
					// If disabled, update to default name
					updateThinkingModeToggleName(sliderValue >= 0 ? sliderValue : 0);
				}

				// Restore language mode settings
				const savedLanguageMode = message.data['language.enabled'] || false;
				const savedLanguage = message.data['language.selected'] || null;
				
				// Only update if the current state doesn't match the saved state
				if (savedLanguageMode && savedLanguage && !languageModeEnabled) {
					languageModeEnabled = true;
					selectedLanguage = savedLanguage;
					
					// Update UI
					const switchElement = document.getElementById('languageModeSwitch');
					if (switchElement && !switchElement.classList.contains('active')) {
						switchElement.classList.add('active');
					}
					
					const toggleLabel = document.getElementById('languageModeLabel');
					const languageNames = {
						'zh': '中文',
						'es': 'Español',
						'ar': 'العربية',
						'fr': 'Français',
						'de': 'Deutsch',
						'ja': '日本語',
						'ko': '한국어'
					};
					
					if (toggleLabel && languageNames[savedLanguage]) {
						toggleLabel.textContent = languageNames[savedLanguage];
					}
					
					// Check the radio button in modal if open
					const radioElement = document.getElementById('language-' + savedLanguage);
					if (radioElement) {
						radioElement.checked = true;
					}
				}
				
				// Restore "communicate only" checkbox state
				const savedOnlyCommunicate = message.data['language.onlyCommunicate'] || false;
				onlyCommunicateEnabled = savedOnlyCommunicate;
				const onlyCommunicateCheckbox = document.getElementById('onlyCommunicateCheckbox');
				if (onlyCommunicateCheckbox) {
					onlyCommunicateCheckbox.checked = savedOnlyCommunicate;
				}
				// Update description text
				const langDescEl = document.getElementById('languageModalDescription');
				if (langDescEl) {
					langDescEl.textContent = savedOnlyCommunicate
						? 'The language for CC to communicate only.'
						: 'The language for CC to communicate & write code-comments.';
				}

				// Skip WSL settings as those elements don't exist in the UI

				// Load MCP settings
				const mcpEnabledCheckbox = document.getElementById('mcp-enabled');
				const mcpOptionsDiv = document.getElementById('mcpOptions');

				if (mcpEnabledCheckbox) {
					mcpEnabledCheckbox.checked = message.data['mcp.enabled'] || false;
				}

				if (mcpOptionsDiv) {
					mcpOptionsDiv.style.display = message.data['mcp.enabled'] ? 'block' : 'none';
				}

				// Display config source info
				const mcpConfigSource = message.data['mcp.configSource'];
				const mcpConfigSourceInfo = document.getElementById('mcpConfigSourceInfo');
				if (mcpConfigSourceInfo && mcpConfigSource) {
					const sourceLabels = {
						'workspace': 'from workspace',
						'user': 'from user settings',
						'default': 'default'
					};
					const serversSource = sourceLabels[mcpConfigSource.servers] || mcpConfigSource.servers;
					mcpConfigSourceInfo.textContent = serversSource;
				}

				// Load MCP servers - load global and workspace config in separate panels
				mcpServerCount = 0; // Reset counter
				mcpServerExpandStates.clear(); // Clear expansion states

				// Load global MCP servers
				const globalServers = message.data['mcp.globalServers'] || [];
				loadMcpServersToSection(globalServers, 'global');

				// Load workspace MCP servers
				const workspaceServers = message.data['mcp.workspaceServers'] || [];
				loadMcpServersToSection(workspaceServers, 'workspace');

				// Load API configuration
				document.getElementById('api-useCustomAPI').checked = message.data['api.useCustomAPI'] || false;
				document.getElementById('api-key').value = message.data['api.key'] || '';
				updateApiKeyPreview();
				document.getElementById('api-baseUrl').value = message.data['api.baseUrl'] || 'https://api.anthropic.com';
				document.getElementById('api-cliCommand').value = message.data['api.cliCommand'] || 'claude';  // Load CLI command name config
				document.getElementById('apiOptions').style.display = message.data['api.useCustomAPI'] ? 'block' : 'none';
			}

			// Handle Gemini Integration config message
			if (message.type === 'geminiIntegrationConfig') {
				console.log('[Gemini] Received config:', message.data);
				initGeminiIntegration(message.data);
			}

			// Handle Grok Integration config message
			if (message.type === 'grokIntegrationConfig') {
				console.log('[Grok] Received config:', message.data);
				initGrokIntegration(message.data);
			}

			// Handle Codex Integration config message
			if (message.type === 'codexIntegrationConfig') {
				initCodexIntegration(message.data);
			}

			// Handle Vertex AI credentials import result
			if (message.type === 'vertexCredentialsImported') {
				const vertexStatus = document.getElementById('vertex-status');
				if (vertexStatus && message.data) {
					if (message.data.success) {
						vertexStatus.textContent = '\u2705 Imported (project: ' + message.data.project + ')';
						vertexStatus.style.color = 'var(--vscode-testing-iconPassed)';
					} else {
						vertexStatus.textContent = '\u274c ' + (message.data.error || 'Import failed');
						vertexStatus.style.color = 'var(--vscode-testing-iconFailed)';
					}
				}
			}

			if (message.type === 'platformInfo') {
				// Check if user is on Windows and show WSL alert if not dismissed and WSL not already enabled
				if (message.data.isWindows && !message.data.wslAlertDismissed && !message.data.wslEnabled) {
					// Small delay to ensure UI is ready
					setTimeout(() => {
						showWSLAlert();
					}, 1000);
				}
			}
		});

		// Session management functions
		function newSession() {
			// Reset context indicator immediately (unknown until real usage arrives)
			lastContextTokens = 0;
			updateContextIndicator();

			// Reset Plan Mode state (clear previous state when starting new session)
			isInPlanMode = false;
			const planSwitch = document.getElementById('planModeSwitch');
			const textareaWrapper = document.querySelector('.textarea-wrapper');
			planSwitch?.classList.remove('active');
			textareaWrapper?.classList.remove('plan-mode-active');

			vscode.postMessage({
				type: 'newSession'
			});
		}

		// Compact conversation feature
		function compactConversation() {
			// Send compact request to backend, including language settings
			// Note: No longer using fixed 2 second animation, UI state controlled by setProcessing message
			const languageModeSwitch = document.getElementById('languageModeSwitch');
			const isLanguageModeOn = languageModeSwitch ? languageModeSwitch.checked : false;

			vscode.postMessage({
				type: 'compactConversation',
				languageMode: isLanguageModeOn,
				selectedLanguage: selectedLanguage
			});
		}

		function restoreToCommit(commitSha) {
			console.log('Restore button clicked for commit:', commitSha);
			vscode.postMessage({
				type: 'restoreCommit',
				commitSha: commitSha
			});
		}

		function undoRestore(commitSha) {
			console.log('Undo restore clicked, target commit:', commitSha);
			vscode.postMessage({
				type: 'restoreCommit',
				commitSha: commitSha,
				isUndo: true
			});
		}

		const RESTORE_BUTTON_TITLE = 'Restores workspace files only (the conversation is not rewound). Files ignored by .gitignore are not included.';

		function showRestoreContainer(data) {
			const restoreContainer = document.createElement('div');
			restoreContainer.className = 'restore-container';
			restoreContainer.id = \`restore-\${data.sha}\`;

			const timeAgo = new Date(data.timestamp).toLocaleTimeString();
			const safeSha = escapeForOnclick(String(data.sha || ''));

			restoreContainer.innerHTML = \`
				<button class="restore-btn dark" onclick="restoreToCommit('\${safeSha}')" title="\${escapeHtml(RESTORE_BUTTON_TITLE)}">
					↺ Restore checkpoint
				</button>
				<span class="restore-date">\${escapeHtml(timeAgo)}</span>
			\`;

			messagesDiv.appendChild(restoreContainer);
			scrollToBottom();  // Use smart scroll function
		}

		// Transient "restoring..." line; replaced by the result card (never saved)
		function showRestoreProgress(text) {
			clearRestoreProgress();
			const progress = document.createElement('div');
			progress.id = 'restore-progress';
			progress.className = 'restore-progress';
			progress.textContent = '⟳ ' + text;
			messagesDiv.appendChild(progress);
			scrollToBottom();
		}

		function clearRestoreProgress() {
			const progress = document.getElementById('restore-progress');
			if (progress) progress.remove();
		}

		// One card per restore: what happened, counts, and an Undo button.
		// Built with textContent only: checkpointLabel is user-typed text.
		// Saved with the conversation, so it is also rebuilt when history is loaded.
		function showRestoreResult(data) {
			clearRestoreProgress();
			data = data || {};

			const card = document.createElement('div');
			card.className = 'restore-card' + (data.isUndo ? ' undo' : '');

			const icon = document.createElement('span');
			icon.className = 'restore-card-icon';
			icon.textContent = data.isUndo ? '↩' : '↺';

			const body = document.createElement('div');
			body.className = 'restore-card-body';
			const title = document.createElement('div');
			title.className = 'restore-card-title';
			if (data.isUndo) {
				title.textContent = 'Restore undone: files are back to how they were before it';
			} else if (data.checkpointLabel) {
				title.textContent = 'Files restored to before “' + data.checkpointLabel + '”';
			} else {
				title.textContent = 'Files restored';
			}
			title.title = title.textContent;

			const meta = document.createElement('div');
			meta.className = 'restore-card-meta';
			const parts = [];
			if (typeof data.overwritten === 'number') parts.push(data.overwritten + ' written back');
			if (typeof data.removed === 'number') parts.push(data.removed + ' deleted');
			if (data.restoredAt) parts.push(new Date(data.restoredAt).toLocaleTimeString());
			// Older saved results only have the summary sentence
			meta.textContent = parts.length > 0 ? parts.join(' · ') : (data.message || '');

			body.appendChild(title);
			body.appendChild(meta);
			card.appendChild(icon);
			card.appendChild(body);

			if (!data.isUndo && data.undoSha) {
				const undoBtn = document.createElement('button');
				undoBtn.className = 'restore-btn dark';
				undoBtn.textContent = '↩ Undo';
				undoBtn.title = 'Put workspace files back to how they were right before this restore.';
				undoBtn.onclick = () => undoRestore(data.undoSha);
				card.appendChild(undoBtn);
			}

			messagesDiv.appendChild(card);
			scrollToBottom();
		}

		function hideRestoreContainer(commitSha) {
			const container = document.getElementById(\`restore-\${commitSha}\`);
			if (container) {
				container.remove();
			}
		}
		
		function showSessionInfo(sessionId) {
			// const sessionInfo = document.getElementById('sessionInfo');
			// const sessionIdSpan = document.getElementById('sessionId');
			const sessionStatus = document.getElementById('sessionStatus');
			const newSessionBtn = document.getElementById('newSessionBtn');
			const historyBtn = document.getElementById('historyBtn');
			
			if (sessionStatus && newSessionBtn) {
				// sessionIdSpan.textContent = sessionId.substring(0, 8);
				// sessionIdSpan.title = \`Full session ID: \${sessionId} (click to copy)\`;
				// sessionIdSpan.style.cursor = 'pointer';
				// sessionIdSpan.onclick = () => copySessionId(sessionId);
				// sessionInfo.style.display = 'flex';
				sessionStatus.style.display = 'none';
				newSessionBtn.style.display = 'block';
				if (historyBtn) historyBtn.style.display = 'block';
			}
		}
		
		function copySessionId(sessionId) {
			navigator.clipboard.writeText(sessionId).then(() => {
				// Show temporary feedback
				const sessionIdSpan = document.getElementById('sessionId');
				if (sessionIdSpan) {
					const originalText = sessionIdSpan.textContent;
					sessionIdSpan.textContent = 'Copied!';
					setTimeout(() => {
						sessionIdSpan.textContent = originalText;
					}, 1000);
				}
			}).catch(err => {
				console.error('Failed to copy session ID:', err);
			});
		}
		
		function hideSessionInfo() {
			// const sessionInfo = document.getElementById('sessionInfo');
			const sessionStatus = document.getElementById('sessionStatus');
			const newSessionBtn = document.getElementById('newSessionBtn');
			const historyBtn = document.getElementById('historyBtn');
			
			if (sessionStatus && newSessionBtn) {
				// sessionInfo.style.display = 'none';
				sessionStatus.style.display = 'none';

				// Always show new session
				newSessionBtn.style.display = 'block';
				// Keep history button visible - don't hide it
				if (historyBtn) historyBtn.style.display = 'block';
			}
		}

		updateStatus('Initializing...', 'disconnected');

		// Initialize status immediately
		updateStatusWithTotals();

		// Initialize scrollbar interaction (pause auto-scroll when holding scrollbar)
		initScrollbarInteraction();

		// Request operation history on load
		vscode.postMessage({ type: 'getOperationHistory' });

		// Request current project settings to restore Think Mode and Language Mode state
		vscode.postMessage({ type: 'getSettings' });

		/**
		 * Convert file path patterns to clickable links
		 * Supports formats: file.ext:line or path/to/file.ext:line-endLine
		 * @param {string} content - Text content to process
		 * @returns {string} Processed HTML string
		 */
		function convertFileLinksToClickable(content) {
			try {
				// Supported file extensions
				const supportedExtensions = 'ts|js|tsx|jsx|py|java|cpp|cs|go|rs|vue|svelte|md|json|xml|yaml|yml|css|scss|html';

				// Regex pattern to match file path patterns
				// Matches: path/filename.ext:line or filename.ext:line-endLine
				const filePathPattern = new RegExp(
					'\\\\b([a-zA-Z0-9_\\\\-./\\\\\\\\]+\\\\.(' + supportedExtensions + ')):(\\\\d+)(?:-(\\\\d+))?\\\\b',
					'g'
				);

				return content.replace(filePathPattern, (match, filePath, ext, startLine, endLine) => {
					// Validate line numbers
					const lineNum = parseInt(startLine);
					const endLineNum = endLine ? parseInt(endLine) : lineNum;

					// Line number must be within reasonable range
					if (lineNum <= 0 || lineNum > 999999) {
						return match; // Invalid line number, return original text
					}

					// End line cannot be less than start line
					if (endLineNum < lineNum) {
						return match; // End line less than start line, return original text
					}

					// HTML escaping to prevent XSS attacks
					const escapedPath = filePath
						.replace(/"/g, '&quot;')
						.replace(/'/g, '&#39;')
						.replace(/</g, '&lt;')
						.replace(/>/g, '&gt;');

					const lineRange = endLine ? startLine + '-' + endLine : startLine;

					// Return formatted link HTML
					return '<a href="#" class="file-link" data-file="' + escapedPath + '" data-line="' + startLine + '" ' +
						'data-end-line="' + endLineNum + '" title="Click to open ' + escapedPath + ':' + lineRange + '">' + match + '</a>';
				});
			} catch (error) {
				console.error('Failed to convert file links:', error);
				return content; // Return original content on error to prevent interruption
			}
		}

		function parseSimpleMarkdown(markdown) {
			const lines = markdown.split('\\n');
			let html = '';
			let inUnorderedList = false;
			let inOrderedList = false;

			for (let line of lines) {
				line = line.trim();

				// Bold
				line = line.replace(/\\*\\*(.*?)\\*\\*/g, '<strong>$1</strong>');

				// Italic - only apply when underscores are surrounded by whitespace or at beginning/end
				line = line.replace(/(?<!\\*)\\*(?!\\*)(.*?)\\*(?!\\*)/g, '<em>$1</em>');
				line = line.replace(/(^|\\s)_([^_\\s][^_]*[^_\\s]|[^_\\s])_(?=\\s|$)/g, '$1<em>$2</em>');

				// Headers
				if (/^####\\s+/.test(line)) {
				html += '<h4>' + line.replace(/^####\\s+/, '') + '</h4>';
				continue;
				} else if (/^###\\s+/.test(line)) {
				html += '<h3>' + line.replace(/^###\\s+/, '') + '</h3>';
				continue;
				} else if (/^##\\s+/.test(line)) {
				html += '<h2>' + line.replace(/^##\\s+/, '') + '</h2>';
				continue;
				} else if (/^#\\s+/.test(line)) {
				html += '<h1>' + line.replace(/^#\\s+/, '') + '</h1>';
				continue;
				}

				// Ordered list
				if (/^\\d+\\.\\s+/.test(line)) {
				if (!inOrderedList) {
					html += '<ol>';
					inOrderedList = true;
				}
				const item = line.replace(/^\\d+\\.\\s+/, '');
				html += '<li>' + item + '</li>';
				continue;
				}

				// Unordered list
				if (line.startsWith('- ')) {
				if (!inUnorderedList) {
					html += '<ul>';
					inUnorderedList = true;
				}
				html += '<li>' + line.slice(2) + '</li>';
				continue;
				}

				// Close lists
				if (inUnorderedList) {
				html += '</ul>';
				inUnorderedList = false;
				}
				if (inOrderedList) {
				html += '</ol>';
				inOrderedList = false;
				}

				// Horizontal rule
				if (line === '---' || line === '***' || line === '___') {
				html += '<hr>';
				continue;
				}

				// Paragraph or break
				if (line !== '') {
				html += '<p>' + line + '</p>';
				} else {
				html += '<br>';
				}
			}

			if (inUnorderedList) html += '</ul>';
			if (inOrderedList) html += '</ol>';

			return html;
		}

		// Conversation history functions
		function toggleConversationHistory() {
			const historyDiv = document.getElementById('conversationHistory');
			const chatContainer = document.getElementById('chatContainer');
			
			if (historyDiv.style.display === 'none') {
				// Show conversation history
				requestConversationList();
				historyDiv.style.display = 'block';
				chatContainer.style.display = 'none';
			} else {
				// Hide conversation history
				historyDiv.style.display = 'none';
				chatContainer.style.display = 'flex';
			}
		}

		function requestConversationList() {
			vscode.postMessage({
				type: 'getConversationList'
			});
		}

		function loadConversation(filename) {
			console.log('Loading conversation:', filename);
			vscode.postMessage({
				type: 'loadConversation',
				filename: filename
			});
			
			// Hide conversation history and show chat
			toggleConversationHistory();
		}

		// Statistics panel functions
		function toggleStats() {
			const statsPanel = document.getElementById('statsPanel');
			const chatContainer = document.getElementById('chatContainer');
			
			if (statsPanel.style.display === 'none') {
				// Show statistics panel
				statsPanel.style.display = 'block';
				chatContainer.style.display = 'none';
				loadStatistics('daily'); // Load daily stats by default
			} else {
				// Hide statistics panel
				statsPanel.style.display = 'none';
				chatContainer.style.display = 'flex';
			}
		}

		let currentStatsTab = 'daily';
		function switchStatsTab(tab) {
			currentStatsTab = tab;
			// Update active tab
			document.querySelectorAll('.stats-tab').forEach(btn => {
				btn.classList.remove('active');
			});
			event.target.classList.add('active');
			
			// Load statistics for the selected tab
			loadStatistics(tab);
		}

		function loadStatistics(type) {
			const statsContent = document.getElementById('statsContent');
			statsContent.innerHTML = '<div class="stats-loading">Loading ' + type + ' statistics...</div>';
			
			// Request statistics from extension
			vscode.postMessage({
				type: 'getStatistics',
				statsType: type
			});
		}

		// File picker functions
		function showFilePicker() {
			// Save cursor position before focus switches away from messageInput
			savedCursorPos = messageInput.selectionStart || 0;
			// Increment requestId to invalidate any pending responses
			fileSearchRequestId++;
			// Request initial file list from VS Code
			vscode.postMessage({
				type: 'getWorkspaceFiles',
				searchTerm: '',
				requestId: fileSearchRequestId
			});

			// Show modal
			filePickerModal.style.display = 'flex';
			fileSearchInput.focus();
			selectedFileIndex = -1;
		}

		function hideFilePicker() {
			filePickerModal.style.display = 'none';
			fileSearchInput.value = '';
			selectedFileIndex = -1;
		}

		function getFileIcon(filename) {
			const ext = filename.split('.').pop()?.toLowerCase();
			switch (ext) {
				case 'js': case 'jsx': case 'ts': case 'tsx': return '📄';
				case 'html': case 'htm': return '🌐';
				case 'css': case 'scss': case 'sass': return '🎨';
				case 'json': return '📋';
				case 'md': return '📝';
				case 'py': return '🐍';
				case 'java': return '☕';
				case 'cpp': case 'c': case 'h': return '⚙️';
				case 'png': case 'jpg': case 'jpeg': case 'gif': case 'svg': return '🖼️';
				case 'pdf': return '📄';
				case 'zip': case 'tar': case 'gz': return '📦';
				default: return '📄';
			}
		}

		function renderFileList() {
			fileList.innerHTML = '';

			filteredFiles.forEach((file, index) => {
				const fileItem = document.createElement('div');
				fileItem.className = 'file-item';
				if (index === selectedFileIndex) {
					fileItem.classList.add('selected');
				}

				fileItem.innerHTML = \`
					<span class="file-icon">\${getFileIcon(file.name)}</span>
					<div class="file-info">
						<div class="file-name">\${file.name}</div>
						<div class="file-path">\${file.path}</div>
					</div>
				\`;

				fileItem.addEventListener('click', () => {
					selectFile(file);
				});

				fileList.appendChild(fileItem);
			});

			// Scroll selected item into view
			if (selectedFileIndex >= 0) {
				const selectedItem = fileList.children[selectedFileIndex];
				if (selectedItem) {
					selectedItem.scrollIntoView({ block: 'nearest' });
				}
			}
		}

		function selectFile(file) {
			// Use saved cursor position (focus is on fileSearchInput, so selectionStart is unreliable)
			const cursorPos = savedCursorPos;
			const textBefore = messageInput.value.substring(0, cursorPos);
			const textAfter = messageInput.value.substring(cursorPos);
			
			// Find the last @ symbol position
			const atIndex = textBefore.lastIndexOf('@');
			
			// If no @ found, just append the file path with @
			if (atIndex === -1) {
				const newText = textBefore + '@' + file.path + ' ' + textAfter;
				messageInput.value = newText;
				messageInput.focus();
				
				// Set cursor position after the inserted path
				const newCursorPos = textBefore.length + file.path.length + 2;
				messageInput.setSelectionRange(newCursorPos, newCursorPos);
			} else {
				// Replace the @ symbol with the file path
				const beforeAt = textBefore.substring(0, atIndex);
				const newText = beforeAt + '@' + file.path + ' ' + textAfter;
				
				messageInput.value = newText;
				messageInput.focus();
				
				// Set cursor position after the inserted path
				const newCursorPos = beforeAt.length + file.path.length + 2;
				messageInput.setSelectionRange(newCursorPos, newCursorPos);
			}
			
			hideFilePicker();
			adjustTextareaHeight();
		}

		function filterFiles(searchTerm) {
			// Clear previous debounce timer
			if (fileSearchDebounceTimer) {
				clearTimeout(fileSearchDebounceTimer);
			}

			// Reset selection immediately when user types
			selectedFileIndex = -1;

			// Debounce: wait 150ms before sending request
			fileSearchDebounceTimer = setTimeout(() => {
				fileSearchRequestId++;
				vscode.postMessage({
					type: 'getWorkspaceFiles',
					searchTerm: searchTerm,
					requestId: fileSearchRequestId
				});
			}, 150);
		}

		// Image handling functions
		function selectImage() {
			// Use VS Code's native file picker instead of browser file picker
			vscode.postMessage({
				type: 'selectImageFile'
			});
		}


		function showImageAddedFeedback(fileName) {
			// Create temporary feedback element
			const feedback = document.createElement('div');
			feedback.textContent = \`Added: \${fileName}\`;
			feedback.style.cssText = \`
				position: fixed;
				top: 20px;
				right: 20px;
				background: var(--vscode-notifications-background);
				color: var(--vscode-notifications-foreground);
				padding: 8px 12px;
				border-radius: 4px;
				font-size: 12px;
				z-index: 1000;
				opacity: 0;
				transition: opacity 0.3s ease;
			\`;
			
			document.body.appendChild(feedback);
			
			// Animate in
			setTimeout(() => feedback.style.opacity = '1', 10);
			
			// Animate out and remove
			setTimeout(() => {
				feedback.style.opacity = '0';
				setTimeout(() => feedback.remove(), 300);
			}, 2000);
		}

		function displayConversationList(conversations) {
			const listDiv = document.getElementById('conversationList');
			listDiv.innerHTML = '';

			if (conversations.length === 0) {
				listDiv.innerHTML = '<p style="text-align: center; color: var(--vscode-descriptionForeground);">No conversations found</p>';
				return;
			}

			conversations.forEach(conv => {
				const item = document.createElement('div');
				item.className = 'conversation-item';
				item.onclick = () => loadConversation(conv.filename);

				const date = new Date(conv.startTime).toLocaleDateString();
				const time = new Date(conv.startTime).toLocaleTimeString();

				const isAgyConv = conv.engine === 'agy';
				// A chat continued across both engines in one window (v5.0.2 index entries carry an engines list)
				const isMixedConv = Array.isArray(conv.engines) && conv.engines.length > 1;
				let metaTail;
				if (isAgyConv) {
					const matchedAgy = agyModels.find(function(m) { return m.id === conv.model; });
					const agyLabel = (matchedAgy && matchedAgy.label) || conv.model || 'Antigravity';
					metaTail = escapeHtml(agyLabel);
				} else {
					metaTail = '$' + (conv.totalCost || 0).toFixed(3);
				}

				// Use textContent for user message fields to prevent HTML injection
				// breaking the DOM if messages contain '<', '>' or other HTML characters.
				item.innerHTML = \`
					<div class="conversation-title"></div>
					<div class="conversation-meta">\${date} at \${time} • \${conv.messageCount} messages • \${metaTail}</div>
					<div class="conversation-preview"></div>
				\`;
				const titleEl = item.querySelector('.conversation-title');
				const titleText = conv.firstUserMessage.substring(0, 60) + (conv.firstUserMessage.length > 60 ? '...' : '');
				if (isAgyConv || isMixedConv) {
					const badge = document.createElement('span');
					badge.className = 'history-badge-agy';
					badge.textContent = isMixedConv ? 'AGY+CC' : 'AGY';
					badge.title = isMixedConv
						? 'Used both Antigravity and Claude Code' + (isAgyConv ? ' (last: Antigravity)' : ' (last: Claude Code)')
						: 'Antigravity';
					titleEl.appendChild(badge);
					titleEl.appendChild(document.createTextNode(titleText));
				} else {
					titleEl.textContent = titleText;
				}
				item.querySelector('.conversation-preview').textContent =
					'Last: ' + conv.lastUserMessage.substring(0, 80) + (conv.lastUserMessage.length > 80 ? '...' : '');

				listDiv.appendChild(item);
			});
		}

		function displayStatistics(data) {
			const statsContent = document.getElementById('statsContent');
			
			if (!data || data.error) {
				statsContent.innerHTML = '<div class="stats-error">Failed to load statistics: ' + (data?.error || 'Unknown error') + '</div>';
				return;
			}

			// Build statistics table
			let html = '<div class="stats-table-container">';
			const tableClass = currentStatsTab === 'blocks' ? 'stats-table blocks-view' : currentStatsTab === 'session' ? 'stats-table session-view' : 'stats-table';
			html += '<table class="' + tableClass + '">';
			
			// Headers based on current tab
			if (currentStatsTab === 'daily') {
				html += '<thead><tr><th>Date</th><th>Models</th><th>Cache Read</th><th>Input Tokens</th><th>Cache Creation</th><th>Output Tokens</th><th>Total Input Tokens</th><th>Total Output Tokens</th><th>Total Tokens</th><th>Cost</th></tr></thead>';
			} else if (currentStatsTab === 'monthly') {
				html += '<thead><tr><th>Month</th><th>Models</th><th>Cache Read</th><th>Input Tokens</th><th>Cache Creation</th><th>Output Tokens</th><th>Total Input Tokens</th><th>Total Output Tokens</th><th>Total Tokens</th><th>Cost</th></tr></thead>';
			} else if (currentStatsTab === 'blocks') {
				html += '<thead><tr><th>Block</th><th>Cache Read</th><th>Input Tokens</th><th>Cache Creation</th><th>Output Tokens</th><th>Total Input Tokens</th><th>Total Output Tokens</th><th>Total Tokens</th><th>Cost</th><th>Status</th></tr></thead>';
			} else if (currentStatsTab === 'session') {
				html += '<thead><tr><th>Project</th><th>Models</th><th>Cache Read</th><th>Input Tokens</th><th>Cache Creation</th><th>Output Tokens</th><th>Total Input Tokens</th><th>Total Output Tokens</th><th>Total Tokens</th><th>Cost</th><th>Last Activity</th></tr></thead>';
			}
			
			html += '<tbody>';
			
			// Add data rows
			if (data.rows && data.rows.length > 0) {
				data.rows.forEach(row => {
					html += '<tr>';
					if (currentStatsTab === 'blocks') {
						html += '<td>' + (row.block || '-') + '</td>';
						html += '<td>' + (row.cacheReadTokens || 0).toLocaleString() + '</td>';
						html += '<td>' + (row.inputTokens || 0).toLocaleString() + '</td>';
						html += '<td>' + (row.cacheCreationTokens || 0).toLocaleString() + '</td>';
						html += '<td>' + (row.outputTokens || 0).toLocaleString() + '</td>';
						// Total Input Tokens = Input Tokens + Cache Read
						const totalInputTokens = (row.inputTokens || 0) + (row.cacheReadTokens || 0);
						html += '<td><span class="stats-table-input-value">' + totalInputTokens.toLocaleString() + '</span></td>';
						// Total Output Tokens = Output Tokens + Cache Creation
						const totalOutputTokens = (row.outputTokens || 0) + (row.cacheCreationTokens || 0);
						html += '<td><span class="stats-table-output-value">' + totalOutputTokens.toLocaleString() + '</span></td>';
						html += '<td>' + (row.totalTokens || 0).toLocaleString() + '</td>';
						html += '<td><span class="stats-table-cost-value">$' + (row.cost || 0).toFixed(4) + '</span></td>';
						html += '<td class="status-' + (row.status || 'unknown') + '">' + (row.status || '-') + '</td>';
					} else if (currentStatsTab === 'daily' || currentStatsTab === 'monthly') {
						// Daily and Monthly views: Date/Month, Models, then numeric columns
						html += '<td>' + (row.date || row.month || '-') + '</td>';
						// Display models on separate lines
						if (row.models && row.models.length > 0) {
							const modelDisplay = row.models.map(model => {
								// Prefer the single source of truth for known model IDs (e.g. Fable 5, Sonnet 5)
								if (modelDisplayNames[model]) {
									return modelDisplayNames[model];
								}
								// Extract model name (remove version if present)
								const modelParts = model.split('-');
								if (modelParts[0] === 'claude' && modelParts.length > 2) {
									// Handle claude-3-opus, claude-3-5-sonnet, claude-opus-4, etc.
									if (modelParts[1] === '3' && modelParts[2] === '5') {
										// claude-3-5-sonnet -> Sonnet 3.5
										const modelName = modelParts[3];
										return modelName.charAt(0).toUpperCase() + modelName.slice(1) + ' 3.5';
									} else if (modelParts[1] === '3') {
										// claude-3-opus -> Opus 3, claude-3-haiku -> Haiku 3
										const modelName = modelParts[2];
										return modelName.charAt(0).toUpperCase() + modelName.slice(1) + ' 3';
									} else if (modelParts[1] === 'opus' && modelParts[2] === '4') {
										// Check if opus-4-8, opus-4-7, opus-4-6, opus-4-5 or opus-4-1
										if (modelParts[3] === '8') {
											return 'Opus 4.8'; // claude-opus-4-8 -> Opus 4.8
										} else if (modelParts[3] === '7') {
											return 'Opus 4.7'; // claude-opus-4-7 -> Opus 4.7
										} else if (modelParts[3] === '6') {
											return 'Opus 4.6'; // claude-opus-4-6 -> Opus 4.6
										} else if (modelParts[3] === '5') {
											return 'Opus 4.5'; // claude-opus-4-5-20251101 -> Opus 4.5 (history only)
										} else if (modelParts[3] === '1') {
											return 'Opus 4.1'; // claude-opus-4-1-20250805 -> Opus 4.1
										}
										return 'Opus 4'; // claude-opus-4 -> Opus 4
									} else if (modelParts[1] === 'sonnet' && modelParts[2] === '4') {
										if (modelParts[3] === '6') {
											return 'Sonnet 4.6'; // claude-sonnet-4-6 -> Sonnet 4.6
										} else if (modelParts[3] === '5') {
											return 'Sonnet 4.5'; // claude-sonnet-4-5-20250929 -> Sonnet 4.5
										}
										return 'Sonnet 4'; // claude-sonnet-4 -> Sonnet 4
									} else {
										return modelParts[1]; // fallback
									}
								}
								return model; // return as-is if doesn't match pattern
							}).join('<br>');
							html += '<td>' + modelDisplay + '</td>';
						} else {
							html += '<td>inactive</td>';
						}
						html += '<td>' + (row.cacheReadTokens || 0).toLocaleString() + '</td>';
						html += '<td>' + (row.inputTokens || 0).toLocaleString() + '</td>';
						html += '<td>' + (row.cacheCreationTokens || 0).toLocaleString() + '</td>';
						html += '<td>' + (row.outputTokens || 0).toLocaleString() + '</td>';
						// Total Input Tokens = Input Tokens + Cache Read
						const totalInputTokens = (row.inputTokens || 0) + (row.cacheReadTokens || 0);
						html += '<td><span class="stats-table-input-value">' + totalInputTokens.toLocaleString() + '</span></td>';
						// Total Output Tokens = Output Tokens + Cache Creation
						const totalOutputTokens = (row.outputTokens || 0) + (row.cacheCreationTokens || 0);
						html += '<td><span class="stats-table-output-value">' + totalOutputTokens.toLocaleString() + '</span></td>';
						html += '<td>' + (row.totalTokens || 0).toLocaleString() + '</td>';
						html += '<td><span class="stats-table-cost-value">$' + (row.cost || 0).toFixed(4) + '</span></td>';
					} else if (currentStatsTab === 'session') {
						// Session view: Project name only, Models, numeric columns, Cost, Last Activity
						const projectName = row.session || '-';
						html += '<td>' + projectName + '</td>';
						// Display models on separate lines (same logic as daily/monthly)
						if (row.models && row.models.length > 0) {
							const modelDisplay = row.models.map(model => {
								// Prefer the single source of truth for known model IDs (e.g. Fable 5, Sonnet 5)
								if (modelDisplayNames[model]) {
									return modelDisplayNames[model];
								}
								// Extract model name (remove version if present)
								const modelParts = model.split('-');
								if (modelParts[0] === 'claude' && modelParts.length > 2) {
									// Handle claude-3-opus, claude-3-5-sonnet, claude-opus-4, etc.
									if (modelParts[1] === '3' && modelParts[2] === '5') {
										// claude-3-5-sonnet -> Sonnet 3.5
										const modelName = modelParts[3];
										return modelName.charAt(0).toUpperCase() + modelName.slice(1) + ' 3.5';
									} else if (modelParts[1] === '3') {
										// claude-3-opus -> Opus 3, claude-3-haiku -> Haiku 3
										const modelName = modelParts[2];
										return modelName.charAt(0).toUpperCase() + modelName.slice(1) + ' 3';
									} else if (modelParts[1] === 'opus' && modelParts[2] === '4') {
										// Check if opus-4-8, opus-4-7, opus-4-6, opus-4-5 or opus-4-1
										if (modelParts[3] === '8') {
											return 'Opus 4.8'; // claude-opus-4-8 -> Opus 4.8
										} else if (modelParts[3] === '7') {
											return 'Opus 4.7'; // claude-opus-4-7 -> Opus 4.7
										} else if (modelParts[3] === '6') {
											return 'Opus 4.6'; // claude-opus-4-6 -> Opus 4.6
										} else if (modelParts[3] === '5') {
											return 'Opus 4.5'; // claude-opus-4-5-20251101 -> Opus 4.5 (history only)
										} else if (modelParts[3] === '1') {
											return 'Opus 4.1'; // claude-opus-4-1-20250805 -> Opus 4.1
										}
										return 'Opus 4'; // claude-opus-4 -> Opus 4
									} else if (modelParts[1] === 'sonnet' && modelParts[2] === '4') {
										if (modelParts[3] === '6') {
											return 'Sonnet 4.6'; // claude-sonnet-4-6 -> Sonnet 4.6
										} else if (modelParts[3] === '5') {
											return 'Sonnet 4.5'; // claude-sonnet-4-5-20250929 -> Sonnet 4.5
										}
										return 'Sonnet 4'; // claude-sonnet-4 -> Sonnet 4
									} else {
										return modelParts[1]; // fallback
									}
								}
								return model; // return as-is if doesn't match pattern
							}).join('<br>');
							html += '<td>' + modelDisplay + '</td>';
						} else {
							html += '<td>inactive</td>';
						}
						// New column order: cache read, input, cache creation, output, total input, total output, total tokens, cost, last activity
						html += '<td>' + (row.cacheReadTokens || 0).toLocaleString() + '</td>';
						html += '<td>' + (row.inputTokens || 0).toLocaleString() + '</td>';
						html += '<td>' + (row.cacheCreationTokens || 0).toLocaleString() + '</td>';
						html += '<td>' + (row.outputTokens || 0).toLocaleString() + '</td>';
						// Calculate total input and total output
						const totalInput = (row.inputTokens || 0) + (row.cacheReadTokens || 0);
						const totalOutput = (row.outputTokens || 0) + (row.cacheCreationTokens || 0);
						html += '<td><span class="stats-table-input-value">' + totalInput.toLocaleString() + '</span></td>';
						html += '<td><span class="stats-table-output-value">' + totalOutput.toLocaleString() + '</span></td>';
						html += '<td>' + (row.totalTokens || 0).toLocaleString() + '</td>';
						html += '<td><span class="stats-table-cost-value">$' + (row.cost || 0).toFixed(4) + '</span></td>';
						html += '<td>' + (row.lastActivity || '-') + '</td>';
					}
					html += '</tr>';
				});
				
				// Add totals row
				if (data.totals) {
					html += '<tr class="stats-totals">';
					html += '<td><strong>Total</strong></td>';
					
					if (currentStatsTab === 'daily' || currentStatsTab === 'monthly') {
						html += '<td><strong>-</strong></td>'; // Models column
						// New column order: cache read, input, cache creation, output, total input, total output, total tokens, cost
						html += '<td><strong>' + (data.totals.cacheReadTokens || 0).toLocaleString() + '</strong></td>';
						html += '<td><strong>' + (data.totals.inputTokens || 0).toLocaleString() + '</strong></td>';
						html += '<td><strong>' + (data.totals.cacheCreationTokens || 0).toLocaleString() + '</strong></td>';
						html += '<td><strong>' + (data.totals.outputTokens || 0).toLocaleString() + '</strong></td>';
						// Calculate total input and total output
						const totalInputSum = (data.totals.inputTokens || 0) + (data.totals.cacheReadTokens || 0);
						const totalOutputSum = (data.totals.outputTokens || 0) + (data.totals.cacheCreationTokens || 0);
						html += '<td><strong><span class="stats-table-input-value">' + totalInputSum.toLocaleString() + '</span></strong></td>';
						html += '<td><strong><span class="stats-table-output-value">' + totalOutputSum.toLocaleString() + '</span></strong></td>';
						html += '<td><strong>' + (data.totals.totalTokens || 0).toLocaleString() + '</strong></td>';
						html += '<td><strong><span class="stats-table-cost-value">$' + (data.totals.cost || 0).toFixed(4) + '</span></strong></td>';
					} else if (currentStatsTab === 'session') {
						html += '<td><strong>-</strong></td>'; // Models column
						// Session view new column order
						html += '<td><strong>' + (data.totals.cacheReadTokens || 0).toLocaleString() + '</strong></td>';
						html += '<td><strong>' + (data.totals.inputTokens || 0).toLocaleString() + '</strong></td>';
						html += '<td><strong>' + (data.totals.cacheCreationTokens || 0).toLocaleString() + '</strong></td>';
						html += '<td><strong>' + (data.totals.outputTokens || 0).toLocaleString() + '</strong></td>';
						// Calculate total input and total output
						const totalInputSum = (data.totals.inputTokens || 0) + (data.totals.cacheReadTokens || 0);
						const totalOutputSum = (data.totals.outputTokens || 0) + (data.totals.cacheCreationTokens || 0);
						html += '<td><strong><span class="stats-table-input-value">' + totalInputSum.toLocaleString() + '</span></strong></td>';
						html += '<td><strong><span class="stats-table-output-value">' + totalOutputSum.toLocaleString() + '</span></strong></td>';
						html += '<td><strong>' + (data.totals.totalTokens || 0).toLocaleString() + '</strong></td>';
						html += '<td><strong><span class="stats-table-cost-value">$' + (data.totals.cost || 0).toFixed(4) + '</span></strong></td>';
						html += '<td><strong>-</strong></td>'; // Last Activity column
					}
					
					if (currentStatsTab === 'blocks') {
						html += '<td><strong>-</strong></td>'; // Status column
					}
					
					html += '</tr>';
				}
			} else {
				const colspanValue = currentStatsTab === 'session' ? '11' : (currentStatsTab === 'daily' || currentStatsTab === 'monthly' ? '10' : '10');
				html += '<tr><td colspan="' + colspanValue + '" class="stats-empty">No data available</td></tr>';
			}
			
			html += '</tbody></table>';
			html += '</div>';
			
			statsContent.innerHTML = html;
		}

		function handleClipboardText(text) {
			if (!text) return;
			
			// Insert text at cursor position
			const start = messageInput.selectionStart;
			const end = messageInput.selectionEnd;
			const currentValue = messageInput.value;
			
			const newValue = currentValue.substring(0, start) + text + currentValue.substring(end);
			messageInput.value = newValue;
			
			// Set cursor position after pasted text
			const newCursorPos = start + text.length;
			messageInput.setSelectionRange(newCursorPos, newCursorPos);
			
			// Trigger input event to adjust height
			messageInput.dispatchEvent(new Event('input', { bubbles: true }));
		}

		// Settings functions

		function toggleSettings() {
			const settingsModal = document.getElementById('settingsModal');
			if (settingsModal.style.display === 'none') {
				// Request current settings from VS Code
				vscode.postMessage({
					type: 'getSettings'
				});
				settingsModal.style.display = 'flex';
				// Also check MCP status when opening settings
				setTimeout(() => {
					vscode.postMessage({
						type: 'testMcpConnection'
					});
				}, 100);
			} else {
				hideSettingsModal();
			}
		}

		function hideSettingsModal() {
			closeModal('settingsModal');
		}
		
		function testMcpConnection() {
			vscode.postMessage({
				type: 'testMcpConnection'
			});
		}

		function updateMcpStatus(data) {
			const statusElement = document.getElementById('mcpStatusValue');
			if (!statusElement) return;
			
			let statusText = '';
			let statusColor = '';
			
			switch (data.status) {
				case 'disabled':
					statusText = 'Disabled';
					statusColor = 'var(--vscode-descriptionForeground)';
					break;
				case 'configured':
					statusText = data.message || 'Configured';
					statusColor = 'var(--vscode-charts-blue)';
					break;
				case 'testing':
					statusText = data.message || 'Testing...';
					statusColor = 'var(--vscode-charts-yellow)';
					break;
				case 'connected':
					statusText = data.message || 'Connected';
					statusColor = 'var(--vscode-charts-green)';
					break;
				case 'error':
					statusText = data.message || 'Error';
					statusColor = 'var(--vscode-charts-red)';
					break;
				default:
					statusText = 'Unknown';
					statusColor = 'var(--vscode-descriptionForeground)';
			}
			
			statusElement.textContent = statusText;
			statusElement.style.color = statusColor;
			
			// If we have server details, we could display them
			if (data.servers && data.servers.length > 0) {
				console.log('MCP Servers:', data.servers);
			}
		}

		let mcpServerCount = 0;
		// Store expansion state for each server
		const mcpServerExpandStates = new Map();
		
		function addMcpServer(serverConfigOrScope = null, scopeParam = null) {
			// Handle parameters: support addMcpServer('global') or addMcpServer(config, 'global')
			let serverConfig = null;
			let scope = 'global';

			if (typeof serverConfigOrScope === 'string') {
				// addMcpServer('global') or addMcpServer('workspace')
				scope = serverConfigOrScope;
			} else if (serverConfigOrScope && typeof serverConfigOrScope === 'object') {
				// addMcpServer(config, 'global')
				serverConfig = serverConfigOrScope;
				scope = scopeParam || 'global';
			}

			mcpServerCount++;
			const serverId = 'mcp-server-' + mcpServerCount;

			// Select target list based on scope
			const listId = scope === 'workspace' ? 'mcpWorkspaceServersList' : 'mcpGlobalServersList';
			const serversList = document.getElementById(listId);

			// Hide empty state hint
			const emptyId = scope === 'workspace' ? 'mcpWorkspaceEmpty' : 'mcpGlobalEmpty';
			const emptyHint = document.getElementById(emptyId);
			if (emptyHint) emptyHint.style.display = 'none';

			// Initialize as collapsed state
			mcpServerExpandStates.set(serverId, false);
			
			const serverDiv = document.createElement('div');
			serverDiv.className = 'mcp-server-item';
			serverDiv.id = serverId;
			serverDiv.style.cssText = 'border: 1px solid var(--vscode-panel-border); border-radius: 4px; margin-bottom: 12px; overflow: hidden; transition: box-shadow 0.2s;';
			
			// Create always visible header section
			const headerDiv = document.createElement('div');
			headerDiv.className = 'mcp-server-header';
			headerDiv.style.cssText = 'display: flex; justify-content: space-between; align-items: center; padding: 12px; cursor: pointer; user-select: none; transition: background-color 0.2s;';

			// Add mouse hover effect
			headerDiv.onmouseenter = () => {
				headerDiv.style.backgroundColor = 'var(--vscode-list-hoverBackground)';
			};
			headerDiv.onmouseleave = () => {
				headerDiv.style.backgroundColor = 'transparent';
			};

			// Left side: expand icon + server name
			const titleSection = document.createElement('div');
			titleSection.style.cssText = 'display: flex; align-items: center; gap: 8px;';

			// Expand/collapse icon - using green highlight
			const expandIcon = document.createElement('span');
			expandIcon.className = 'mcp-expand-icon';
			expandIcon.style.cssText = 'display: inline-block; width: 12px; transition: transform 0.2s; font-size: 10px; color: var(--vscode-charts-green);';
			expandIcon.textContent = '▶';

			// Server name (dynamically updated)
			const serverNameDisplay = document.createElement('span');
			serverNameDisplay.className = 'mcp-server-name-display';
			serverNameDisplay.style.cssText = 'font-size: 13px; font-weight: 500;';
			serverNameDisplay.textContent = serverConfig?.name || 'MCP Server';

			titleSection.appendChild(expandIcon);
			titleSection.appendChild(serverNameDisplay);

			// Right side: action buttons
			const buttonsDiv = document.createElement('div');
			buttonsDiv.style.cssText = 'display: flex; gap: 4px;';
			
			const viewToolsBtn = document.createElement('button');
			viewToolsBtn.className = 'btn outlined';
			viewToolsBtn.style.cssText = 'font-size: 11px; padding: 3px 8px; min-height: 22px;';
			viewToolsBtn.textContent = 'View Tools';
			viewToolsBtn.onclick = (e) => {
				e.stopPropagation(); // Prevent triggering header click event
				toggleMcpTools(serverId);
			};

			const removeBtn = document.createElement('button');
			removeBtn.className = 'btn outlined';
			removeBtn.style.cssText = 'font-size: 11px; padding: 3px 8px; min-height: 22px;';
			removeBtn.textContent = 'Remove';
			removeBtn.onclick = (e) => {
				e.stopPropagation(); // Prevent triggering header click event
				removeMcpServer(serverId, scope);
			};
			
			buttonsDiv.appendChild(viewToolsBtn);
			buttonsDiv.appendChild(removeBtn);
			
			headerDiv.appendChild(titleSection);
			headerDiv.appendChild(buttonsDiv);
			
			// Create collapsible details section
			const detailsDiv = document.createElement('div');
			detailsDiv.className = 'mcp-server-details';
			detailsDiv.style.cssText = 'max-height: 0; overflow: hidden; transition: max-height 0.3s ease-out;';
			
			const detailsContent = document.createElement('div');
			detailsContent.style.cssText = 'padding: 0 12px 12px 12px;';
			
			const fieldsDiv = document.createElement('div');
			fieldsDiv.style.cssText = 'display: grid; gap: 8px;';
			
			// Name field
			const nameDiv = createField('Name', 'mcp-server-name', 'my-server', serverConfig?.name || '');
			// Listen to name changes, update header display
			const nameInput = nameDiv.querySelector('input');
			nameInput.oninput = () => {
				serverNameDisplay.textContent = nameInput.value || 'MCP Server';
			};
			
			// Command field
			const commandDiv = createField('Command', 'mcp-server-command', 'npx -y @modelcontextprotocol/server-sqlite', serverConfig?.command || '');

			// Args field - handle array or string format
			let argsDisplayValue = '';
			if (serverConfig?.args) {
				if (Array.isArray(serverConfig.args)) {
					argsDisplayValue = serverConfig.args.join(' ');
				} else if (typeof serverConfig.args === 'string') {
					argsDisplayValue = serverConfig.args;
				}
			}
			const argsDiv = createField('Arguments (optional)', 'mcp-server-args', '--db path/to/database.db', argsDisplayValue);

			// Env field - handle object or string format
			let envDisplayValue = '';
			if (serverConfig?.env) {
				if (typeof serverConfig.env === 'object') {
					envDisplayValue = Object.keys(serverConfig.env).length > 0 ? JSON.stringify(serverConfig.env) : '';
				} else if (typeof serverConfig.env === 'string') {
					envDisplayValue = serverConfig.env;
				}
			}
			const envDiv = createField('Environment Variables (optional)', 'mcp-server-env', '{"GEMINI_API_KEY":"xxx"} or {"GOOGLE_GENAI_USE_VERTEXAI":"true", "GOOGLE_CLOUD_PROJECT":"xxx"}', envDisplayValue);

			fieldsDiv.appendChild(nameDiv);
			fieldsDiv.appendChild(commandDiv);
			fieldsDiv.appendChild(argsDiv);
			fieldsDiv.appendChild(envDiv);
			
			detailsContent.appendChild(fieldsDiv);
			
			// Tools section (as part of details)
			const toolsSection = document.createElement('div');
			toolsSection.id = \`tools-\${serverId}\`;
			toolsSection.style.cssText = 'display: none; margin-top: 12px; padding: 12px; background: var(--vscode-editor-background); border-radius: 4px;';
			toolsSection.innerHTML = '<p style="text-align: center; color: var(--vscode-descriptionForeground);">Loading tools...</p>';
			
			detailsContent.appendChild(toolsSection);
			detailsDiv.appendChild(detailsContent);
			
			// Click header to toggle expand/collapse
			headerDiv.onclick = (e) => {
				// If clicked on button, don't handle
				if (e.target instanceof HTMLButtonElement) return;

				const isExpanded = mcpServerExpandStates.get(serverId);
				mcpServerExpandStates.set(serverId, !isExpanded);

				if (!isExpanded) {
					// Expand
					expandIcon.style.transform = 'rotate(90deg)';
					detailsDiv.style.maxHeight = detailsContent.scrollHeight + 'px';
					serverDiv.style.boxShadow = '0 0 0 1px var(--vscode-focusBorder)';
				} else {
					// Collapse
					expandIcon.style.transform = 'rotate(0deg)';
					detailsDiv.style.maxHeight = '0';
					serverDiv.style.boxShadow = 'none';
					// If tools list is expanded, hide it too
					if (toolsSection.style.display !== 'none') {
						toolsSection.style.display = 'none';
						viewToolsBtn.textContent = 'View Tools';
					}
				}
			};

			// Support keyboard navigation
			headerDiv.setAttribute('tabindex', '0');
			headerDiv.onkeydown = (e) => {
				if (e.key === 'Enter' || e.key === ' ') {
					e.preventDefault();
					headerDiv.click();
				}
			};
			
			serverDiv.appendChild(headerDiv);
			serverDiv.appendChild(detailsDiv);
			serversList.appendChild(serverDiv);
			
			function createField(label, className, placeholder, value) {
				const div = document.createElement('div');

				const labelEl = document.createElement('label');
				labelEl.style.cssText = 'display: block; margin-bottom: 4px; font-size: 11px; color: var(--vscode-descriptionForeground);';
				labelEl.textContent = label;

				const input = document.createElement('input');
				input.type = 'text';
				input.className = className + ' file-search-input';
				input.style.cssText = 'width: 100%; box-sizing: border-box;';
				input.placeholder = placeholder;
				input.value = value;
				// Use closure to capture scope, ensuring update to correct config level
				input.onchange = () => updateMcpSettingsForScope(scope);

				div.appendChild(labelEl);
				div.appendChild(input);

				return div;
			}
		}

		// ===== HTTP/SSE MCP Server Functions =====
		function addHttpMcpServer(serverConfigOrScope = null, scopeParam = null) {
			// Handle parameters: support addHttpMcpServer('global') or addHttpMcpServer(config, 'global')
			let serverConfig = null;
			let scope = 'global';

			if (typeof serverConfigOrScope === 'string') {
				scope = serverConfigOrScope;
			} else if (serverConfigOrScope && typeof serverConfigOrScope === 'object') {
				serverConfig = serverConfigOrScope;
				scope = scopeParam || 'global';
			}

			mcpServerCount++;
			const serverId = 'mcp-server-' + mcpServerCount;

			// Select target list based on scope
			const listId = scope === 'workspace' ? 'mcpWorkspaceServersList' : 'mcpGlobalServersList';
			const serversList = document.getElementById(listId);

			// Hide empty state hint
			const emptyId = scope === 'workspace' ? 'mcpWorkspaceEmpty' : 'mcpGlobalEmpty';
			const emptyHint = document.getElementById(emptyId);
			if (emptyHint) emptyHint.style.display = 'none';

			// Initialize to collapsed state
			mcpServerExpandStates.set(serverId, false);

			const serverDiv = document.createElement('div');
			serverDiv.className = 'mcp-server-item http-server';
			serverDiv.id = serverId;
			serverDiv.setAttribute('data-server-type', serverConfig?.type || 'http');
			serverDiv.style.cssText = 'border: 1px solid var(--vscode-panel-border); border-radius: 4px; margin-bottom: 12px; overflow: hidden; transition: box-shadow 0.2s;';

			// Create always-visible header section
			const headerDiv = document.createElement('div');
			headerDiv.className = 'mcp-server-header';
			headerDiv.style.cssText = 'display: flex; justify-content: space-between; align-items: center; padding: 12px; cursor: pointer; user-select: none; transition: background-color 0.2s;';

			// Add mouse hover effect
			headerDiv.onmouseenter = () => {
				headerDiv.style.backgroundColor = 'var(--vscode-list-hoverBackground)';
			};
			headerDiv.onmouseleave = () => {
				headerDiv.style.backgroundColor = 'transparent';
			};

			// Left side: expand icon + server name
			const titleSection = document.createElement('div');
			titleSection.style.cssText = 'display: flex; align-items: center; gap: 8px;';

			// Expand/collapse icon
			const expandIcon = document.createElement('span');
			expandIcon.className = 'mcp-expand-icon';
			expandIcon.style.cssText = 'display: inline-block; width: 12px; transition: transform 0.2s; font-size: 10px; color: var(--vscode-charts-green);';
			expandIcon.textContent = '▶';

			// Server name (dynamic update) - removed typeIcon
			const serverNameDisplay = document.createElement('span');
			serverNameDisplay.className = 'mcp-server-name-display';
			serverNameDisplay.style.cssText = 'font-size: 13px; font-weight: 500;';
			serverNameDisplay.textContent = serverConfig?.name || 'my-http-server';

			titleSection.appendChild(expandIcon);
			titleSection.appendChild(serverNameDisplay);

			// Right side: action buttons
			const buttonsDiv = document.createElement('div');
			buttonsDiv.style.cssText = 'display: flex; gap: 4px;';

			const viewToolsBtn = document.createElement('button');
			viewToolsBtn.className = 'btn outlined';
			viewToolsBtn.style.cssText = 'font-size: 11px; padding: 3px 8px; min-height: 22px;';
			viewToolsBtn.textContent = 'View Tools';
			viewToolsBtn.onclick = (e) => {
				e.stopPropagation();
				toggleMcpTools(serverId);
			};

			const removeBtn = document.createElement('button');
			removeBtn.className = 'btn outlined';
			removeBtn.style.cssText = 'font-size: 11px; padding: 3px 8px; min-height: 22px;';
			removeBtn.textContent = 'Remove';
			removeBtn.onclick = (e) => {
				e.stopPropagation();
				removeMcpServer(serverId, scope);
			};

			buttonsDiv.appendChild(viewToolsBtn);
			buttonsDiv.appendChild(removeBtn);

			headerDiv.appendChild(titleSection);
			headerDiv.appendChild(buttonsDiv);

			// Create collapsible details section
			const detailsDiv = document.createElement('div');
			detailsDiv.className = 'mcp-server-details';
			detailsDiv.style.cssText = 'max-height: 0; overflow: hidden; transition: max-height 0.3s ease-out;';

			const detailsContent = document.createElement('div');
			detailsContent.style.cssText = 'padding: 0 12px 12px 12px;';

			const fieldsDiv = document.createElement('div');
			fieldsDiv.style.cssText = 'display: grid; gap: 8px;';

			// Name field
			const nameDiv = createHttpField('Name', 'mcp-server-name', 'my-http-server', serverConfig?.name || '');
			const nameInput = nameDiv.querySelector('input');
			nameInput.oninput = () => {
				serverNameDisplay.textContent = nameInput.value || 'my-http-server';
			};

			// Transport Type field
			const typeDiv = createHttpTypeField(serverConfig?.type || 'http');

			// URL field
			const urlDiv = createHttpField('Server URL', 'mcp-server-url', 'http://example.com:3000/mcp', serverConfig?.url || '');

			fieldsDiv.appendChild(nameDiv);
			fieldsDiv.appendChild(typeDiv);
			fieldsDiv.appendChild(urlDiv);

			// Headers section
			const headersSection = document.createElement('div');
			headersSection.className = 'headers-section';
			headersSection.style.cssText = 'margin-top: 8px;';

			const headersLabel = document.createElement('label');
			headersLabel.style.cssText = 'display: block; margin-bottom: 4px; font-size: 11px; color: var(--vscode-descriptionForeground);';
			headersLabel.textContent = 'HTTP Headers (Optional)';

			const headersContainer = document.createElement('div');
			headersContainer.className = 'headers-container';
			headersContainer.style.cssText = 'display: grid; gap: 4px;';

			// If saved headers exist, render them
			if (serverConfig?.headers) {
				Object.entries(serverConfig.headers).forEach(([key, value]) => {
					addHeaderRow(headersContainer, key, value);
				});
			}

			const addHeaderBtn = document.createElement('button');
			addHeaderBtn.className = 'btn outlined';
			addHeaderBtn.style.cssText = 'font-size: 11px; padding: 4px 8px; margin-top: 4px;';
			addHeaderBtn.textContent = '+ Add Header';
			addHeaderBtn.onclick = () => addHeaderRow(headersContainer, '', '');

			headersSection.appendChild(headersLabel);
			headersSection.appendChild(headersContainer);
			headersSection.appendChild(addHeaderBtn);

			fieldsDiv.appendChild(headersSection);

			// Security warning
			const warningDiv = document.createElement('div');
			warningDiv.style.cssText = 'margin-top: 8px; padding: 8px; background: var(--vscode-inputValidation-warningBackground); border: 1px solid var(--vscode-inputValidation-warningBorder); border-radius: 4px; font-size: 11px;';
			warningDiv.innerHTML = '⚠️ Warning: Sensitive information (e.g., Authorization tokens) will be saved in your local settings.json file. Please keep it secure.';

			fieldsDiv.appendChild(warningDiv);
			detailsContent.appendChild(fieldsDiv);

			// Tools section
			const toolsSection = document.createElement('div');
			toolsSection.id = \`tools-\${serverId}\`;
			toolsSection.style.cssText = 'display: none; margin-top: 12px; padding: 12px; background: var(--vscode-editor-background); border-radius: 4px;';
			toolsSection.innerHTML = '<p style="text-align: center; color: var(--vscode-descriptionForeground);">Loading tools...</p>';

			detailsContent.appendChild(toolsSection);
			detailsDiv.appendChild(detailsContent);

			// Click header to toggle expand/collapse
			headerDiv.onclick = (e) => {
				if (e.target instanceof HTMLButtonElement) return;

				const isExpanded = mcpServerExpandStates.get(serverId);
				mcpServerExpandStates.set(serverId, !isExpanded);

				if (!isExpanded) {
					expandIcon.style.transform = 'rotate(90deg)';
					detailsDiv.style.maxHeight = detailsContent.scrollHeight + 'px';
					serverDiv.style.boxShadow = '0 0 0 1px var(--vscode-focusBorder)';
				} else {
					expandIcon.style.transform = 'rotate(0deg)';
					detailsDiv.style.maxHeight = '0';
					serverDiv.style.boxShadow = 'none';
					if (toolsSection.style.display !== 'none') {
						toolsSection.style.display = 'none';
						viewToolsBtn.textContent = 'View Tools';
					}
				}
			};

			// Support keyboard operation
			headerDiv.setAttribute('tabindex', '0');
			headerDiv.onkeydown = (e) => {
				if (e.key === 'Enter' || e.key === ' ') {
					e.preventDefault();
					headerDiv.click();
				}
			};

			serverDiv.appendChild(headerDiv);
			serverDiv.appendChild(detailsDiv);
			serversList.appendChild(serverDiv);

			// Helper functions
			function createHttpField(label, className, placeholder, value) {
				const div = document.createElement('div');

				const labelEl = document.createElement('label');
				labelEl.style.cssText = 'display: block; margin-bottom: 4px; font-size: 11px; color: var(--vscode-descriptionForeground);';
				labelEl.textContent = label;

				const input = document.createElement('input');
				input.type = 'text';
				input.className = className + ' file-search-input';
				input.style.cssText = 'width: 100%; box-sizing: border-box;';
				input.placeholder = placeholder;
				input.value = value;
				// Use closure to capture scope, ensuring update to correct config level
				input.onchange = () => updateMcpSettingsForScope(scope);

				div.appendChild(labelEl);
				div.appendChild(input);

				return div;
			}

			function createHttpTypeField(selectedType) {
				const div = document.createElement('div');

				const labelEl = document.createElement('label');
				labelEl.style.cssText = 'display: block; margin-bottom: 4px; font-size: 11px; color: var(--vscode-descriptionForeground);';
				labelEl.textContent = 'Transport Type';

				const radioContainer = document.createElement('div');
				radioContainer.style.cssText = 'display: flex; gap: 16px;';

				['http', 'sse'].forEach(type => {
					const radioLabel = document.createElement('label');
					radioLabel.style.cssText = 'display: flex; align-items: center; gap: 4px; font-size: 12px; cursor: pointer;';

					const radio = document.createElement('input');
					radio.type = 'radio';
					radio.name = 'transport-type-' + serverId;
					radio.value = type;
					radio.className = 'mcp-transport-type';
					radio.checked = type === selectedType;
					radio.onchange = () => {
						serverDiv.setAttribute('data-server-type', type);
						// Use closure to capture scope, ensuring update to correct config level
						updateMcpSettingsForScope(scope);
					};

					const text = document.createElement('span');
					text.textContent = type.toUpperCase();

					radioLabel.appendChild(radio);
					radioLabel.appendChild(text);
					radioContainer.appendChild(radioLabel);
				});

				div.appendChild(labelEl);
				div.appendChild(radioContainer);

				return div;
			}

			function addHeaderRow(container, key, value) {
				const rowDiv = document.createElement('div');
				rowDiv.style.cssText = 'display: flex; gap: 4px; align-items: center;';

				const keyInput = document.createElement('input');
				keyInput.type = 'text';
				keyInput.className = 'header-key file-search-input';
				keyInput.style.cssText = 'flex: 1;';
				keyInput.placeholder = 'Header name (e.g., Authorization)';
				keyInput.value = key;
				// Use closure to capture scope, ensuring update to correct config level
				keyInput.onchange = () => updateMcpSettingsForScope(scope);

				const valueInput = document.createElement('input');
				valueInput.type = 'text';
				valueInput.className = 'header-value file-search-input';
				valueInput.style.cssText = 'flex: 2;';
				valueInput.placeholder = 'Header value (e.g., Bearer token...)';
				valueInput.value = value;
				// Use closure to capture scope, ensuring update to correct config level
				valueInput.onchange = () => updateMcpSettingsForScope(scope);

				const removeBtn = document.createElement('button');
				removeBtn.className = 'btn outlined';
				removeBtn.style.cssText = 'font-size: 11px; padding: 3px 6px;';
				removeBtn.textContent = '×';
				removeBtn.onclick = () => {
					rowDiv.remove();
					// Use closure to capture scope, ensuring update to correct config level
					updateMcpSettingsForScope(scope);
					// Recalculate expanded area height
					updateDetailsHeight();
				};

				rowDiv.appendChild(keyInput);
				rowDiv.appendChild(valueInput);
				rowDiv.appendChild(removeBtn);
				container.appendChild(rowDiv);

				// Recalculate expanded area height after adding header
				// Use setTimeout to ensure DOM update completes
				setTimeout(() => updateDetailsHeight(), 0);

				return rowDiv;
			}

			// Helper function: update expanded area height
			function updateDetailsHeight() {
				const isExpanded = mcpServerExpandStates.get(serverId);
				if (isExpanded) {
					// Only update height when expanded
					detailsDiv.style.maxHeight = detailsContent.scrollHeight + 'px';
				}
			}
		}

		function removeMcpServer(serverId, scope) {
			const serverEl = document.getElementById(serverId);
			if (serverEl) {
				serverEl.remove();
				// Update settings for corresponding scope level
				updateMcpSettingsForScope(scope || 'global');
			}
		}

		/**
		 * Load MCP servers to specified section
		 * @param servers Server list
		 * @param scope 'global' | 'workspace'
		 */
		function loadMcpServersToSection(servers, scope) {
			const listId = scope === 'global' ? 'mcpGlobalServersList' : 'mcpWorkspaceServersList';
			const emptyId = scope === 'global' ? 'mcpGlobalEmpty' : 'mcpWorkspaceEmpty';
			const serversList = document.getElementById(listId);
			const emptyHint = document.getElementById(emptyId);

			if (!serversList) return;

			serversList.innerHTML = '';

			if (!servers || servers.length === 0) {
				if (emptyHint) emptyHint.style.display = 'block';
				return;
			}

			if (emptyHint) emptyHint.style.display = 'none';

			servers.forEach(server => {
				if (server.type === 'http' || server.type === 'sse') {
					addHttpMcpServer(server, scope);
				} else {
					addMcpServer(server, scope);
				}
			});
		}

		/**
		 * Update MCP settings for specified scope
		 * @param scope 'global' | 'workspace'
		 */
		function updateMcpSettingsForScope(scope) {
			const listId = scope === 'global' ? 'mcpGlobalServersList' : 'mcpWorkspaceServersList';
			const serversList = document.getElementById(listId);
			if (!serversList) return;

			const servers = [];
			const serverElements = serversList.querySelectorAll('.mcp-server-item');

			serverElements.forEach((serverEl) => {
				const serverType = serverEl.getAttribute('data-server-type');
				const nameInput = serverEl.querySelector('input.mcp-server-name');

				if (!nameInput || !nameInput.value) {
					return;
				}

				if (serverType === 'http' || serverType === 'sse') {
					// Http/SSE type server
					const urlInput = serverEl.querySelector('input.mcp-server-url');
					const server = {
						name: nameInput.value,
						type: serverType,
						url: urlInput?.value || ''
					};
					servers.push(server);
				} else {
					// stdio type server
					const commandInput = serverEl.querySelector('input.mcp-server-command');
					const argsInput = serverEl.querySelector('input.mcp-server-args');
					const envInput = serverEl.querySelector('input.mcp-server-env');

					// Parse args: convert space-separated string to array
					const argsStr = argsInput?.value || '';
					let argsArray = [];
					if (argsStr.trim()) {
						// Simple space-separated parsing
						// Note: in template strings must use \\s instead of \s, otherwise interpreted as letter s
						argsArray = argsStr.split(/\\s+/).filter(arg => arg.length > 0);
					}

					// Parse env: try JSON or KEY=VALUE format
					const envStr = envInput?.value || '';
					let envObj = {};
					if (envStr.trim()) {
						try {
							// Try JSON parsing
							envObj = JSON.parse(envStr);
						} catch {
							// Try KEY=VALUE,KEY2=VALUE2 format
							envStr.split(',').forEach(pair => {
								const [key, ...valueParts] = pair.split('=');
								if (key && valueParts.length > 0) {
									envObj[key.trim()] = valueParts.join('=').trim();
								}
							});
						}
					}

					const server = {
						name: nameInput.value,
						command: commandInput?.value || '',
						args: argsArray,
						env: envObj
					};
					servers.push(server);
				}
			});

			// Send update request, specifying scope
			vscode.postMessage({
				type: 'updateMcpServers',
				scope: scope,
				servers: servers
			});
		}

		function toggleMcpTools(serverId) {
			const serverEl = document.getElementById(serverId);
			if (!serverEl) return;

			// First ensure details section is expanded
			const isExpanded = mcpServerExpandStates.get(serverId);
			if (!isExpanded) {
				// If server config is collapsed, expand it first
				const headerDiv = serverEl.querySelector('.mcp-server-header');
				headerDiv.click();
			}
			
			const toolsSection = document.getElementById(\`tools-\${serverId}\`);
			if (!toolsSection) return;
			
			const buttons = serverEl.querySelectorAll('button');
			const viewToolsBtn = buttons[0]; // First button is View Tools
			
			if (toolsSection.style.display === 'none') {
				// Show tools
				toolsSection.style.display = 'block';
				viewToolsBtn.textContent = 'Hide Tools';
				
				// Recalculate details height
				const detailsDiv = serverEl.querySelector('.mcp-server-details');
				const detailsContent = detailsDiv.querySelector('div');
				detailsDiv.style.maxHeight = detailsContent.scrollHeight + 'px';
				
				// Load tools if not already loaded
				if (!toolsSection.hasAttribute('data-loaded')) {
					const nameInput = serverEl.querySelector('.mcp-server-name');
					const serverName = nameInput?.value || 'Unknown Server';
					
					vscode.postMessage({
						type: 'getMcpTools',
						serverId: serverId,
						serverName: serverName
					});
				}
			} else {
				// Hide tools
				toolsSection.style.display = 'none';
				viewToolsBtn.textContent = 'View Tools';
				
				// Recalculate details height
				const detailsDiv = serverEl.querySelector('.mcp-server-details');
				const detailsContent = detailsDiv.querySelector('div');
				detailsDiv.style.maxHeight = detailsContent.scrollHeight + 'px';
			}
		}
		
		
		function displayMcpTools(data) {
			console.log('[MCP Tools] Received data:', data);

			// Prefer using serverId from backend for precise element targeting
			// This correctly distinguishes same-named servers in global and workspace
			let targetServerId = data.serverId || null;

			// If no serverId, fall back to finding by name (backward compatibility)
			if (!targetServerId) {
				const serverElements = document.querySelectorAll('.mcp-server-item');
				console.log('[MCP Tools] No serverId, looking for server by name:', data.serverName, 'among', serverElements.length, 'servers');

				serverElements.forEach(serverEl => {
					const nameInput = serverEl.querySelector('.mcp-server-name');
					if (nameInput && nameInput.value === data.serverName) {
						targetServerId = serverEl.id;
					}
				});
			}

			if (!targetServerId) {
				console.warn('[MCP Tools] Could not find server element for:', data.serverName);
				return;
			}

			console.log('[MCP Tools] Target server:', targetServerId);
			
			const toolsSection = document.getElementById(\`tools-\${targetServerId}\`);
			if (!toolsSection) return;
			
			toolsSection.setAttribute('data-loaded', 'true');
			
			if (data.error) {
				toolsSection.innerHTML = \`
					<div style="padding: 20px; color: var(--vscode-errorForeground);">
						<p style="font-weight: 600; margin-bottom: 8px;">Failed to get tool list</p>
						<p style="font-size: 12px; color: var(--vscode-descriptionForeground); margin-bottom: 12px;">\${data.error}</p>
						\${data.command ? \`<p style="font-size: 11px; font-family: 'Cascadia Mono', monospace; color: var(--vscode-descriptionForeground);">Command: <code>\${data.command}</code></p>\` : ''}
						<p style="font-size: 11px; margin-top: 12px; color: var(--vscode-descriptionForeground);">
							Please ensure the MCP server is installed and running correctly.
						</p>
					</div>
				\`;
				updateDetailsHeight(targetServerId);
				return;
			}
			
			const tools = data.tools || [];
			
			if (tools.length === 0) {
				toolsSection.innerHTML = \`
					<div style="text-align: center; padding: 20px; color: var(--vscode-descriptionForeground);">
						<p>This server does not provide any tools</p>
					</div>
				\`;
				updateDetailsHeight(targetServerId);
				return;
			}
			
			toolsSection.innerHTML = \`
				<div style="border-top: 1px solid var(--vscode-panel-border); padding-top: 12px;">
					<p style="font-size: 11px; color: var(--vscode-charts-green); font-family: 'Cascadia Mono', 'Courier New', monospace; margin: 0 0 8px 0;">
						Successfully connected to \${tools.length} tool(s)
					</p>
					<div style="display: grid; gap: 8px; margin-top: 8px;">
						\${tools.map(tool => \`
							<div style="padding: 8px; background: var(--vscode-editor-background); border-radius: 4px;">
								<div style="font-size: 12px; font-weight: 600; margin-bottom: 4px;">\${tool.name}</div>
								<div style="font-size: 11px; color: var(--vscode-descriptionForeground);">\${tool.description || 'No description available'}</div>
							</div>
						\`).join('')}
					</div>
				</div>
			\`;
			
			// Update details container height
			updateDetailsHeight(targetServerId);
		}
		
		// Helper function: update details container height
		function updateDetailsHeight(serverId) {
			const serverEl = document.getElementById(serverId);
			if (!serverEl) return;
			
			const detailsDiv = serverEl.querySelector('.mcp-server-details');
			const detailsContent = detailsDiv.querySelector('div');
			if (detailsDiv && detailsContent) {
				// Use setTimeout to ensure DOM is updated
				setTimeout(() => {
					detailsDiv.style.maxHeight = detailsContent.scrollHeight + 'px';
				}, 10);
			}
		}
		
		function addMcpFromTemplate(scope = 'global') {
			// Select corresponding template selector based on scope
			const selectorId = scope === 'workspace' ? 'mcpWorkspaceTemplateSelector' : 'mcpGlobalTemplateSelector';
			const templateSelector = document.getElementById(selectorId);
			if (!templateSelector) return;
			const templateValue = templateSelector.value;
			
			console.log('Template selected:', templateValue);
			
			if (!templateValue) return;
			
			const templates = {
				'sequential-thinking': {
					name: 'sequential-thinking',
					command: 'npx',
					args: ['-y', '@modelcontextprotocol/server-sequential-thinking@latest'],
					env: {}
				},
				'context7': {
					name: 'context7',
					command: 'npx',
					args: ['-y', '@upstash/context7-mcp@latest'],
					env: {}
				},
				'playwright': {
					name: 'playwright',
					command: 'npx',
					args: ['-y', '@executeautomation/playwright-mcp-server'],
					env: {}
				},
				'shadcn': {
					name: 'shadcn',
					command: 'npx',
					args: ['shadcn@latest', 'mcp'],
					env: {}
				},
				// Grok AI assistant - real-time web/X search and brainstorming
				// Key auto-injected at runtime if configured in Settings → AI Assistant → Grok
				'grok-assistant': {
					name: 'grok-assistant',
					command: 'npx',
					args: ['-y', '@lkbaba/grok-mcp@latest'],
					env: {
						'XAI_API_KEY': ''  // Auto-filled from Settings, or paste your key from https://console.x.ai/
					}
				},
				// Gemini AI assistant - provides UI generation, multimodal analysis, etc.
				// Leave env empty: credentials are auto-injected from Settings → AI Assistant → Gemini
				'gemini-assistant': {
					name: 'gemini-assistant',
					command: 'npx',
					args: ['-y', '@lkbaba/mcp-server-gemini@latest'],
					env: {}
				}
				// Codex template removed in v4.1.8: Codex CLI 0.154.0 dropped "codex mcp-server".
				// Claude now calls "codex exec" via Bash instead (see ClaudeProcessService).
			};
			
			const template = templates[templateValue];
			if (template) {
				console.log('Adding MCP server with template:', template, 'scope:', scope);
				addMcpServer(template, scope);
				// Reset selector
				templateSelector.value = '';
				// Trigger settings update after a delay
				setTimeout(() => {
					updateMcpSettingsForScope(scope);
					// Scroll to the new server
					const listId = scope === 'workspace' ? 'mcpWorkspaceServersList' : 'mcpGlobalServersList';
					const serversList = document.getElementById(listId);
					if (serversList && serversList.lastElementChild) {
						serversList.lastElementChild.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
					}
					// Update MCP status to show configured
					updateMcpStatus({ 
						status: 'configured', 
						message: 'Server added. Click "Test Connection" to verify.' 
					});
				}, 100);
			}
		}

		// ==================== Gemini Integration related functions ====================

		/**
		 * Toggle Gemini Integration options show/hide
		 */
		function toggleGeminiOptions() {
			const geminiEnabled = document.getElementById('gemini-enabled').checked;
			document.getElementById('geminiOptions').style.display = geminiEnabled ? 'block' : 'none';

			// Send message to Extension to update enabled status
			vscode.postMessage({
				type: 'updateGeminiIntegration',
				enabled: geminiEnabled
			});

			console.log('[Gemini] Integration status updated:', geminiEnabled);
		}

		/**
		 * Update Gemini API Key
		 */
		function updateGeminiApiKey() {
			const apiKeyInput = document.getElementById('gemini-api-key');
			const apiKey = apiKeyInput.value.trim();

			if (!apiKey) {
				console.log('[Gemini] API Key is empty, not saving');
				return;
			}

			// Basic format validation
			if (!apiKey.startsWith('AIza') || apiKey.length < 35) {
				console.warn('[Gemini] API Key format may be incorrect');
			}

			// Send message to Extension to save API Key
			vscode.postMessage({
				type: 'updateGeminiApiKey',
				apiKey: apiKey
			});

			console.log('[Gemini] API Key sent to Extension for secure storage');
		}

		/**
		 * Initialize Gemini Integration settings
		 * @param {Object} config - Config object from _sendGeminiIntegrationConfig
		 */
		function initGeminiIntegration(config) {
			const checkbox = document.getElementById('gemini-enabled');
			const optionsDiv = document.getElementById('geminiOptions');
			const apiKeyInput = document.getElementById('gemini-api-key');

			if (checkbox && config) {
				checkbox.checked = config.enabled || false;
				optionsDiv.style.display = config.enabled ? 'block' : 'none';

				// If API Key exists, show masked placeholder
				if (config.hasApiKey && apiKeyInput) {
					apiKeyInput.placeholder = config.maskedKey || 'AIza\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022';
				}
			}

			// Update Vertex AI JSON-mode status indicator
			const vertexStatus = document.getElementById('vertex-status');
			const vertexDeleteBtn = document.getElementById('vertex-delete-btn');
			if (vertexStatus) {
				if (config.hasVertexCredentials && config.vertexProject) {
					vertexStatus.textContent = '\u2705 Imported (project: ' + config.vertexProject + ')';
					vertexStatus.style.color = 'var(--vscode-testing-iconPassed)';
					if (vertexDeleteBtn) vertexDeleteBtn.style.display = 'inline-block';
				} else {
					vertexStatus.textContent = '\u2014 Not imported';
					vertexStatus.style.color = 'var(--vscode-descriptionForeground)';
					if (vertexDeleteBtn) vertexDeleteBtn.style.display = 'none';
				}
			}

			// Fill ADC panel's project input
			const adcProjectInput = document.getElementById('gemini-adc-project');
			if (adcProjectInput) adcProjectInput.value = config.vertexProject || '';

			// Derive outer/inner radio from stored authMode
			// Backend authMode is one of: 'api-key' | 'vertex-json' | 'adc'
			const storedMode = config.authMode || 'api-key';
			const outerMode = (storedMode === 'api-key') ? 'api-key' : 'vertex';
			const subMode = (storedMode === 'adc') ? 'adc' : 'vertex-json';

			const outerRadio = document.querySelector('input[name="gemini-auth-mode"][value="' + outerMode + '"]');
			if (outerRadio) outerRadio.checked = true;
			const subRadio = document.querySelector('input[name="gemini-vertex-sub-mode"][value="' + subMode + '"]');
			if (subRadio) subRadio.checked = true;

			// Apply panel visibility without posting back to the extension (init is silent)
			applyGeminiPanelVisibility(outerMode, subMode);

			console.log('[Gemini] Integration initialization complete:', config);
		}

		/**
		 * Apply panel visibility based on outer mode and current sub-mode.
		 * Does not post messages — used for silent init and internal state changes.
		 */
		function applyGeminiPanelVisibility(outerMode, subMode) {
			const apikeyPanel = document.getElementById('gemini-apikey-panel');
			const vertexPanel = document.getElementById('gemini-vertex-panel');
			if (apikeyPanel) apikeyPanel.style.display = (outerMode === 'api-key') ? 'block' : 'none';
			if (vertexPanel) vertexPanel.style.display = (outerMode === 'vertex') ? 'block' : 'none';

			const vertexJsonPanel = document.getElementById('gemini-vertex-json-panel');
			const adcPanel = document.getElementById('gemini-adc-panel');
			if (vertexJsonPanel) vertexJsonPanel.style.display = (subMode === 'vertex-json') ? 'block' : 'none';
			if (adcPanel) adcPanel.style.display = (subMode === 'adc') ? 'block' : 'none';
		}

		/**
		 * Currently selected Vertex sub-mode ('vertex-json' | 'adc').
		 */
		function getCurrentVertexSubMode() {
			const checked = document.querySelector('input[name="gemini-vertex-sub-mode"]:checked');
			return (checked && checked.value === 'adc') ? 'adc' : 'vertex-json';
		}

		/**
		 * Switch outer Gemini auth mode: 'api-key' or 'vertex'.
		 * Persisted backend value is 'api-key' / 'vertex-json' / 'adc'.
		 */
		function switchGeminiAuthMode(outerMode) {
			const subMode = getCurrentVertexSubMode();
			applyGeminiPanelVisibility(outerMode, subMode);
			const backendMode = (outerMode === 'api-key') ? 'api-key' : subMode;
			vscode.postMessage({ type: 'updateGeminiAuthMode', mode: backendMode });
		}

		/**
		 * Switch inner Vertex sub-mode: 'vertex-json' or 'adc'.
		 */
		function switchVertexSubMode(subMode) {
			applyGeminiPanelVisibility('vertex', subMode);
			vscode.postMessage({ type: 'updateGeminiAuthMode', mode: subMode });
		}

		/**
		 * Update Vertex project ID from a specific input element.
		 * @param {string} inputId - ID of the input
		 */
		function updateVertexProjectFromInput(inputId) {
			const el = document.getElementById(inputId);
			if (!el) return;
			const project = el.value.trim();
			vscode.postMessage({ type: 'updateVertexProject', project: project });
		}

		/**
		 * Delete saved Gemini API Key
		 */
		function deleteGeminiApiKey() {
			vscode.postMessage({ type: 'deleteGeminiApiKey' });
			const input = document.getElementById('gemini-api-key');
			if (input) { input.value = ''; input.placeholder = 'AIza...'; }
		}

		/**
		 * Delete saved Vertex AI credentials
		 */
		function deleteVertexCredentials() {
			vscode.postMessage({ type: 'deleteVertexCredentials' });
			const status = document.getElementById('vertex-status');
			const btn = document.getElementById('vertex-delete-btn');
			if (status) { status.textContent = '\u2014 Not imported'; status.style.color = 'var(--vscode-descriptionForeground)'; }
			if (btn) btn.style.display = 'none';
		}

		// ==================== Grok Integration Functions ====================

		/**
		 * Toggle Grok Integration options show/hide
		 */
		function toggleGrokOptions() {
			const checkbox = document.getElementById('grok-enabled');
			const optionsDiv = document.getElementById('grokOptions');
			if (checkbox && optionsDiv) {
				const enabled = checkbox.checked;
				optionsDiv.style.display = enabled ? 'block' : 'none';
				vscode.postMessage({ type: 'updateGrokIntegration', enabled: enabled });
			}
			console.log('[Grok] Integration status updated:', checkbox ? checkbox.checked : false);
		}

		/**
		 * Update Grok API Key
		 */
		function updateGrokApiKey() {
			const input = document.getElementById('grok-api-key');
			if (!input) return;
			const apiKey = input.value.trim();
			if (!apiKey) {
				console.log('[Grok] API Key is empty, not saving');
				return;
			}
			if (!apiKey.startsWith('xai-')) {
				console.warn('[Grok] API key should start with "xai-"');
			}
			vscode.postMessage({ type: 'updateGrokApiKey', apiKey: apiKey });
			console.log('[Grok] API Key sent to Extension for secure storage');
		}

		/**
		 * Initialize Grok Integration settings
		 * @param {Object} config - Config object containing enabled and hasApiKey
		 */
		function initGrokIntegration(config) {
			const checkbox = document.getElementById('grok-enabled');
			const optionsDiv = document.getElementById('grokOptions');
			const apiKeyInput = document.getElementById('grok-api-key');
			if (checkbox) checkbox.checked = config.enabled;
			if (optionsDiv) optionsDiv.style.display = config.enabled ? 'block' : 'none';
			if (apiKeyInput && config.hasApiKey) {
				apiKeyInput.placeholder = config.maskedKey || 'xai-\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022';
			}
			console.log('[Grok] Integration initialization complete:', config);
		}

		// ==================== Codex Integration Functions ====================

		function toggleCodexIntegration() {
			const checkbox = document.getElementById('codex-enabled');
			const optionsDiv = document.getElementById('codexOptions');
			if (!checkbox || !optionsDiv) { return; }
			optionsDiv.style.display = checkbox.checked ? 'block' : 'none';
			vscode.postMessage({ type: 'updateCodexIntegration', enabled: checkbox.checked });
		}

		/**
		 * @param {Object} config - { enabled, cliPath } where cliPath is '' when codex is not on PATH
		 */
		function initCodexIntegration(config) {
			const checkbox = document.getElementById('codex-enabled');
			const optionsDiv = document.getElementById('codexOptions');
			const status = document.getElementById('codex-status');
			if (checkbox) { checkbox.checked = !!config.enabled; }
			if (optionsDiv) { optionsDiv.style.display = config.enabled ? 'block' : 'none'; }
			if (status) {
				// textContent: the path comes from the file system
				if (config.cliPath) {
					status.textContent = '✅ Codex CLI found: ' + config.cliPath;
					status.style.color = 'var(--vscode-descriptionForeground)';
				} else {
					status.textContent = '⚠️ Codex CLI not found. Install it with "npm i -g @openai/codex", run "codex login", then reopen this panel.';
					status.style.color = 'var(--vscode-errorForeground)';
				}
			}
		}

		/**
		 * Delete saved Grok API Key
		 */
		function deleteGrokApiKey() {
			vscode.postMessage({ type: 'deleteGrokApiKey' });
			const input = document.getElementById('grok-api-key');
			if (input) { input.value = ''; input.placeholder = 'xai-...'; }
		}

		/**
		 * Import Vertex AI credentials via file picker
		 */
		function importVertexCredentials() {
			vscode.postMessage({ type: 'importVertexCredentials' });
		}

		// ==================== API Configuration related functions ====================

		function toggleApiOptions() {
			const useCustomAPI = document.getElementById('api-useCustomAPI').checked;
			document.getElementById('apiOptions').style.display = useCustomAPI ? 'block' : 'none';
			updateSettings();
		}

		// Build a masked preview of an API key.
		// Length >= 12: first 7 + '***' + last 4 (e.g. sk-ant-***-abcd).
		// Length < 12: only '***' to avoid exposing a short key entirely.
		function maskApiKey(key) {
			if (!key) return '';
			if (key.length < 12) return '***';
			return key.slice(0, 7) + '***' + key.slice(-4);
		}

		// Refresh the masked preview element from the current input value.
		// Uses textContent (never innerHTML) to prevent XSS.
		function updateApiKeyPreview() {
			const input = document.getElementById('api-key');
			const preview = document.getElementById('api-key-preview');
			if (!input || !preview) return;
			preview.textContent = maskApiKey(input.value);
		}

		// Toggle the API key input between masked (password) and plaintext (text).
		// Temporary view state only — nothing is persisted.
		function toggleApiKeyVisibility() {
			const input = document.getElementById('api-key');
			const toggle = document.getElementById('api-key-toggle');
			if (!input) return;
			if (input.type === 'password') {
				input.type = 'text';
				if (toggle) toggle.textContent = '🙈';
			} else {
				input.type = 'password';
				if (toggle) toggle.textContent = '👁';
			}
		}

		// Explicitly clear the stored API key (does NOT rely on empty-value-deletes).
		// Clears the input, resets the preview, and asks the backend to delete
		// the key from SecretStorage.
		function clearApiKey() {
			const input = document.getElementById('api-key');
			if (input) input.value = '';
			updateApiKeyPreview();
			vscode.postMessage({ type: 'clearApiKey' });
		}

		function updateSettings() {
			console.log('updateSettings called');
			// Note: thinking intensity is now handled separately in the thinking intensity modal
			
			// Handle MCP settings
			const mcpEnabledCheckbox = document.getElementById('mcp-enabled');
			console.log('MCP checkbox element:', mcpEnabledCheckbox);
			
			if (mcpEnabledCheckbox) {
				const mcpEnabled = mcpEnabledCheckbox.checked;
				console.log('MCP enabled state:', mcpEnabled);
				
				// Update MCP options visibility
				const mcpOptions = document.getElementById('mcpOptions');
				console.log('MCP options element:', mcpOptions);
				
				if (mcpOptions) {
					mcpOptions.style.display = mcpEnabled ? 'block' : 'none';
					console.log('MCP options display set to:', mcpOptions.style.display);
				}
			}

			// NOTE: MCP server list is intentionally NOT collected here.
			// MCP servers are scope-isolated and only flow through path A
			// (updateMcpSettingsForScope -> 'updateMcpServers' message ->
			// _updateMcpServersForScope). Collecting them here via a flat,
			// scope-less querySelectorAll caused global MCP config to be
			// overwritten into the workspace layer. See updatePRDv2 F3.

			// Collect API configuration
			const useCustomAPI = document.getElementById('api-useCustomAPI').checked;
			const apiKey = document.getElementById('api-key').value;
			const apiBaseUrl = document.getElementById('api-baseUrl').value;
			const apiCliCommand = document.getElementById('api-cliCommand').value || 'claude';  // Collect CLI command name config

			// Send settings to VS Code immediately
			console.log('Updating API settings:', { useCustomAPI, hasKey: !!apiKey, baseUrl: apiBaseUrl, cliCommand: apiCliCommand });

			// Only send MCP settings since WSL elements don't exist in the UI
			if (mcpEnabledCheckbox) {
				vscode.postMessage({
					type: 'updateSettings',
					settings: {
						'mcp.enabled': mcpEnabledCheckbox.checked,
						'api.useCustomAPI': useCustomAPI,
						'api.key': apiKey,
						'api.baseUrl': apiBaseUrl,
						'api.cliCommand': apiCliCommand  // Send CLI command name config
					}
				});
			}
		}


		// Close settings modal when clicking outside
		document.getElementById('settingsModal').addEventListener('click', (e) => {
			if (e.target === document.getElementById('settingsModal')) {
				hideSettingsModal();
			}
		});

		// Close thinking intensity modal when clicking outside
		document.getElementById('thinkingIntensityModal').addEventListener('click', (e) => {
			if (e.target === document.getElementById('thinkingIntensityModal')) {
				hideThinkingIntensityModal();
			}
		});

		// Close language modal when clicking outside
		document.getElementById('languageModal').addEventListener('click', (e) => {
			if (e.target === document.getElementById('languageModal')) {
				hideLanguageModal();
			}
		});

		// Close slash commands modal when clicking outside
		document.getElementById('slashCommandsModal').addEventListener('click', (e) => {
			if (e.target === document.getElementById('slashCommandsModal')) {
				hideSlashCommandsModal();
			}
		});

		// Expose functions to global scope for HTML onclick handlers
		window.updateSettings = updateSettings;
		window.addMcpServer = addMcpServer;
		window.testMcpConnection = testMcpConnection;
		window.addMcpFromTemplate = addMcpFromTemplate;
		window.showCustomCommandsModal = showCustomCommandsModal;
		window.hideCustomCommandsModal = hideCustomCommandsModal;
		window.saveCustomCommand = saveCustomCommand;
		window.clearCommandForm = clearCommandForm;
		window.editCustomCommand = editCustomCommand;
		window.deleteCustomCommand = deleteCustomCommand;
		window.executeCustomCommand = executeCustomCommand;
		window.executeSlashCommand = executeSlashCommand;

		// Verify custom command functions are properly mounted
		console.log('[UI Init] Custom command function mount status:');
		console.log('  - editCustomCommand:', typeof window.editCustomCommand);
		console.log('  - deleteCustomCommand:', typeof window.deleteCustomCommand);
		console.log('  - executeCustomCommand:', typeof window.executeCustomCommand);
		window.hideModelModal = hideModelModal;
		window.hideSettingsModal = hideSettingsModal;
		window.hideSlashCommandsModal = hideSlashCommandsModal;
		window.hideThinkingIntensityModal = hideThinkingIntensityModal;
		window.hideLanguageModal = hideLanguageModal;
		window.showLanguageModal = showLanguageModal;
		window.selectLanguage = selectLanguage;
		window.hideToolsModal = hideToolsModal;
		window.newSession = newSession;
		window.compactConversation = compactConversation;
		window.selectImage = selectImage;
		window.selectModel = selectModel;
		window.sendMessage = sendMessage;
		window.setThinkingIntensityValue = setThinkingIntensityValue;
		window.showFilePicker = showFilePicker;
		window.showModelSelector = showModelSelector;
		window.showToolsModal = showToolsModal;
		window.showPluginsModal = showPluginsModal;
		window.stopRequest = stopRequest;
		window.switchStatsTab = switchStatsTab;
		window.toggleSettings = toggleSettings;
		window.toggleStats = toggleStats;
		window.toggleConversationHistory = toggleConversationHistory;
		window.toggleApiOptions = toggleApiOptions;
		window.clearApiKey = clearApiKey;
		window.toggleApiKeyVisibility = toggleApiKeyVisibility;
		window.updateApiKeyPreview = updateApiKeyPreview;
		// Gemini Integration function mounting
		window.toggleGeminiOptions = toggleGeminiOptions;
		window.updateGeminiApiKey = updateGeminiApiKey;
		window.initGeminiIntegration = initGeminiIntegration;
		// Grok Integration function mounting
		window.toggleGrokOptions = toggleGrokOptions;
		window.updateGrokApiKey = updateGrokApiKey;
		window.initGrokIntegration = initGrokIntegration;
		// Codex Integration function mounting
		window.toggleCodexIntegration = toggleCodexIntegration;
		window.initCodexIntegration = initCodexIntegration;
		window.importVertexCredentials = importVertexCredentials;
		// Delete / mode-switch functions
		window.switchGeminiAuthMode = switchGeminiAuthMode;
		window.switchVertexSubMode = switchVertexSubMode;
		window.deleteGeminiApiKey = deleteGeminiApiKey;
		window.deleteVertexCredentials = deleteVertexCredentials;
		window.deleteGrokApiKey = deleteGrokApiKey;
		// ADC mode helpers
		window.updateVertexProjectFromInput = updateVertexProjectFromInput;
		// Operation History Functions
		let currentOperations = [];

		function toggleOperationHistory() {
			const historyPanel = document.getElementById('operationHistoryPanel');
			const chatContainer = document.getElementById('chatContainer');
			
			if (historyPanel.style.display === 'none') {
				// Show operation history panel
				historyPanel.style.display = 'block';
				chatContainer.style.display = 'none';
				
				// Request operation history from extension
				vscode.postMessage({
					type: 'getOperationHistory'
				});
			} else {
				// Hide operation history panel
				historyPanel.style.display = 'none';
				chatContainer.style.display = 'flex';
			}
		}

		function updateOperationHistoryDisplay() {
			// Convert currentOperations to the format expected by renderOperationHistory
			const activeOps = currentOperations.filter(op => !op.undone);
			const undoneOps = currentOperations.filter(op => op.undone);
			
			renderOperationHistory({
				active: activeOps,
				undone: undoneOps
			});
		}

		function renderOperationHistory(data) {
			const historyContent = document.getElementById('operationHistoryContent');
			const activeCountEl = document.getElementById('activeOperationsCount');
			const undoneCountEl = document.getElementById('undoneOperationsCount');
			
			// Sort operations by timestamp (newest first)
			const sortByTimestamp = (a, b) => {
				const timeA = new Date(a.timestamp).getTime();
				const timeB = new Date(b.timestamp).getTime();
				return timeB - timeA; // Descending order (newest first)
			};
			
			const activeOps = (data.active || []).sort(sortByTimestamp);
			const undoneOps = (data.undone || []).sort(sortByTimestamp);
			const allOps = [...activeOps, ...undoneOps];
			
			// Update stats
			if (activeCountEl) activeCountEl.textContent = activeOps.length;
			if (undoneCountEl) undoneCountEl.textContent = undoneOps.length;
			
			if (!historyContent) return;
			
			if (allOps.length === 0) {
				historyContent.innerHTML = \`
					<div class="operation-empty-state" style="text-align: center; padding: 40px 20px;">
						<svg width="48" height="48" viewBox="0 0 24 24" fill="currentColor" opacity="0.3">
							<path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-1 17.93c-3.94-.49-7-3.85-7-7.93 0-.62.08-1.21.21-1.79L9 15v1c0 1.1.9 2 2 2v1.93zm6.9-2.54c-.26-.81-1-1.39-1.9-1.39h-1v-3c0-.55-.45-1-1-1H8v-2h2c.55 0 1-.45 1-1V7h2c1.1 0 2-.9 2-2v-.41c2.93 1.19 5 4.06 5 7.41 0 2.08-.8 3.97-2.1 5.39z"/>
						</svg>
						<p style="font-size: 14px; margin: 12px 0 4px 0; color: var(--vscode-foreground);">No Operation History</p>
						<span style="font-size: 12px; color: var(--vscode-descriptionForeground);">Operations will appear here when you perform file actions</span>
					</div>
				\`;
				return;
			}
			
			// Use two-column layout
			let html = '<div class="operation-history-list" style="display: flex; gap: 16px; height: 100%;">';
			
			// Left column - Active operations
			html += '<div class="operation-column" style="flex: 1; overflow-y: auto; max-height: 100%;">';
			html += '<h4 style="font-size: 13px; margin: 0 0 12px 0; color: var(--vscode-foreground); position: sticky; top: 0; background: var(--vscode-editor-background); padding: 8px 0; z-index: 10;">Active Operations (' + activeOps.length + ')</h4>';
			html += '<div class="operation-cards">';
			
			if (activeOps.length > 0) {
				activeOps.forEach((op, index) => {
					html += renderOperationCard(op, index, false);
				});
			} else {
				html += '<div style="text-align: center; padding: 20px; color: var(--vscode-descriptionForeground); font-size: 12px;">No active operations</div>';
			}
			
			html += '</div></div>';
			
			// Right column - Undone operations
			html += '<div class="operation-column" style="flex: 1; overflow-y: auto; max-height: 100%; border-left: 1px solid var(--vscode-panel-border); padding-left: 16px;">';
			html += '<h4 style="font-size: 13px; margin: 0 0 12px 0; color: var(--vscode-foreground); position: sticky; top: 0; background: var(--vscode-editor-background); padding: 8px 0; z-index: 10;">Undone Operations (' + undoneOps.length + ')</h4>';
			html += '<div class="operation-cards">';
			
			if (undoneOps.length > 0) {
				undoneOps.forEach((op, index) => {
					html += renderOperationCard(op, index, true);
				});
			} else {
				html += '<div style="text-align: center; padding: 20px; color: var(--vscode-descriptionForeground); font-size: 12px;">No undone operations</div>';
			}
			
			html += '</div></div>';
			
			html += '</div>';
			historyContent.innerHTML = html;
		}

		function renderOperationCard(op, index, isUndone) {
			// Format timestamp with date and time
			const date = new Date(op.timestamp);
			const dateStr = date.toLocaleDateString();
			const timeStr = date.toLocaleTimeString();
			const timestamp = dateStr + ' ' + timeStr;
			
			// Get operation status
			const status = op.status || (isUndone ? 'undone' : 'active');
			const statusIcon = getStatusIcon(status);
			const statusColor = getStatusColor(status);
			const statusLabel = getStatusLabel(status);
			
			return \`
				<div class="operation-card \${isUndone ? 'undone' : ''}" style="background: var(--vscode-editor-background); border: 1px solid var(--vscode-panel-border); border-left: 3px solid \${statusColor}; border-radius: 4px; padding: 12px; margin-bottom: 8px;">
					<div class="operation-card-header" style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
						<div class="operation-info" style="display: flex; align-items: center; gap: 8px;">
							<span class="operation-status-icon" title="\${statusLabel}" style="font-size: 14px;">\${statusIcon}</span>
							<span class="operation-icon">\${getOperationIcon(op.type || op.toolName)}</span>
							<span class="operation-name" style="font-weight: 500;">\${getOperationLabel(op.type || op.toolName)}</span>
							<span class="operation-id" style="color: var(--vscode-descriptionForeground); font-size: 11px;">#\${op.id}</span>
							\${status === 'failed' && op.error ? \`<span class="error-indicator" title="\${op.error}" style="color: #F44336; font-size: 12px;">⚠️</span>\` : ''}
						</div>
						<div class="operation-timestamp" style="font-size: 11px; color: var(--vscode-descriptionForeground);">\${timestamp}</div>
					</div>
					<div class="operation-card-body" style="margin-bottom: 8px;">
						\${renderOperationDetails(op)}
					</div>
					<div class="operation-card-footer" style="display: flex; gap: 8px;">
						<button class="operation-action-btn" onclick="previewOperation('\${op.id}', '\${isUndone ? 'redo' : 'undo'}')" style="padding: 4px 12px; background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); border: none; border-radius: 2px; cursor: pointer; font-size: 12px; display: flex; align-items: center; gap: 4px;">
							<svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor">
								<path d="M8 3C4.5 3 1.5 5.5 0 8c1.5 2.5 4.5 5 8 5s6.5-2.5 8-5c-1.5-2.5-4.5-5-8-5zm0 8c-1.65 0-3-1.35-3-3s1.35-3 3-3 3 1.35 3 3-1.35 3-3 3zm0-5c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z"/>
							</svg>
							Preview
						</button>
						\${isUndone ? 
							\`<button class="operation-action-btn redo" onclick="redoOperation('\${op.id}')" style="padding: 4px 12px; background: var(--vscode-button-background); color: var(--vscode-button-foreground); border: none; border-radius: 2px; cursor: pointer; font-size: 12px; display: flex; align-items: center; gap: 4px;">
								<svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor">
									<path d="M12.5 8c0 2.5-2 4.5-4.5 4.5S3.5 10.5 3.5 8 5.5 3.5 8 3.5c1.3 0 2.5.6 3.3 1.5L9 7h4V3l-1.4 1.4C10.5 3 9.3 2.2 8 2.2c-3.3 0-6 2.7-6 6s2.7 6 6 6 6-2.7 6-6h-1.5z"/>
								</svg>
								Redo
							</button>\` : 
							\`<button class="operation-action-btn undo" onclick="undoOperation('\${op.id}')" style="padding: 4px 12px; background: var(--vscode-button-background); color: var(--vscode-button-foreground); border: none; border-radius: 2px; cursor: pointer; font-size: 12px; display: flex; align-items: center; gap: 4px;">
								<svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor">
									<path d="M3.5 8c0-2.5 2-4.5 4.5-4.5s4.5 2 4.5 4.5-2 4.5-4.5 4.5c-1.3 0-2.5-.6-3.3-1.5L7 9H3v4l1.4-1.4c1.1 1.4 2.8 2.2 4.6 2.2 3.3 0 6-2.7 6-6s-2.7-6-6-6-6 2.7-6 6h1.5z"/>
								</svg>
								Undo
							</button>\`
						}
					</div>
				</div>
			\`;
		}

		// Status icon and color functions
		function getStatusIcon(status) {
			const iconMap = {
				'active': '✅',
				'undone': '↩️',
				'failed': '❌',
				'partial': '⚠️',
				'pending': '⏳'
			};
			return iconMap[status] || '❓';
		}
		
		function getStatusColor(status) {
			const colorMap = {
				'active': '#4CAF50',
				'undone': '#9E9E9E',
				'failed': '#F44336',
				'partial': '#FF9800',
				'pending': '#2196F3'
			};
			return colorMap[status] || '#757575';
		}
		
		function getStatusLabel(status) {
			const labelMap = {
				'active': 'Active',
				'undone': 'Undone',
				'failed': 'Failed',
				'partial': 'Partial',
				'pending': 'Pending'
			};
			return labelMap[status] || 'Unknown';
		}

		function getOperationIcon(type) {
			// Handle both old type format and new toolName format
			const iconMap = {
				'file_create': '📄',
				'file_edit': '✏️',
				'file_delete': '🗑️',
				'file_rename': '📝',
				'directory_create': '📁',
				'directory_delete': '📁',
				'bash_command': '⚡',
				'multi_edit': '📝',
				// New toolName format
				'Write': '📄',
				'Edit': '✏️',
				'MultiEdit': '📝',
				'Read': '👀',
				'Bash': '⚡'
			};
			return iconMap[type] || '📄';
		}

		function getOperationLabel(type) {
			// Handle both old type format and new toolName format
			const labelMap = {
				'file_create': 'Create File',
				'file_edit': 'Edit File',
				'file_delete': 'Delete File',
				'file_rename': 'Rename File',
				'directory_create': 'Create Directory',
				'directory_delete': 'Delete Directory',
				'bash_command': 'Bash Command',
				'multi_edit': 'Multi Edit',
				// New toolName format
				'Write': 'Write File',
				'Edit': 'Edit File',
				'MultiEdit': 'Multi Edit',
				'Read': 'Read File',
				'Bash': 'Bash Command'
			};
			return labelMap[type] || type;
		}

		function renderOperationDetails(operation) {
			// Handle both old format (data) and new format (params)
			const data = operation.data || operation.params || {};
			const type = operation.type || operation.toolName;
			
			switch (type) {
				// Old format
				case 'file_create':
				case 'file_edit':
				case 'file_delete':
				case 'multi_edit':
					return data.filePath ? \`<div style="font-size: 12px; color: var(--vscode-descriptionForeground);"><strong>File:</strong> \${escapeHtml(getFileName(data.filePath))}</div>\` : '';
					
				case 'file_rename':
					return data.oldPath && data.newPath 
						? \`<div style="font-size: 12px; color: var(--vscode-descriptionForeground);"><strong>Rename:</strong> \${escapeHtml(getFileName(data.oldPath))} → \${escapeHtml(getFileName(data.newPath))}</div>\`
						: '';
						
				case 'directory_create':
				case 'directory_delete':
					return data.dirPath ? \`<div style="font-size: 12px; color: var(--vscode-descriptionForeground);"><strong>Directory:</strong> \${escapeHtml(getFileName(data.dirPath))}</div>\` : '';
					
				case 'bash_command':
					return data.command ? \`<div style="font-size: 12px; color: var(--vscode-descriptionForeground);"><strong>Command:</strong> <code>\${escapeHtml(truncateCommand(data.command))}</code></div>\` : '';
					
				// New format
				case 'Write':
					return data.file_path ? \`<div style="font-size: 12px; color: var(--vscode-descriptionForeground);"><strong>File:</strong> \${escapeHtml(data.file_path)}</div>\` : '';
					
				case 'Edit':
				case 'MultiEdit':
					let details = '';
					if (data.file_path) {
						details += \`<div style="font-size: 12px; color: var(--vscode-descriptionForeground);"><strong>File:</strong> \${escapeHtml(data.file_path)}</div>\`;
					}
					if (data.replace_all !== undefined) {
						details += \`<div style="font-size: 12px; color: var(--vscode-descriptionForeground);"><strong>Mode:</strong> \${data.replace_all ? 'Replace All' : 'Single Replace'}</div>\`;
					}
					return details;
					
				case 'Read':
					return data.file_path ? \`<div style="font-size: 12px; color: var(--vscode-descriptionForeground);"><strong>File:</strong> \${escapeHtml(data.file_path)}</div>\` : '';
					
				case 'Bash':
					return data.command ? \`<div style="font-size: 12px; color: var(--vscode-descriptionForeground);"><strong>Command:</strong> <code>\${escapeHtml(data.command)}</code></div>\` : '';
					
				default:
					return \`<div style="font-size: 12px; color: var(--vscode-descriptionForeground);"><strong>Operation:</strong> \${escapeHtml(type)}</div>\`;
			}
		}

		function getFileName(path) {
			const parts = path.split(/[\\/]/);
			return parts[parts.length - 1] || path;
		}

		function truncateCommand(command, maxLength = 50) {
			return command.length > maxLength 
				? command.substring(0, maxLength) + '...'
				: command;
		}

		function formatOperationTime(timestamp) {
			const date = new Date(timestamp);
			const now = new Date();
			const diff = now.getTime() - date.getTime();
			
			if (diff < 60000) return 'Just now';
			if (diff < 3600000) return \`\${Math.floor(diff / 60000)} minutes ago\`;
			if (diff < 86400000) return \`\${Math.floor(diff / 3600000)} hours ago\`;
			
			return date.toLocaleDateString();
		}

		function undoOperation(operationId) {
			vscode.postMessage({
				type: 'undoOperation',
				operationId: operationId
			});
		}

		function redoOperation(operationId) {
			vscode.postMessage({
				type: 'redoOperation',
				operationId: operationId
			});
		}

		function previewOperation(operationId, action) {
			vscode.postMessage({
				type: 'previewOperation',
				operationId: operationId,
				action: action
			});
		}

		function displayOperationPreview(preview) {
			// Create modal for preview
			const modal = document.createElement('div');
			modal.className = 'preview-modal';
			modal.style.cssText = 'position: fixed; top: 0; left: 0; right: 0; bottom: 0; background: rgba(0, 0, 0, 0.8); display: flex; align-items: center; justify-content: center; z-index: 10000;';
			
			const content = document.createElement('div');
			content.className = 'preview-content';
			content.style.cssText = 'background: var(--vscode-editor-background); color: var(--vscode-editor-foreground); border: 1px solid var(--vscode-panel-border); border-radius: 8px; max-width: 80%; max-height: 80%; overflow: auto; padding: 20px; position: relative;';
			
			// Add preview content
			let html = '<h3 style="margin-top: 0;">🔍 Operation Preview: ' + (preview.action === 'undo' ? 'Undo' : 'Redo') + '</h3>';
			html += '<div style="margin-bottom: 20px;">';
			html += '<strong>Operation Type:</strong> ' + getOperationLabel(preview.operation.type || preview.operation.toolName) + '<br>';
			html += '<strong>Operation ID:</strong> toolu_' + preview.operation.id + '<br>';
			html += '<strong>Time:</strong> ' + new Date(preview.operation.timestamp).toLocaleString();
			html += '</div>';
			
			// Add statistics if available
			if (preview.statistics) {
				html += '<div style="background: var(--vscode-editorWidget-background); padding: 12px; border-radius: 6px; margin-bottom: 20px;">';
				html += '<h4 style="margin: 0 0 8px 0; font-size: 13px;">📊 Statistics:</h4>';
				if (preview.statistics.additions !== undefined && preview.statistics.deletions !== undefined) {
					const totalChanges = preview.statistics.additions + preview.statistics.deletions;
					const addPercent = totalChanges > 0 ? (preview.statistics.additions / totalChanges) * 100 : 0;
					const delPercent = totalChanges > 0 ? (preview.statistics.deletions / totalChanges) * 100 : 0;
					
					html += '<div style="display: flex; align-items: center; gap: 12px; margin-bottom: 8px;">';
					html += '<span style="color: #4CAF50; font-weight: 500;">+' + preview.statistics.additions + '</span>';
					html += '<span style="color: #F44336; font-weight: 500;">-' + preview.statistics.deletions + '</span>';
					// Add statistics bar
					html += '<div style="flex: 1; height: 8px; background: #2d2d2d; border-radius: 4px; overflow: hidden; max-width: 200px;">';
					html += '<div style="display: flex; height: 100%;">';
					html += '<div style="width: ' + addPercent + '%; background: #4CAF50;"></div>';
					html += '<div style="width: ' + delPercent + '%; background: #F44336;"></div>';
					html += '</div></div></div>';
				}
				if (preview.statistics.totalLines !== undefined) {
					html += '<div style="font-size: 12px; color: var(--vscode-descriptionForeground);">';
					html += '📄 ' + preview.statistics.totalLines + ' lines';
					if (preview.statistics.fileSize) {
						html += ', ' + preview.statistics.fileSize;
					}
					if (preview.statistics.affectedLines !== undefined) {
						html += ' | 🗒 ' + preview.statistics.affectedLines + ' lines changed';
					}
					html += '</div>';
				}
				html += '</div>';
			}
			
			// Add changes section
			if (preview.changes && preview.changes.length > 0) {
				html += '<h4>Changes to be Applied:</h4>';
				html += '<div style="font-family: monospace; font-size: 12px;">';
				preview.changes.forEach(change => {
					html += '<div style="margin-bottom: 10px; padding: 10px; background: var(--vscode-editor-inactiveSelectionBackground); border-radius: 4px;">';
					html += '<strong>' + change.type + ':</strong> ' + change.path;
					if (change.diff) {
						html += '<pre style="margin-top: 10px; overflow-x: auto;">' + escapeHtml(change.diff) + '</pre>';
					}
					html += '</div>';
				});
				html += '</div>';
			}
			
			// Add diff preview if available
			if (preview.diff) {
				html += '<h4>Diff Preview:</h4>';
				html += '<div style="background: var(--vscode-editor-background); border: 1px solid var(--vscode-editorWidget-border); border-radius: 4px; padding: 12px; margin-bottom: 20px; font-family: monospace; font-size: 12px;">';
				
				// Diff statistics
				if (preview.diff.additions !== undefined && preview.diff.deletions !== undefined) {
					html += '<div style="display: flex; align-items: center; gap: 12px; margin-bottom: 12px; padding-bottom: 12px; border-bottom: 1px solid var(--vscode-editorWidget-border);">';
					html += '<span style="color: #4CAF50; font-weight: 500;">+' + preview.diff.additions + ' additions</span>';
					html += '<span style="color: #F44336; font-weight: 500;">-' + preview.diff.deletions + ' deletions</span>';
					html += '</div>';
				}
				
				// Diff hunks
				if (preview.diff.hunks) {
					preview.diff.hunks.forEach(hunk => {
						html += '<div style="margin-bottom: 16px;">';
						html += '<div style="color: #00ACC1; background: rgba(0, 172, 193, 0.1); padding: 4px 8px; margin-bottom: 4px;">@@ -' + hunk.oldStart + ',' + hunk.oldLines + ' +' + hunk.newStart + ',' + hunk.newLines + ' @@</div>';
						
						hunk.lines.forEach(line => {
							const bgColor = line.type === 'add' ? 'rgba(76, 175, 80, 0.1)' : line.type === 'delete' ? 'rgba(244, 67, 54, 0.1)' : 'transparent';
							const textColor = line.type === 'add' ? '#4CAF50' : line.type === 'delete' ? '#F44336' : 'inherit';
							const prefix = line.type === 'add' ? '+' : line.type === 'delete' ? '-' : ' ';
							
							html += '<div style="background: ' + bgColor + '; color: ' + textColor + '; padding: 2px 8px;">';
							if (line.oldLineNo || line.newLineNo) {
								html += '<span style="display: inline-block; width: 40px; text-align: right; color: var(--vscode-descriptionForeground); margin-right: 8px;">' + (line.oldLineNo || '') + '</span>';
							}
							html += '<span style="margin-right: 8px;">' + prefix + '</span>';
							html += '<span>' + escapeHtml(line.content) + '</span>';
							html += '</div>';
						});
						
						html += '</div>';
					});
				}
				
				html += '</div>';
			}
			
			// Add cascading operations
			if (preview.cascadingOps && preview.cascadingOps.length > 0) {
				html += '<h4>Cascading Operations (' + preview.cascadingOps.length + '):</h4>';
				html += '<ul>';
				preview.cascadingOps.forEach(op => {
					html += '<li>' + getOperationLabel(op.type || op.toolName) + ': ' + renderOperationDetails(op).replace(/<[^>]*>/g, '') + '</li>';
				});
				html += '</ul>';
			}
			
			// Add warnings
			if (preview.warnings && preview.warnings.length > 0) {
				html += '<h4 style="color: var(--vscode-editorWarning-foreground);">Warnings:</h4>';
				html += '<ul style="color: var(--vscode-editorWarning-foreground);">';
				preview.warnings.forEach(warning => {
					html += '<li>' + warning + '</li>';
				});
				html += '</ul>';
			}
			
			// Add action buttons
			html += '<div style="margin-top: 20px; text-align: right;">';
			html += '<button onclick="document.body.removeChild(document.querySelector(\\\'.preview-modal\\\'))" style="margin-right: 10px; padding: 6px 12px; background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); border: none; border-radius: 4px; cursor: pointer;">Cancel</button>';
			html += '<button onclick="executePreviewAction(\\\'' + preview.operation.id + '\\\', \\\'' + preview.action + '\\\'); document.body.removeChild(document.querySelector(\\\'.preview-modal\\\'))" style="padding: 6px 12px; background: var(--vscode-button-background); color: var(--vscode-button-foreground); border: none; border-radius: 4px; cursor: pointer;">Confirm ' + (preview.action === 'undo' ? 'Undo' : 'Redo') + '</button>';
			html += '</div>';
			
			content.innerHTML += html;
			modal.appendChild(content);
			document.body.appendChild(modal);
			
			// Click outside to close
			modal.onclick = (e) => {
				if (e.target === modal) {
					document.body.removeChild(modal);
				}
			};
		}
		
		function executePreviewAction(operationId, action) {
			if (action === 'undo') {
				undoOperation(operationId);
			} else {
				redoOperation(operationId);
			}
		}
		
		window.togglePlanMode = togglePlanMode;
		window.toggleThinkingMode = toggleThinkingMode;
		window.toggleLanguageMode = toggleLanguageMode;
		window.handleLanguageLabelClick = handleLanguageLabelClick;
		window.confirmThinkingIntensity = confirmThinkingIntensity;
		// Operation history feature removed (v3.0.1)
		// window.toggleOperationHistory = toggleOperationHistory;
		// window.undoOperation = undoOperation;
		// window.redoOperation = redoOperation;
		// window.previewOperation = previewOperation;
		// window.executePreviewAction = executePreviewAction;
		window.updateThinkingIntensityDisplay = updateThinkingIntensityDisplay;
		window.openModelTerminal = openModelTerminal;
		window.handleCustomCommandKeydown = handleCustomCommandKeydown;
		window.openFileInEditor = openFileInEditor;
		window.toggleDiffExpansion = toggleDiffExpansion;
		window.toggleResultExpansion = toggleResultExpansion;

		// File link click event handler
		document.addEventListener('click', function(e) {
			// Check if clicked element is a file link
			const target = e.target;
			if (target && target.classList && target.classList.contains('file-link')) {
				e.preventDefault();

				// Extract file information
				const filePath = target.dataset.file;
				const line = parseInt(target.dataset.line) || 1;
				const endLine = parseInt(target.dataset.endLine) || line;

				// Add click feedback effect
				target.classList.add('clicked');
				setTimeout(() => {
					target.classList.remove('clicked');
				}, 300);

				// Show loading indicator
				const originalTitle = target.title;
				target.title = 'Opening file...';

				// Send message to VS Code
				vscode.postMessage({
					type: 'openFile',
					file: filePath,
					line: line,
					endLine: endLine
				});

				// Restore original tooltip
				setTimeout(() => {
					target.title = originalTitle;
				}, 1000);

				console.log('Opening file:', filePath, 'line:', line);
			}
		});

		// Close modal when clicking outside
		document.getElementById('modeModal').addEventListener('click', (e) => {
			if (e.target === document.getElementById('modeModal')) {
				hideModeModal();
			}
		});

		// Restore saved compute mode
		const savedMode = localStorage.getItem('selectedMode') || 'auto';
		currentMode = savedMode;
		const modeDisplayNames = {
			'auto': 'Auto',
			'max': 'Max'
		};
		document.getElementById('selectedMode').textContent = modeDisplayNames[savedMode];

		// Restore Enhance Subagents setting (independent of mode)
		const enhanceSubagents = localStorage.getItem('enhanceSubagents') === 'true';
		const enhanceCheckbox = document.getElementById('enhance-subagents');
		if (enhanceCheckbox) {
			enhanceCheckbox.checked = enhanceSubagents;
		}

		// Restore subagent model selection. Since v4.2.0 the options are Opus 5.5 / Sonnet 5.5 / Sonnet 5;
		// any other saved value (e.g. the removed Sonnet 4.6) migrates to Sonnet 5.5.
		const subagentRadioIds = {
			'claude-opus-5-5': 'subagent-model-opus55',
			'claude-sonnet-5-5': 'subagent-model-55',
			'claude-sonnet-5': 'subagent-model-5'
		};
		const storedSubagentModel = localStorage.getItem('subagentModel');
		const savedSubagentModel = subagentRadioIds.hasOwnProperty(storedSubagentModel)
			? storedSubagentModel
			: 'claude-sonnet-5-5';
		localStorage.setItem('subagentModel', savedSubagentModel);
		const savedSubagentRadio = document.getElementById(subagentRadioIds[savedSubagentModel]);
		if (savedSubagentRadio) {
			savedSubagentRadio.checked = true;
		}
		// Reflect checkbox state on the model picker visibility
		updateSubagentModelOptionsVisibility(enhanceSubagents);

		// If Max mode, notify backend to restore environment variable settings (uses Sonnet 5.5)
		if (savedMode === 'max') {
			vscode.postMessage({
				type: 'selectMode',
				mode: 'max'
			});
		}

		// If subagent enhancement is enabled, notify backend to restore (independent setting)
		if (enhanceSubagents) {
			vscode.postMessage({
				type: 'updateSubagentMode',
				enabled: true,
				model: savedSubagentModel
			});
		}

	`;