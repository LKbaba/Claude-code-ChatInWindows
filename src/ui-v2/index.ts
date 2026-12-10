/**
 * UI Version 2 - Main Entry Point
 * Modular UI system with extracted services
 */

import { getBodyContent } from './getBodyContent';
import { uiScript } from './ui-script';

// Generate the main UI HTML
export function generateUIHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src 'none';">
    <title>Claude Code Chat</title>
    ${getStyles()}
</head>
<body>
    ${getBodyContent()}
    <script>${getScript()}</script>
</body>
</html>`;
}

function getStyles(): string {
  // Progressive enhancement: maintain layout stability, gradually introduce visual enhancements
  return `<style>${getStylesWithEnhancements()}</style>`;
}

// Progressive style improvements - gradually add enhancements on top of original styles
function getStylesWithEnhancements(): string {
  // Step 1: Define harmonious dark theme gradient color system
  const colorVariables = `
    :root {
      /* Primary gradient - deep indigo to deep purple (softer) */
      --grad-primary: linear-gradient(90deg, #3730a3 0%, #4c1d95 100%);
      --grad-primary-start: #3730a3;
      --grad-primary-end: #4c1d95;
      --grad-primary-mid: #4338ca;

      /* Semantic gradients - all adjusted for dark theme */
      --grad-success: linear-gradient(135deg, #166534 0%, #14532d 100%);
      --grad-warning: linear-gradient(135deg, #a16207 0%, #854d0e 100%);
      --grad-error: linear-gradient(135deg, #991b1b 0%, #7f1d1d 100%);
      --grad-info: linear-gradient(135deg, #1e40af 0%, #1e3a8a 100%);
      /* Antigravity bubbles: single violet hue (maintainer's pick, 2026-12-06). Deliberately far from
         Claude's green and from the user bubble's blue bar; the old flat #1e88e5 was hard to spot. */
      --grad-agy: linear-gradient(135deg, #a78bfa 0%, #7c3aed 100%);
      --grad-agy-bar: linear-gradient(180deg, #b388ff 0%, #7c4dff 100%);
      --color-agy-border: rgba(167, 139, 250, 0.35);

      /* Tool gradients */
      --grad-tool: linear-gradient(135deg, #5b21b6 0%, #4c1d95 100%);
      --grad-tool-result: linear-gradient(135deg, #115e59 0%, #134e4a 100%);

      /* Focus colors (for input fields etc.) */
      --color-focus-soft: rgba(99, 102, 241, 0.25);
      --color-focus-medium: rgba(99, 102, 241, 0.4);
    }
  `;

  // Step 2: Only change primary button background to gradient
  const primaryButtonEnhancement = `
    /* Primary button gradient background - New Chat button */
    .btn.primary {
      background: var(--grad-primary);
      color: white;
      border: none;
    }
    
    .btn.primary:hover {
      background: var(--grad-primary);
      opacity: 0.9;
      transform: translateY(-1px);
      box-shadow: 0 2px 8px rgba(67, 56, 202, 0.25);  /* Use main color shadow */
    }
  `;

  // Step 3: Send button gradient
  const sendButtonEnhancement = `
    /* Send button gradient background */
    .send-btn {
      background: var(--grad-primary);
      color: white;
      border: none;
      padding: 3px 7px;
      border-radius: 4px;
      cursor: pointer;
      font-size: 11px;
      font-weight: 500;
      transition: all 0.2s ease;
    }
    
    .send-btn:hover {
      background: var(--grad-primary);
      opacity: 0.9;
      transform: translateY(-1px);
      box-shadow: 0 2px 8px rgba(67, 56, 202, 0.25);  /* Use main color shadow */
    }

    .send-btn:disabled {
      opacity: 0.5;
      cursor: not-allowed;
      background: linear-gradient(90deg, #cccccc 0%, #aaaaaa 100%);
    }
  `;

  // Step 4: Outlined button hover effect enhancement
  const outlinedButtonEnhancement = `
    /* Outlined button enhancement - Settings, Stats buttons */
    .btn.outlined {
      background-color: transparent;
      color: var(--vscode-foreground);
      border: 1px solid var(--vscode-panel-border);
      position: relative;
      overflow: hidden;
      transition: all 0.3s ease;
    }

    /* Add gradient border effect */
    .btn.outlined::before {
      content: '';
      position: absolute;
      top: -1px;
      left: -1px;
      right: -1px;
      bottom: -1px;
      background: var(--grad-primary);
      border-radius: 4px;
      opacity: 0;
      z-index: -1;
      transition: opacity 0.3s ease;
    }
    
    .btn.outlined:hover {
      background-color: rgba(67, 56, 202, 0.05);  /* Use transparent version of main color */
      border-color: transparent;
      transform: translateY(-1px);
      box-shadow: 0 2px 8px rgba(67, 56, 202, 0.15);  /* Softer shadow */
    }

    .btn.outlined:hover::before {
      opacity: 1;
    }

    /* Ensure inner content is above gradient border */
    .btn.outlined > * {
      position: relative;
      z-index: 1;
    }
  `;

  // Step 5: Message border gradient and label background (harmonious dark version)
  const messageEnhancement = `
    /* Message border gradient - using new harmonious color scheme */
    .message.user::before {
      content: '';
      position: absolute;
      left: 0;
      top: 0;
      bottom: 0;
      width: 4px;
      background: var(--grad-info);
    }
    
    .message.claude::before {
      content: '';
      position: absolute;
      left: 0;
      top: 0;
      bottom: 0;
      width: 4px;
      background: var(--grad-success);
    }
    
    .message.error::before {
      content: '';
      position: absolute;
      left: 0;
      top: 0;
      bottom: 0;
      width: 4px;
      background: var(--grad-error);
    }

    /* Label styles - using new harmonious color scheme */
    .message-label {
      padding: 2px 8px;
      border-radius: 4px;
      font-size: 11px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.5px;
    }
    
    .message.user .message-label {
      background: var(--grad-info);
      color: white;
      text-shadow: 0 1px 2px rgba(0, 0, 0, 0.2);
    }
    
    .message.claude .message-label {
      background: var(--grad-success);
      color: white;
      text-shadow: 0 1px 2px rgba(0, 0, 0, 0.2);
    }

    /* Antigravity engine bubbles: Gemini spectrum instead of green (border, left bar, label, icon) */
    .message.claude.agy {
      border-color: var(--color-agy-border);
    }

    .message.claude.agy::before {
      background: var(--grad-agy-bar);
      width: 5px;
    }

    .message.claude.agy .message-label,
    .message.claude.agy .message-icon.claude {
      background: var(--grad-agy);
    }

    .message.error .message-label {
      background: var(--grad-error);
      color: white;
      text-shadow: 0 1px 2px rgba(0, 0, 0, 0.2);
    }

    /* Icon style adjustment - removed here, using definition below */

    /* Tool message gradients - use CSS variable for dynamic color */
    .message.tool::before {
      content: '';
      position: absolute;
      left: 0;
      top: 0;
      bottom: 0;
      width: 4px;
      background: var(--tool-bar-gradient, var(--grad-tool));
    }
    
    .message.tool-result::before {
      content: '';
      position: absolute;
      left: 0;
      top: 0;
      bottom: 0;
      width: 4px;
      background: var(--grad-tool-result);
    }

    /* Tool message label styles - fixed to only label has background */
    .message.tool {
      background-color: transparent !important;
    }

    .message.tool-result {
      background-color: transparent !important;
    }

    /* Tool message labels */
    .message.tool .message-label {
      background: var(--grad-tool);
      color: white;
      text-shadow: 0 1px 2px rgba(0, 0, 0, 0.2);
    }
    
    .message.tool-result .message-label {
      background: var(--grad-tool-result);
      color: white;
      text-shadow: 0 1px 2px rgba(0, 0, 0, 0.2);
    }

    /* Tool name label styles */
    .tool-name {
      display: inline-block;
      padding: 2px 8px;
      background: var(--grad-tool);
      color: white;
      border-radius: 4px;
      font-size: 11px;
      font-weight: 600;
      margin-right: 8px;
    }
  `;

  // Step 6: Input field focus animation (softer version)
  const inputFocusEnhancement = `
    /* Input field focus effect - softer */
    .textarea-wrapper {
      position: relative;
      transition: box-shadow 0.3s ease;
    }

    /* Use soft shadow instead of strong gradient border */
    .textarea-wrapper:focus-within {
      box-shadow: 0 0 0 2px var(--color-focus-soft);
    }

    /* Input field style adjustments */
    .input-field {
      transition: background-color 0.3s ease;
    }
    
    .input-field:focus {
      outline: none;
      background-color: var(--vscode-input-background);
    }

    /* Subtle glow on send button when focused */
    .textarea-wrapper:focus-within .send-btn {
      box-shadow: 0 2px 8px rgba(67, 56, 202, 0.2);
    }
  `;

  // Step 7: Scrollbar and status light enhancements
  const scrollbarAndStatusEnhancement = `
    /* Custom scrollbar styles - apply to message and chat containers */
    .messages::-webkit-scrollbar,
    .chat-container::-webkit-scrollbar {
      width: 12px;
      height: 12px;
    }
    
    .messages::-webkit-scrollbar-track,
    .chat-container::-webkit-scrollbar-track {
      background: rgba(255, 255, 255, 0.03);
      border-radius: 6px;
      margin: 4px;
    }
    
    .messages::-webkit-scrollbar-thumb,
    .chat-container::-webkit-scrollbar-thumb {
      background: linear-gradient(180deg, #6366f1 0%, #8b5cf6 100%);
      border-radius: 6px;
      border: 2px solid var(--vscode-editor-background);
      background-clip: padding-box;
    }
    
    .messages::-webkit-scrollbar-thumb:hover,
    .chat-container::-webkit-scrollbar-thumb:hover {
      background: linear-gradient(180deg, #818cf8 0%, #a78bfa 100%);
      border: 2px solid var(--vscode-editor-background);
      background-clip: padding-box;
    }

    /* Ensure scrollbar is visible in all containers */
    .messages,
    .chat-container {
      scrollbar-width: thin;
      scrollbar-color: #6366f1 rgba(255, 255, 255, 0.03);
    }

    /* Status indicator pulse animation */
    @keyframes greenPulse {
      0% {
        opacity: 1;
        transform: scale(1);
      }
      50% {
        opacity: 0.7;
        transform: scale(1.1);
      }
      100% {
        opacity: 1;
        transform: scale(1);
      }
    }

    /* Apply pulse animation to ready status */
    .status.ready .status-indicator {
      animation: greenPulse 2s ease-in-out infinite;
    }
  `;

  // Return original styles + color variables + all enhancements
  return colorVariables + getStylesOld() + primaryButtonEnhancement + sendButtonEnhancement + outlinedButtonEnhancement + messageEnhancement + inputFocusEnhancement + scrollbarAndStatusEnhancement;
}

// Original inline styles from ui-styles.ts to match the old UI exactly
function getStylesOld(): string {
  // Remove the <style> tags from the original since we add them in getStyles()
  return `
    body {
        font-family: var(--vscode-font-family);
        background-color: var(--vscode-editor-background);
        color: var(--vscode-editor-foreground);
        margin: 0;
        padding: 0;
        height: 100vh;
        display: flex;
        flex-direction: column;
    }

    .header {
        padding: 14px 20px;
        border-bottom: 1px solid var(--vscode-panel-border);
        background-color: var(--vscode-panel-background);
        display: flex;
        justify-content: space-between;
        align-items: center;
    }

    .header h2 {
        margin: 0;
        font-size: 16px;
        font-weight: 500;
        color: var(--vscode-foreground);
        letter-spacing: -0.3px;
    }

    .controls {
        display: flex;
        gap: 6px;
        align-items: center;
    }

    .btn {
        background-color: var(--vscode-button-background);
        color: var(--vscode-button-foreground);
        border: 1px solid var(--vscode-panel-border);
        padding: 6px 12px;
        border-radius: 4px;
        cursor: pointer;
        font-size: 12px;
        font-weight: 400;
        transition: all 0.2s ease;
        display: flex;
        align-items: center;
        gap: 5px;
    }

    .btn:hover {
        background-color: var(--vscode-button-background);
        border-color: var(--vscode-focusBorder);
    }

    .btn.outlined {
        background-color: transparent;
        color: var(--vscode-foreground);
        border-color: var(--vscode-panel-border);
    }

    .btn.outlined:hover {
        background-color: var(--vscode-list-hoverBackground);
        border-color: var(--vscode-focusBorder);
    }

    .btn.stop {
        background-color: transparent;
        color: var(--vscode-descriptionForeground);
        border: 1px solid rgba(255, 255, 255, 0.1);
        padding: 2px 6px;
        border-radius: 3px;
        font-size: 12px;
        font-weight: 400;
        opacity: 0.7;
    }

    .btn.stop:hover {
        background-color: rgba(231, 76, 60, 0.1);
        color: #e74c3c;
        border-color: rgba(231, 76, 60, 0.3);
        opacity: 1;
    }

    /* WSL Alert */
    .wsl-alert {
        margin: 8px 12px;
        background-color: rgba(135, 206, 235, 0.1);
        border: 2px solid rgba(135, 206, 235, 0.3);
        border-radius: 8px;
        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
        backdrop-filter: blur(4px);
        animation: slideUp 0.3s ease;
    }

    @keyframes slideUp {
        from {
            opacity: 0;
            transform: translateY(10px);
        }
        to {
            opacity: 1;
            transform: translateY(0);
        }
    }

    .wsl-alert-content {
        display: flex;
        align-items: center;
        padding: 14px 18px;
        gap: 14px;
    }

    .wsl-alert-icon {
        font-size: 22px;
        flex-shrink: 0;
    }

    .wsl-alert-text {
        flex: 1;
        font-size: 13px;
        line-height: 1.4;
        color: var(--vscode-foreground);
    }

    .wsl-alert-text strong {
        font-weight: 600;
        color: var(--vscode-foreground);
    }

    .wsl-alert-actions {
        display: flex;
        gap: 10px;
        flex-shrink: 0;
    }

    .wsl-alert-actions .btn {
        padding: 6px 14px;
        font-size: 12px;
        border-radius: 6px;
    }

    .wsl-alert-actions .btn:first-child {
        background-color: rgba(135, 206, 235, 0.2);
        border-color: rgba(135, 206, 235, 0.4);
    }

    .wsl-alert-actions .btn:first-child:hover {
        background-color: rgba(135, 206, 235, 0.3);
        border-color: rgba(135, 206, 235, 0.6);
    }

    .chat-container {
        flex: 1;
        display: flex;
        flex-direction: column;
        overflow: hidden;
    }

    .messages {
        flex: 1;
        padding: 10px;
        overflow-y: auto;
        font-family: var(--vscode-editor-font-family);
        font-size: var(--vscode-editor-font-size);
        line-height: 1.4;
    }

    .message {
        margin-bottom: 10px;
        padding: 8px;
        border-radius: 4px;
    }

    @keyframes slideUp {
        from {
            opacity: 0;
            transform: translateY(10px);
        }
        to {
            opacity: 1;
            transform: translateY(0);
        }
    }

    /* Enhanced code display in messages */
    .message code {
        background-color: rgba(255, 255, 255, 0.06);
        padding: 2px 6px;
        border-radius: 3px;
        font-family: var(--vscode-editor-font-family);
        font-size: 0.9em;
        color: #e06c75;
        border: 1px solid rgba(255, 255, 255, 0.1);
    }

    .message code.file-path {
        color: #61afef;
        cursor: pointer;
        text-decoration: underline;
        text-decoration-style: dotted;
        text-underline-offset: 2px;
    }

    .message code.file-path:hover {
        color: #40a5ff;
        background-color: rgba(64, 165, 255, 0.1);
    }

    .message.user {
        border: 1px solid rgba(64, 165, 255, 0.2);
        border-radius: 8px;
        color: var(--vscode-editor-foreground);
        font-family: var(--vscode-editor-font-family);
        position: relative;
        overflow: hidden;
    }

    .message.user::before {
        content: '';
        position: absolute;
        left: 0;
        top: 0;
        bottom: 0;
        width: 4px;
        background: linear-gradient(180deg, #40a5ff 0%, #0078d4 100%);
    }

    .message.claude {
        border: 1px solid rgba(46, 204, 113, 0.1);
        border-radius: 8px;
        color: var(--vscode-editor-foreground);
        position: relative;
        overflow: hidden;
    }

    .message.claude::before {
        content: '';
        position: absolute;
        left: 0;
        top: 0;
        bottom: 0;
        width: 4px;
        background: linear-gradient(180deg, #2ecc71 0%, #27ae60 100%);
    }

    .message.error {
        border: 1px solid rgba(231, 76, 60, 0.3);
        border-radius: 8px;
        color: var(--vscode-editor-foreground);
        position: relative;
        overflow: hidden;
    }

    .message.error::before {
        content: '';
        position: absolute;
        left: 0;
        top: 0;
        bottom: 0;
        width: 4px;
        background: linear-gradient(180deg, #e74c3c 0%, #c0392b 100%);
    }

    .message.system {
        background-color: var(--vscode-panel-background);
        color: var(--vscode-descriptionForeground);
        font-style: italic;
    }

    .message.tool {
        border: 1px solid rgba(120, 139, 237, 0.12);
        border-radius: 8px;
        color: var(--vscode-editor-foreground);
        position: relative;
        overflow: hidden;
    }

    .message.tool::before {
        content: '';
        position: absolute;
        left: 0;
        top: 0;
        bottom: 0;
        width: 4px;
        /* Use CSS variable for dynamic tool color, fallback to default purple */
        background: var(--tool-bar-gradient, linear-gradient(180deg, #7c8bed 0%, #5d6fe1 100%));
    }

    .message.tool-result {
        border: 1px solid rgba(28, 192, 140, 0.2);
        border-radius: 8px;
        color: var(--vscode-editor-foreground);
        font-family: var(--vscode-editor-font-family);
        white-space: pre-wrap;
        position: relative;
        overflow: hidden;
    }

    .message.tool-result::before {
        content: '';
        position: absolute;
        left: 0;
        top: 0;
        bottom: 0;
        width: 4px;
        background: linear-gradient(180deg, #1cc08c 0%, #16a974 100%);
    }

    .message.thinking {
        border: 1px solid rgba(186, 85, 211, 0.2);
        border-radius: 8px;
        color: var(--vscode-editor-foreground);
        font-family: var(--vscode-editor-font-family);
        font-style: italic;
        opacity: 0.9;
        position: relative;
        overflow: hidden;
    }

    .message.thinking::before {
        content: '';
        position: absolute;
        left: 0;
        top: 0;
        bottom: 0;
        width: 4px;
        background: linear-gradient(180deg, #ba55d3 0%, #9932cc 100%);
    }

    .tool-header {
        display: flex;
        align-items: center;
        gap: 8px;
        margin-bottom: 12px;
        padding-bottom: 8px;
        border-bottom: 1px solid rgba(255, 255, 255, 0.1);
    }

    .tool-icon {
        width: 18px;
        height: 18px;
        border-radius: 4px;
        background: linear-gradient(135deg, #7c8bed 0%, #5d6fe1 100%);
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 10px;
        color: white;
        font-weight: 600;
        flex-shrink: 0;
        margin-left: 6px;
    }

    .tool-info {
        font-weight: 500;
        font-size: 13px;
        color: var(--vscode-editor-foreground);
        opacity: 0.9;
    }

    .message-header {
        display: flex;
        align-items: center;
        gap: 8px;
        margin-bottom: 8px;
        padding-bottom: 6px;
        border-bottom: 1px solid rgba(255, 255, 255, 0.08);
        position: relative;
    }

    .copy-btn {
        background: transparent;
        border: none;
        color: var(--vscode-descriptionForeground);
        cursor: pointer;
        padding: 2px;
        border-radius: 3px;
        opacity: 0;
        transition: opacity 0.2s ease;
        margin-left: auto;
        display: flex;
        align-items: center;
        justify-content: center;
    }

    .message:hover .copy-btn {
        opacity: 0.7;
    }

    .copy-btn:hover {
        opacity: 1;
        background-color: var(--vscode-list-hoverBackground);
    }

    .message-icon {
        width: 18px;
        height: 18px;
        border-radius: 3px;
        display: inline-flex;  /* Use inline-flex to ensure proper alignment */
        align-items: center;
        justify-content: center;
        font-size: 12px;  /* Adjust emoji size */
        color: white;
        font-weight: 600;
        flex-shrink: 0;
        margin-left: 6px;
        line-height: 1;  /* Ensure correct line height */
        vertical-align: middle;  /* Vertical align middle */
    }

    .message-icon.user {
        background: linear-gradient(135deg, #40a5ff 0%, #0078d4 100%);
    }

    .message-icon.claude {
        background: linear-gradient(135deg, #2ecc71 0%, #27ae60 100%);
    }

    .message-icon.system {
        background: linear-gradient(135deg, #95a5a6 0%, #7f8c8d 100%);
    }

    .message-icon.error {
        background: linear-gradient(135deg, #e74c3c 0%, #c0392b 100%);
    }

    .message-label {
        font-weight: 500;
        font-size: 12px;
        opacity: 0.8;
        text-transform: uppercase;
        letter-spacing: 0.5px;
    }

    .message-content {
        padding-left: 6px;
    }

    .priority-badge {
        display: inline-block;
        padding: 2px 6px;
        border-radius: 12px;
        font-size: 10px;
        font-weight: 500;
        text-transform: uppercase;
        letter-spacing: 0.5px;
        margin-left: 6px;
    }

    .priority-badge.high {
        background: rgba(231, 76, 60, 0.15);
        color: #e74c3c;
        border: 1px solid rgba(231, 76, 60, 0.3);
    }

    .priority-badge.medium {
        background: rgba(243, 156, 18, 0.15);
        color: #f39c12;
        border: 1px solid rgba(243, 156, 18, 0.3);
    }

    .priority-badge.low {
        background: rgba(149, 165, 166, 0.15);
        color: #95a5a6;
        border: 1px solid rgba(149, 165, 166, 0.3);
    }

    .tool-input {
        padding: 6px;
        font-family: var(--vscode-editor-font-family);
        font-size: 12px;
        line-height: 1.4;
        white-space: pre-line;
    }

    .tool-input-label {
        color: var(--vscode-descriptionForeground);
        font-size: 11px;
        font-weight: 500;
        margin-bottom: 6px;
        text-transform: uppercase;
        letter-spacing: 0.5px;
    }

    .tool-input-content {
        color: var(--vscode-editor-foreground);
        opacity: 0.95;
    }

    /* Token display */
    .token-display {
        position: fixed;
        bottom: 80px;
        right: 20px;
        z-index: 100;
        padding: 10px 14px;
        background: linear-gradient(135deg, rgba(124, 139, 237, 0.1) 0%, rgba(93, 111, 225, 0.1) 100%);
        border: 1px solid rgba(124, 139, 237, 0.2);
        border-radius: 6px;
        font-size: 12px;
        animation: slideIn 0.3s ease-out;
    }

    .token-display-content {
        display: flex;
        align-items: center;
        gap: 10px;
    }

    .token-icon {
        font-size: 16px;
        animation: bounce 2s ease-in-out infinite;
    }

    .token-text {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
    }

    .token-input {
        color: var(--vscode-charts-blue);
        font-weight: 500;
    }

    .token-separator {
        color: var(--vscode-descriptionForeground);
        opacity: 0.6;
    }

    .token-output {
        color: var(--vscode-charts-green);
        font-weight: 500;
    }

    .token-total {
        color: var(--vscode-foreground);
        opacity: 0.8;
        font-size: 11px;
    }

    .token-cache {
        color: var(--vscode-charts-orange);
        font-size: 11px;
        opacity: 0.8;
        margin-left: 4px;
    }

    @keyframes slideIn {
        from {
            transform: translateY(-10px);
            opacity: 0;
        }
        to {
            transform: translateY(0);
            opacity: 1;
        }
    }

    @keyframes bounce {
        0%, 100% { transform: translateY(0); }
        50% { transform: translateY(-3px); }
    }

    /* Diff display styles for Edit tool */
    .diff-container {
        border: 1px solid var(--vscode-panel-border);
        border-radius: 4px;
        overflow: hidden;
    }

    .diff-header {
        background-color: var(--vscode-panel-background);
        padding: 6px 12px;
        font-size: 11px;
        font-weight: 600;
        color: var(--vscode-foreground);
        border-bottom: 1px solid var(--vscode-panel-border);
    }

    .diff-removed,
    .diff-added {
        font-family: var(--vscode-editor-font-family);
        font-size: 12px;
        line-height: 1.4;
    }

    .diff-line {
        padding: 2px 12px;
        white-space: pre-wrap;
        word-break: break-word;
    }

    .diff-line.removed {
        background-color: rgba(244, 67, 54, 0.1);
        border-left: 3px solid rgba(244, 67, 54, 0.6);
        color: var(--vscode-foreground);
    }

    .diff-line.added {
        background-color: rgba(76, 175, 80, 0.1);
        border-left: 3px solid rgba(76, 175, 80, 0.6);
        color: var(--vscode-foreground);
    }

    .diff-line.removed::before {
        content: '';
        color: rgba(244, 67, 54, 0.8);
        font-weight: 600;
        margin-right: 8px;
    }

    .diff-line.added::before {
        content: '';
        color: rgba(76, 175, 80, 0.8);
        font-weight: 600;
        margin-right: 8px;
    }

    .diff-expand-container {
        padding: 8px 12px;
        text-align: center;
        border-top: 1px solid var(--vscode-panel-border);
        background-color: var(--vscode-editor-background);
    }

    .diff-expand-btn {
        background: linear-gradient(135deg, rgba(64, 165, 255, 0.15) 0%, rgba(64, 165, 255, 0.1) 100%);
        border: 1px solid rgba(64, 165, 255, 0.3);
        color: #40a5ff;
        padding: 4px 12px;
        border-radius: 4px;
        cursor: pointer;
        font-size: 11px;
        font-weight: 500;
        transition: all 0.2s ease;
    }

    .diff-expand-btn:hover {
        background: linear-gradient(135deg, rgba(64, 165, 255, 0.25) 0%, rgba(64, 165, 255, 0.15) 100%);
        border-color: rgba(64, 165, 255, 0.5);
    }

    .diff-expand-btn:active {
        transform: translateY(1px);
    }

    /* MultiEdit specific styles */
    .single-edit {
        margin-bottom: 12px;
    }

    .edit-number {
        background: rgba(255, 255, 255, 0.05);
        border: 1px solid rgba(255, 255, 255, 0.15);
        color: var(--vscode-descriptionForeground);
        padding: 4px 8px;
        border-radius: 4px;
        font-size: 11px;
        font-weight: 600;
        margin-top: 6px;
        display: inline-block;
        text-transform: uppercase;
        letter-spacing: 0.5px;
    }

    .diff-edit-separator {
        height: 1px;
        background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.1), transparent);
        margin: 12px 0;
    }

    /* File path display styles */
    .diff-file-path {
        padding: 8px 12px;
        border: 1px solid var(--vscode-panel-border);
        border-radius: 4px;
        font-size: 12px;
        cursor: pointer;
        transition: all 0.2s ease;
    }

    .diff-file-path:hover {
        background-color: var(--vscode-list-hoverBackground);
        border-color: var(--vscode-focusBorder);
    }

    .diff-file-path:active {
        transform: translateY(1px);
    }

    .file-path-short,
    .file-path-truncated {
        font-family: var(--vscode-editor-font-family);
        color: var(--vscode-foreground);
        font-weight: 500;
    }

    .file-path-truncated {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        cursor: pointer;
        transition: all 0.2s ease;
        padding: 2px 4px;
        border-radius: 3px;
    }

    .file-path-truncated .file-icon {
        font-size: 14px;
        opacity: 0.7;
        transition: opacity 0.2s ease;
    }

    .file-path-truncated:hover {
        color: var(--vscode-textLink-foreground);
        background-color: var(--vscode-list-hoverBackground);
    }

    .file-path-truncated:hover .file-icon {
        opacity: 1;
    }

    .file-path-truncated:active {
        transform: translateY(1px);
    }

    .expand-btn {
        background: linear-gradient(135deg, rgba(64, 165, 255, 0.15) 0%, rgba(64, 165, 255, 0.1) 100%);
        border: 1px solid rgba(64, 165, 255, 0.3);
        color: #40a5ff;
        padding: 4px 8px;
        border-radius: 4px;
        cursor: pointer;
        font-size: 11px;
        font-weight: 500;
        margin-left: 6px;
        display: inline-block;
        transition: all 0.2s ease;
    }

    .expand-btn:hover {
        background: linear-gradient(135deg, rgba(64, 165, 255, 0.25) 0%, rgba(64, 165, 255, 0.15) 100%);
        border-color: rgba(64, 165, 255, 0.5);
        transform: translateY(-1px);
    }

    .expanded-content {
        margin-top: 8px;
        padding: 12px;
        background: rgba(255, 255, 255, 0.03);
        border: 1px solid rgba(255, 255, 255, 0.1);
        border-radius: 6px;
        position: relative;
    }

    .expanded-content::before {
        content: '';
        position: absolute;
        left: 0;
        top: 0;
        bottom: 0;
        width: 3px;
        background: linear-gradient(180deg, #40a5ff 0%, #0078d4 100%);
        border-radius: 0 0 0 6px;
    }

    .expanded-content pre {
        margin: 0;
        white-space: pre-wrap;
        word-wrap: break-word;
    }

    .input-container {
        padding: 10px;
        border-top: 1px solid var(--vscode-panel-border);
        background-color: var(--vscode-panel-background);
        display: flex;
        flex-direction: column;
        position: relative;
    }

    .input-modes {
        display: flex;
        gap: 16px;
        align-items: center;
        padding-bottom: 5px;
        font-size: 9.5px;
    }

    .mode-toggle {
        display: flex;
        align-items: center;
        gap: 6px;
        color: var(--vscode-foreground);
        opacity: 0.8;
        transition: opacity 0.2s ease;
    }

    .mode-toggle span {
        cursor: pointer;
        transition: opacity 0.2s ease;
        display: inline-block;
    }

    #planModeLabel {
        min-width: auto;
    }

    #thinkingModeLabel {
        min-width: 60px;
    }

    #languageModeLabel {
        text-align: right;
        width: 70px;
        min-width: 70px;
        padding-right: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    .mode-toggle span:hover {
        opacity: 1;
    }

    .mode-toggle:hover {
        opacity: 1;
    }

    /* Compact button style - small white dot design */
    .mode-switch {
        position: relative;
        width: 20px;
        height: 20px;
        cursor: pointer;
        display: inline-block;
    }

    /* Small white dot body */
    .mode-switch::after {
        content: '';
        position: absolute;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%);
        width: 10px;
        height: 10px;
        background-color: var(--vscode-foreground);
        border-radius: 50%;
        transition: all 0.2s ease;
        opacity: 0.8;
    }

    /* Hover effect - glow */
    .mode-switch:hover::after {
        opacity: 1;
        box-shadow: 0 0 8px rgba(255, 255, 255, 0.6),
                    0 0 12px rgba(255, 255, 255, 0.4);
    }

    /* Tech-style ripple effect */
    .mode-switch::before {
        content: '';
        position: absolute;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%);
        width: 20px;
        height: 20px;
        border-radius: 50%;
        border: 2px solid rgba(255, 255, 255, 0);
        transition: all 0.3s ease;
    }

    /* Ripple spread on click */
    .mode-switch:active::before {
        border-color: rgba(255, 255, 255, 0.5);
        transform: translate(-50%, -50%) scale(1.5);
        opacity: 0;
    }

    /* Small white dot shrinks on click */
    .mode-switch:active::after {
        transform: translate(-50%, -50%) scale(0.8);
    }

    /* Tech-style rotation animation */
    @keyframes techSpin {
        0% {
            transform: translate(-50%, -50%) rotate(0deg) scale(1);
            box-shadow: 0 0 10px rgba(100, 200, 255, 0.8),
                        0 0 20px rgba(100, 200, 255, 0.4);
        }
        50% {
            transform: translate(-50%, -50%) rotate(180deg) scale(1.2);
            box-shadow: 0 0 15px rgba(100, 200, 255, 1),
                        0 0 30px rgba(100, 200, 255, 0.6);
        }
        100% {
            transform: translate(-50%, -50%) rotate(360deg) scale(1);
            box-shadow: 0 0 10px rgba(100, 200, 255, 0.8),
                        0 0 20px rgba(100, 200, 255, 0.4);
        }
    }

    /* Active state - blue glow + rotation */
    .mode-switch.active::after {
        background-color: rgba(100, 200, 255, 0.9);
        animation: techSpin 0.8s ease-out;
    }

    .textarea-container {
        display: flex;
        gap: 10px;
        align-items: flex-end;
    }

    .textarea-wrapper {
        flex: 1;
        background-color: var(--vscode-input-background);
        border: 1px solid var(--vscode-input-border);
        border-radius: 6px;
        overflow: hidden;
    }

    .textarea-wrapper:focus-within {
        border-color: var(--vscode-focusBorder);
    }

    /* Purple border style when Plan Mode is active */
    .textarea-wrapper.plan-mode-active {
        border-color: #B794F4;
        border-width: 2px;
        box-shadow: 0 0 0 2px rgba(183, 148, 244, 0.2);
    }

    .textarea-wrapper.plan-mode-active:focus-within {
        border-color: #9F7AEA;
        box-shadow: 0 0 0 3px rgba(183, 148, 244, 0.3);
    }

    .input-field {
        width: 100%;
        background-color: transparent;
        color: var(--vscode-input-foreground);
        border: none;
        padding: 12px;
        outline: none;
        font-family: var(--vscode-editor-font-family);
        min-height: 20px;
        line-height: 1.4;
        overflow-y: hidden;
        resize: none;
    }

    .input-field:focus {
        border: none;
        outline: none;
    }

    .input-field::placeholder {
        color: var(--vscode-input-placeholderForeground);
        border: none;
        outline: none;
    }

    .input-controls {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 2px 4px;
        border-top: 1px solid var(--vscode-panel-border);
        background-color: var(--vscode-input-background);
    }

    .left-controls {
        display: flex;
        align-items: center;
        gap: 8px;
        padding-left: 4px;
    }

    .model-selector {
        background-color: rgba(128, 128, 128, 0.15);
        color: var(--vscode-foreground);
        border: none;
        padding: 3px 7px;
        border-radius: 4px;
        cursor: pointer;
        font-size: 11px;
        font-weight: 500;
        transition: all 0.2s ease;
        opacity: 0.9;
        display: flex;
        align-items: center;
        gap: 4px;
    }

    .model-selector:hover {
        background-color: rgba(128, 128, 128, 0.25);
        opacity: 1;
    }

    .tools-btn,
    .plugins-btn {
        background-color: rgba(128, 128, 128, 0.15);
        color: var(--vscode-foreground);
        border: none;
        padding: 3px 7px;
        border-radius: 4px;
        cursor: pointer;
        font-size: 11px;
        font-weight: 500;
        transition: all 0.2s ease;
        opacity: 0.9;
        display: flex;
        align-items: center;
        gap: 4px;
    }

    .tools-btn:hover,
    .plugins-btn:hover {
        background-color: rgba(128, 128, 128, 0.25);
        opacity: 1;
    }

    /* / Button (Slash Commands) and @ Button (File Reference) - slash command and file reference buttons */
    .slash-btn,
    .at-btn {
        background-color: transparent;
        color: var(--vscode-foreground);
        border: none;
        padding: 4px 6px;
        border-radius: 4px;
        cursor: pointer;
        font-size: 13px;
        font-weight: 600;
        transition: all 0.2s ease;
    }

    .slash-btn:hover,
    .at-btn:hover {
        background-color: var(--vscode-list-hoverBackground);
    }

    .image-btn {
        background-color: transparent;
        color: var(--vscode-foreground);
        border: none;
        padding: 4px;
        border-radius: 4px;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        width: 24px;
        height: 24px;
        transition: all 0.2s ease;
        padding-top: 6px;
    }

    .image-btn:hover {
        background-color: var(--vscode-list-hoverBackground);
    }

    .send-btn {
        background-color: var(--vscode-button-background);
        color: var(--vscode-button-foreground);
        border: none;
        padding: 3px 7px;
        border-radius: 4px;
        cursor: pointer;
        font-size: 11px;
        font-weight: 500;
        transition: all 0.2s ease;
    }

    .send-btn div {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 2px;
    }

    .send-btn span {
        line-height: 1;
    }

    .send-btn:hover {
        background-color: var(--vscode-button-hoverBackground);
    }

    .send-btn:disabled {
        opacity: 0.5;
        cursor: not-allowed;
    }

    .secondary-button {
        background-color: var(--vscode-button-secondaryBackground, rgba(128, 128, 128, 0.2));
        color: var(--vscode-button-secondaryForeground, var(--vscode-foreground));
        border: 1px solid var(--vscode-panel-border);
        padding: 6px 12px;
        border-radius: 4px;
        cursor: pointer;
        font-size: 11px;
        font-weight: 500;
        transition: all 0.2s ease;
        white-space: nowrap;
    }

    .secondary-button:hover {
        background-color: var(--vscode-button-secondaryHoverBackground, rgba(128, 128, 128, 0.3));
        border-color: var(--vscode-focusBorder);
    }

    .right-controls {
        display: flex;
        align-items: center;
        gap: 8px;
    }

    .beta-warning {
        font-size: 11px;
        color: var(--vscode-descriptionForeground);
        text-align: center;
        font-style: italic;
        background-color: var(--vscode-panel-background);
        padding: 4px;
    }

    .file-picker-modal {
        position: fixed;
        top: 0;
        left: 0;
        width: 100%;
        height: 100%;
        background-color: rgba(0, 0, 0, 0.5);
        z-index: 1000;
        display: flex;
        align-items: center;
        justify-content: center;
    }

    .file-picker-content {
        background-color: var(--vscode-editor-background);
        border: 1px solid var(--vscode-panel-border);
        border-radius: 4px;
        width: 400px;
        max-height: 500px;
        display: flex;
        flex-direction: column;
        box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
    }

    .file-picker-header {
        padding: 12px;
        border-bottom: 1px solid var(--vscode-panel-border);
        display: flex;
        flex-direction: column;
        gap: 8px;
    }

    .file-picker-header span {
        font-weight: 500;
        color: var(--vscode-foreground);
    }

    .file-search-input {
        background-color: var(--vscode-input-background);
        color: var(--vscode-input-foreground);
        border: 1px solid var(--vscode-input-border);
        padding: 6px 8px;
        border-radius: 3px;
        outline: none;
        font-size: 13px;
    }

    .file-search-input:focus {
        border-color: var(--vscode-focusBorder);
    }

    .file-list {
        max-height: 400px;
        overflow-y: auto;
        padding: 4px;
    }

    .file-item {
        display: flex;
        align-items: center;
        padding: 8px 12px;
        cursor: pointer;
        border-radius: 3px;
        font-size: 13px;
        gap: 8px;
    }

    .file-item:hover {
        background-color: var(--vscode-list-hoverBackground);
    }

    .file-item.selected {
        background-color: var(--vscode-list-activeSelectionBackground);
        color: var(--vscode-list-activeSelectionForeground);
    }

    .file-icon {
        font-size: 16px;
        flex-shrink: 0;
    }

    .file-info {
        flex: 1;
        display: flex;
        flex-direction: column;
    }

    .file-name {
        font-weight: 500;
    }

    .file-path {
        font-size: 11px;
        color: var(--vscode-descriptionForeground);
    }

    .file-thumbnail {
        width: 32px;
        height: 32px;
        border-radius: 4px;
        overflow: hidden;
        background-color: var(--vscode-editor-background);
        border: 1px solid var(--vscode-panel-border);
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
    }

    .thumbnail-img {
        max-width: 100%;
        max-height: 100%;
        object-fit: cover;
    }

    .tools-modal {
        position: fixed;
        top: 0;
        left: 0;
        width: 100%;
        height: 100%;
        background-color: rgba(0, 0, 0, 0.5);
        z-index: 1000;
        display: flex;
        align-items: center;
        justify-content: center;
    }

    .tools-modal-content {
        background-color: var(--vscode-editor-background);
        border: 1px solid var(--vscode-panel-border);
        border-radius: 6px;
        width: 600px;
        max-height: 80vh;
        display: flex;
        flex-direction: column;
        box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
    }

    .tools-modal-header {
        padding: 16px 20px;
        border-bottom: 1px solid var(--vscode-panel-border);
        display: flex;
        justify-content: space-between;
        align-items: center;
    }

    .tools-modal-header span {
        font-weight: 600;
        font-size: 14px;
        color: var(--vscode-foreground);
    }

    .tools-close-btn {
        background: none;
        border: none;
        color: var(--vscode-foreground);
        cursor: pointer;
        font-size: 16px;
        padding: 4px;
    }

    .tools-beta-warning {
        padding: 12px 16px;
        background-color: var(--vscode-notifications-warningBackground);
        color: var(--vscode-notifications-warningForeground);
        font-size: 12px;
        border-bottom: 1px solid var(--vscode-panel-border);
    }

    .tools-list {
        padding: 20px;
        overflow-y: auto;
    }

    .tool-item {
        display: flex;
        align-items: flex-start;
        gap: 12px;
        padding: 10px 0;  /* Changed from 16px to 10px, reduce spacing between plugins */
        cursor: pointer;
        border-radius: 6px;
        transition: background-color 0.2s ease;
    }

    .tool-item:last-child {
        border-bottom: none;
    }

    .tool-item:hover {
        background-color: var(--vscode-list-hoverBackground);
        padding: 10px 12px;  /* Sync modification, keep consistent */
        margin: 0 -12px;
    }

    .tool-item input[type="checkbox"], 
    .tool-item input[type="radio"] {
        margin: 0;
        margin-top: 2px;
        flex-shrink: 0;
    }

    .tool-item label {
        color: var(--vscode-foreground);
        /* Removed fixed font size, let child elements (plugin-name, plugin-description) control themselves */
        cursor: pointer;
        flex: 1;
        line-height: 1.4;
    }

    /* ========================================
     * Plugin display styles
     * ========================================
     * Note: These styles are defined in getStylesOld() function in index.ts,
     * not in tools.ts, because:
     * 1. getStylesWithEnhancements() uses getStylesOld() instead of getCombinedStyles()
     * 2. If styles are modified in tools.ts, they won't take effect
     * 3. If style system is refactored in the future, need to ensure using getCombinedStyles()
     * ======================================== */

    /* Plugin name styles */
    .plugin-name {
        font-weight: 600;
        font-size: 15px;  /* Plugin title size (slightly larger than description's 11px, but not too large) */
        color: var(--vscode-foreground);
        margin-bottom: 4px;  /* Spacing between title and description */
    }

    /* Plugin description styles */
    .plugin-description {
        font-size: 11px;  /* Description font size */
        line-height: 1.4;
        color: var(--vscode-descriptionForeground);
        /* Removed margin-left, align description with title */
        word-wrap: break-word;
        white-space: normal;
    }

    .tool-item input[type="checkbox"]:disabled + label {
        opacity: 0.7;
    }

    /* Plugins modal info bar */
    .plugins-info {
        padding: 12px 20px;
        background-color: var(--vscode-editorWidget-background);
        border-bottom: 1px solid var(--vscode-panel-border);
        font-size: 12px;
        color: var(--vscode-descriptionForeground);
    }

    /* ========================================
     * Skills modal styles
     * ======================================== */

    /* Skills modal content */
    .skills-modal-content {
        max-height: 70vh;
        overflow-y: auto;
    }

    /* Hooks modal content */
    .hooks-modal-content {
        max-width: 600px;
        max-height: 70vh;
        overflow-y: auto;
    }

    /* Skills status bar */
    .skills-status {
        font-size: 12px;
        color: var(--vscode-descriptionForeground);
        padding: 8px 12px;
        border-bottom: 1px solid var(--vscode-panel-border);
    }

    /* Hooks status bar */
    .hooks-status {
        font-size: 12px;
        color: var(--vscode-descriptionForeground);
        padding: 8px 12px;
        border-bottom: 1px solid var(--vscode-panel-border);
    }

    /* Skills list container */
    .skills-list {
        padding: 12px;
        overflow-y: auto;
    }

    /* Skill category container */
    .skill-category {
        margin-bottom: 8px;
        border: 1px solid var(--vscode-panel-border);
        border-radius: 4px;
        overflow: hidden;
    }

    /* Category header (clickable summary) */
    .skill-category-header {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 10px 12px;
        background: var(--vscode-sideBar-background);
        cursor: pointer;
        user-select: none;
        list-style: none;
    }

    .skill-category-header::-webkit-details-marker {
        display: none;
    }

    .skill-category-header:hover {
        background: var(--vscode-list-hoverBackground);
    }

    /* Scope-specific border colors */
    .skill-category-header.workspace {
        border-left: 3px solid var(--vscode-textLink-foreground);
    }

    .skill-category-header.user {
        border-left: 3px solid var(--vscode-descriptionForeground);
    }

    .skill-category-header.plugin {
        border-left: 3px solid var(--vscode-badge-background);
    }

    /* Category title */
    .category-title {
        font-weight: 600;
        font-size: 13px;
        color: var(--vscode-foreground);
    }

    /* Category path display */
    .category-path {
        font-size: 11px;
        color: var(--vscode-descriptionForeground);
        font-family: monospace;
        margin-left: auto;
    }

    /* Category count display */
    .category-count {
        font-size: 11px;
        color: var(--vscode-descriptionForeground);
        margin-left: auto;
    }

    /* Collapse indicator */
    .collapse-indicator {
        font-size: 10px;
        color: var(--vscode-descriptionForeground);
        transition: transform 0.2s ease;
    }

    details[open] .collapse-indicator {
        transform: rotate(90deg);
    }

    /* Skill category content */
    .skill-category-content {
        background: var(--vscode-editor-background);
    }

    /* Individual skill item - two line layout like plugins modal */
    .skill-item {
        position: relative;
        display: flex;
        align-items: flex-start;
        padding: 10px 12px;
        border-bottom: 1px solid var(--vscode-panel-border);
        gap: 12px;
        transition: background-color 0.2s ease;
        cursor: pointer;
    }

    .skill-item:last-child {
        border-bottom: none;
    }

    .skill-item:hover {
        background: var(--vscode-list-hoverBackground);
    }

    .skill-item:active {
        background: var(--vscode-list-activeSelectionBackground);
    }

    /* Skill content container */
    .skill-content {
        flex: 1;
        min-width: 0;
    }

    /* Skill header row - first line with name, badges, buttons */
    .skill-header-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: 4px;
        gap: 8px;
    }

    /* Left side of header: name + badge + toggle button */
    .skill-header-left {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
        min-width: 0;
    }

    /* Right side of header: copy button or plugin badge */
    .skill-header-right {
        flex-shrink: 0;
        display: flex;
        align-items: center;
    }

    /* Skill name text */
    .skill-name-text {
        font-weight: 600;
        font-size: 14px;
        color: var(--vscode-foreground);
        line-height: 1.4;
    }

    /* Legacy skill name class (for compatibility) */
    .skill-name {
        font-weight: 600;
        font-size: 14px;
        color: var(--vscode-foreground);
        margin-bottom: 4px;
        line-height: 1.4;
    }

    /* Skill description - multi-line allowed */
    .skill-description {
        font-size: 12px;
        line-height: 1.4;
        color: var(--vscode-descriptionForeground);
        word-wrap: break-word;
        white-space: normal;
    }

    /* Plugin source badge - aligned to right with light gray style */
    .skill-plugin-badge {
        font-size: 11px;
        padding: 3px 8px;
        border-radius: 4px;
        background: rgba(128, 128, 128, 0.15);
        color: var(--vscode-descriptionForeground);
        white-space: nowrap;
        align-self: flex-start;
        margin-top: 2px;
        flex-shrink: 0;
    }

    /* Empty state for skill categories */
    .skill-empty-state {
        padding: 16px 12px;
        color: var(--vscode-descriptionForeground);
        font-size: 12px;
        text-align: center;
    }

    /* Overridden skill indicator */
    .skill-overridden {
        opacity: 0.5;
    }

    .skill-overridden .skill-name::after {
        content: ' (overridden)';
        font-size: 10px;
        font-weight: normal;
        color: var(--vscode-descriptionForeground);
    }

    /* Copy button - clean icon button style */
    .skill-copy-btn {
        width: 28px;
        height: 28px;
        cursor: pointer;
        padding: 0;
        border-radius: 4px;
        color: var(--vscode-descriptionForeground);
        transition: all 0.2s ease;
        background: transparent;
        border: 1px solid transparent;
        display: flex;
        align-items: center;
        justify-content: center;
    }

    .skill-copy-btn:hover {
        background-color: var(--vscode-toolbar-hoverBackground);
        color: var(--vscode-foreground);
        border-color: var(--vscode-toolbar-hoverOutline, transparent);
    }

    .skill-copy-btn:active {
        transform: scale(0.92);
    }

    .skill-copy-btn svg {
        width: 14px;
        height: 14px;
        pointer-events: none;
    }

    /* Default: show clipboard icon, hide check icon */
    .skill-copy-btn .icon-check {
        display: none;
    }

    /* Copied state: show check icon with green feedback */
    .skill-copy-btn.copied {
        color: var(--vscode-testing-iconPassed, #89d185);
        background-color: rgba(137, 209, 133, 0.1);
        border-color: var(--vscode-testing-iconPassed, #89d185);
    }

    .skill-copy-btn.copied .icon-clipboard {
        display: none;
    }

    .skill-copy-btn.copied .icon-check {
        display: block;
        animation: copyCheckPop 0.2s cubic-bezier(0.175, 0.885, 0.32, 1.275);
    }

    @keyframes copyCheckPop {
        from { transform: scale(0.5); opacity: 0; }
        to { transform: scale(1); opacity: 1; }
    }

    /* Disabled state for entire skill item */
    .skill-item.is-disabled {
        opacity: 0.6;
    }

    /* State button - shows Enabled/Disabled, click to toggle */
    .skill-state-btn {
        flex-shrink: 0;
        padding: 2px 8px;
        font-size: 10px;
        border-radius: 10px;
        border: 1px solid transparent;
        cursor: pointer;
        transition: all 0.15s ease;
        font-weight: 500;
    }

    /* Enabled state - green pill */
    .skill-state-btn.is-enabled {
        background: rgba(137, 209, 133, 0.15);
        color: var(--vscode-testing-iconPassed, #89d185);
        border-color: rgba(137, 209, 133, 0.3);
    }

    .skill-state-btn.is-enabled:hover {
        background: rgba(137, 209, 133, 0.25);
        border-color: rgba(137, 209, 133, 0.5);
    }

    /* Disabled state - red pill */
    .skill-state-btn.is-disabled {
        background: rgba(255, 100, 100, 0.15);
        color: #f48771;
        border-color: rgba(255, 100, 100, 0.3);
    }

    .skill-state-btn.is-disabled:hover {
        background: rgba(255, 100, 100, 0.25);
        border-color: rgba(255, 100, 100, 0.5);
    }

    /* Model selection specific styles */
    .model-explanatory-text {
        padding: 20px;
        padding-bottom: 0px;
        font-size: 12px;
        color: var(--vscode-descriptionForeground);
        line-height: 1.4;
    }

    .model-title {
        font-weight: 600;
        margin-bottom: 4px;
    }

    .model-description {
        font-size: 11px;
        color: var(--vscode-descriptionForeground);
        line-height: 1.3;
    }

    .model-option-content {
        flex: 1;
    }

    /* ===== Model picker + Config panel (v4.1.8) =====
     * Side by side needs picker 400 + gap 12 + config 440 + margins; below
     * MODEL_CONFIG_SIDE_BY_SIDE_MIN (ui-script.ts) the group gets .stacked and the
     * Config panel replaces the picker in place. */
    .model-popover-group {
        display: flex;
        align-items: stretch;
        max-width: calc(100% - 24px);
        max-height: 80vh;
    }

    .model-picker-card {
        width: 400px;
        max-width: 100%;
    }

    .model-header-actions {
        display: flex;
        align-items: center;
        gap: 8px;
    }

    .model-config-btn {
        display: flex;
        align-items: center;
        gap: 6px;
        background-color: rgba(128, 128, 128, 0.15);
        color: var(--vscode-foreground);
        border: 1px solid transparent;
        border-radius: 4px;
        padding: 3px 10px;
        font-size: 12px;
        cursor: pointer;
    }

    .model-config-btn:hover {
        background-color: rgba(128, 128, 128, 0.25);
    }

    .model-config-btn[aria-pressed="true"] {
        background-color: rgba(0, 120, 212, 0.18);
        border-color: var(--vscode-focusBorder);
    }

    .model-config-chev {
        font-style: normal;
        font-size: 10px;
        opacity: 0.7;
        transition: transform 0.2s ease;
    }

    .model-config-btn[aria-pressed="true"] .model-config-chev {
        transform: rotate(180deg);
    }

    #modelModal .tool-item.model-hidden {
        display: none;
    }

    .model-effort-tag {
        flex-shrink: 0;
        align-self: flex-start;
        margin-top: 1px;
        font-size: 10.5px;
        padding: 1px 6px;
        border-radius: 3px;
        background-color: rgba(0, 120, 212, 0.18);
        color: #9cc8f5;
        border: 1px solid rgba(0, 120, 212, 0.35);
        transition: background-color 0.3s ease;
    }

    .model-effort-tag.flash {
        background-color: rgba(0, 120, 212, 0.55);
        color: #fff;
    }

    .model-effort-suffix {
        color: var(--vscode-descriptionForeground);
        font-weight: 400;
    }

    .model-picker-footer {
        border-top: 1px solid var(--vscode-panel-border);
        padding: 8px 20px;
        font-size: 11px;
        color: var(--vscode-descriptionForeground);
        display: flex;
        justify-content: space-between;
        align-items: center;
    }

    .model-picker-footer:empty {
        display: none;
    }

    .model-config-link {
        background: none;
        border: none;
        color: var(--vscode-textLink-foreground);
        cursor: pointer;
        font-size: 11px;
        padding: 0;
    }

    .model-config-link:hover {
        text-decoration: underline;
    }

    /* Config panel grows from width 0. Its content is absolutely positioned so the
       panel always matches the picker's height instead of driving it. */
    .model-config-card {
        position: relative;
        width: 0;
        margin-left: 0;
        opacity: 0;
        overflow: hidden;
        border-color: transparent;
        box-shadow: none;
        transition: width 0.22s cubic-bezier(0.2, 0.8, 0.2, 1), margin-left 0.22s cubic-bezier(0.2, 0.8, 0.2, 1), opacity 0.18s ease;
    }

    .model-config-inner {
        position: absolute;
        top: 0;
        left: 0;
        bottom: 0;
        width: 440px;
        display: flex;
        flex-direction: column;
    }

    .model-popover-group.config-open .model-config-card {
        width: 440px;
        margin-left: 12px;
        opacity: 1;
        border-color: var(--vscode-widget-border, var(--vscode-panel-border));
        box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
    }

    /* Stacked mode: Config replaces the picker in place */
    .model-popover-group.stacked .model-config-card {
        display: none;
        transition: none;
    }

    .model-popover-group.stacked.config-open .model-picker-card {
        display: none;
    }

    .model-popover-group.stacked.config-open .model-config-card {
        display: flex;
        width: 400px;
        max-width: 100%;
        margin-left: 0;
    }

    .model-popover-group.stacked .model-config-inner {
        position: static;
        width: auto;
        min-height: 0;
        flex: 1;
    }

    /* Same vertical padding as the picker header so both divider lines align */
    .model-config-header {
        padding: 16px 20px 16px 16px;
        gap: 8px;
        flex-shrink: 0;
    }

    .model-config-header span {
        flex: 1;
    }

    .model-config-back {
        display: none;
        background: none;
        border: none;
        color: var(--vscode-foreground);
        cursor: pointer;
        font-size: 18px;
        line-height: 1;
        padding: 2px 6px;
        border-radius: 4px;
    }

    .model-config-back:hover {
        background-color: rgba(128, 128, 128, 0.15);
    }

    .model-popover-group.stacked .model-config-back {
        display: block;
    }

    .model-config-body {
        flex: 1;
        overflow-y: auto;
        min-height: 0;
        padding: 4px 0;
    }

    .model-config-footer {
        flex-shrink: 0;
        border-top: 1px solid var(--vscode-panel-border);
        padding: 8px 16px;
        font-size: 11px;
        color: var(--vscode-descriptionForeground);
        display: flex;
        flex-direction: column;
        gap: 6px;
    }

    .model-config-footer-row {
        display: flex;
        justify-content: space-between;
        align-items: center;
    }

    /* Shown when CLAUDE_CODE_EFFORT_LEVEL is set in settings or the environment */
    .model-config-env-note {
        color: var(--vscode-editorWarning-foreground, #cca700);
    }

    .model-cfg-row {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 8px 16px;
        min-height: 48px;
    }

    .model-cfg-row + .model-cfg-row {
        border-top: 1px solid rgba(255, 255, 255, 0.04);
    }

    .model-cfg-row.is-hidden .model-cfg-text {
        opacity: 0.45;
    }

    .model-cfg-row.is-hidden .model-effort-seg,
    .model-cfg-row.is-hidden .model-effort-none {
        opacity: 0.55;
    }

    .model-cfg-text {
        flex: 1;
        min-width: 0;
    }

    .model-cfg-name {
        font-weight: 600;
        color: var(--vscode-foreground);
        display: flex;
        align-items: center;
        gap: 6px;
        white-space: nowrap;
    }

    .model-cfg-badge {
        font-size: 10px;
        font-weight: 400;
        color: var(--vscode-descriptionForeground);
        border: 1px solid var(--vscode-panel-border);
        border-radius: 3px;
        padding: 0 4px;
    }

    .model-cfg-sub {
        font-size: 11px;
        color: var(--vscode-descriptionForeground);
        margin-top: 1px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }

    .model-popover-group.stacked .model-cfg-row {
        flex-wrap: wrap;
    }

    /* Controls wrap to their own line, indented past the switch (28px + 12px gap) */
    .model-popover-group.stacked .model-effort-seg,
    .model-popover-group.stacked .model-effort-none {
        flex: 0 0 calc(100% - 40px);
        width: auto;
        margin-left: 40px;
    }

    .model-visibility-switch {
        position: relative;
        width: 28px;
        height: 16px;
        flex-shrink: 0;
        border: none;
        padding: 0;
        background: none;
        cursor: pointer;
    }

    .model-visibility-switch::before {
        content: "";
        position: absolute;
        inset: 0;
        border-radius: 8px;
        background-color: rgba(128, 128, 128, 0.35);
        transition: background-color 0.15s ease;
    }

    .model-visibility-switch::after {
        content: "";
        position: absolute;
        top: 2px;
        left: 2px;
        width: 12px;
        height: 12px;
        border-radius: 50%;
        background-color: var(--vscode-descriptionForeground);
        transition: transform 0.15s ease, background-color 0.15s ease;
    }

    .model-visibility-switch[aria-checked="true"]::before {
        background-color: var(--vscode-button-background);
    }

    .model-visibility-switch[aria-checked="true"]::after {
        transform: translateX(12px);
        background-color: #fff;
    }

    .model-visibility-switch:disabled {
        cursor: not-allowed;
        opacity: 0.5;
    }

    .model-effort-seg {
        display: flex;
        flex-shrink: 0;
        width: 228px;
        border: 1px solid var(--vscode-widget-border, var(--vscode-panel-border));
        border-radius: 4px;
        overflow: hidden;
    }

    .model-effort-seg button {
        flex: 1;
        height: 24px;
        border: none;
        border-left: 1px solid var(--vscode-widget-border, var(--vscode-panel-border));
        background: transparent;
        color: var(--vscode-foreground);
        font-size: 11px;
        cursor: pointer;
        padding: 0 2px;
        white-space: nowrap;
    }

    .model-effort-seg button:first-child {
        border-left: none;
    }

    .model-effort-seg button:hover:not(:disabled):not(.on) {
        background-color: var(--vscode-list-hoverBackground);
    }

    .model-effort-seg button.on {
        background-color: var(--vscode-button-background);
        color: var(--vscode-button-foreground);
        font-weight: 600;
    }

    .model-effort-seg button.auto.on {
        background-color: rgba(128, 128, 128, 0.3);
        color: var(--vscode-foreground);
    }

    .model-effort-seg button:disabled {
        opacity: 0.4;
        cursor: not-allowed;
        text-decoration: line-through;
    }

    .model-effort-none {
        flex-shrink: 0;
        width: 228px;
        height: 26px;
        border: 1px dashed var(--vscode-widget-border, var(--vscode-panel-border));
        border-radius: 4px;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 11px;
        color: var(--vscode-descriptionForeground);
    }

    /* Advanced settings styles */
    .advanced-settings-divider {
        height: 1px;
        background: var(--vscode-panel-border);
        margin: 16px 0;
        opacity: 0.5;
    }

    .advanced-settings-section {
        padding-top: 8px;
    }

    .advanced-settings-title {
        font-size: 12px;
        font-weight: 600;
        color: var(--vscode-foreground);
        margin-bottom: 12px;
        text-transform: uppercase;
        opacity: 0.8;
    }

    /* enhance-subagents-item inherits tool-item styles, no additional decoration */
    .enhance-subagents-item {
        /* Use tool-item default styles, no additional styles needed */
    }

    .default-model-layout {
        cursor: pointer;
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        width: 100%;
    }

    .configure-button {
        margin-left: 12px;
        flex-shrink: 0;
        align-self: flex-start;
    }

    /* Thinking intensity slider */
    .thinking-slider-container {
        position: relative;
        padding: 0px 16px;
        margin: 12px 0;
    }

    .thinking-slider {
        width: 100%;
        height: 4px;
        -webkit-appearance: none;
        appearance: none;
        background: var(--vscode-panel-border);
        outline: none !important;
        border: none;
        cursor: pointer;
        border-radius: 2px;
    }

    .thinking-slider::-webkit-slider-thumb {
        -webkit-appearance: none;
        appearance: none;
        width: 16px;
        height: 16px;
        background: var(--vscode-foreground);
        cursor: pointer;
        border-radius: 50%;
        transition: transform 0.2s ease;
    }

    .thinking-slider::-webkit-slider-thumb:hover {
        transform: scale(1.2);
    }

    .thinking-slider::-moz-range-thumb {
        width: 16px;
        height: 16px;
        background: var(--vscode-foreground);
        cursor: pointer;
        border-radius: 50%;
        border: none;
        transition: transform 0.2s ease;
    }

    .thinking-slider::-moz-range-thumb:hover {
        transform: scale(1.2);
    }

    .slider-labels {
        display: flex;
        justify-content: space-between;
        margin-top: 12px;
        padding: 0 8px;
    }

    .slider-label {
        font-size: 11px;
        color: var(--vscode-descriptionForeground);
        opacity: 0.7;
        transition: all 0.2s ease;
        text-align: center;
        flex: 1;
        cursor: pointer;
        padding: 0 4px;
        white-space: nowrap;
    }

    .slider-label:hover {
        opacity: 1;
        color: var(--vscode-foreground);
    }

    .slider-label.active {
        opacity: 1;
        color: var(--vscode-foreground);
        font-weight: 500;
    }

    .slider-label:first-child {
        text-align: left;
    }

    .slider-label:last-child {
        text-align: right;
    }

    .settings-group {
        padding-bottom: 20px;
        margin-bottom: 40px;
        border-bottom: 1px solid rgba(255, 255, 255, 0.05);
    }

    .settings-group h3 {
        margin: 0 0 12px 0;
        font-size: 13px;
        font-weight: 600;
        color: var(--vscode-foreground);
    }


    /* Thinking intensity modal */
    .thinking-modal-description {
        padding: 0px 20px;
        font-size: 12px;
        color: var(--vscode-descriptionForeground);
        line-height: 1.5;
        text-align: center;
        margin: 20px;
        margin-bottom: 0px;
    }

    .thinking-modal-actions {
        padding-top: 20px;
        text-align: right;
        border-top: 1px solid var(--vscode-widget-border);
    }

    .confirm-btn {
        background-color: var(--vscode-button-background);
        color: var(--vscode-button-foreground);
        border: 1px solid var(--vscode-panel-border);
        padding: 6px 12px;
        border-radius: 4px;
        cursor: pointer;
        font-size: 12px;
        font-weight: 400;
        transition: all 0.2s ease;
        display: inline-flex;
        align-items: center;
        gap: 5px;
    }

    .confirm-btn:hover {
        background-color: var(--vscode-button-background);
        border-color: var(--vscode-focusBorder);
    }

    /* Language selection modal styles */

    /* Settings area container */
    .language-settings-area {
        padding: 16px;
        border-bottom: 1px solid var(--vscode-panel-border);
        background-color: rgba(255, 255, 255, 0.02);
    }

    /* Checkbox container */
    .language-checkbox-wrapper {
        display: flex;
        align-items: center;
        cursor: pointer;
        user-select: none;
        margin-bottom: 8px;
    }

    /* Hide native checkbox */
    .language-checkbox-wrapper input {
        position: absolute;
        opacity: 0;
        cursor: pointer;
        height: 0;
        width: 0;
    }

    /* Custom checkbox style */
    .language-checkmark {
        height: 18px;
        width: 18px;
        background-color: var(--vscode-input-background);
        border: 1px solid var(--vscode-input-border);
        border-radius: 3px;
        margin-right: 10px;
        display: flex;
        justify-content: center;
        align-items: center;
        transition: all 0.2s;
        flex-shrink: 0;
    }

    /* Checkbox checkmark */
    .language-checkmark::after {
        content: "";
        display: none;
        width: 5px;
        height: 9px;
        border: solid var(--vscode-foreground);
        border-width: 0 2px 2px 0;
        transform: rotate(45deg);
        margin-bottom: 2px;
    }

    /* Checked state */
    .language-checkbox-wrapper input:checked ~ .language-checkmark {
        background-color: var(--vscode-focusBorder);
        border-color: var(--vscode-focusBorder);
    }

    .language-checkbox-wrapper input:checked ~ .language-checkmark::after {
        display: block;
        border-color: white;
    }

    /* Hover effect */
    .language-checkbox-wrapper:hover .language-checkmark {
        border-color: var(--vscode-focusBorder);
    }

    /* Checkbox text */
    .language-checkbox-text {
        font-size: 13px;
        font-weight: 500;
        color: var(--vscode-foreground);
    }

    /* Description text */
    .language-modal-description {
        font-size: 12px;
        color: var(--vscode-descriptionForeground);
        margin: 0;
        margin-left: 28px;
        line-height: 1.4;
        transition: opacity 0.2s;
    }

    /* Language item title */
    .language-title {
        font-size: 14px;
        font-weight: 500;
        margin-bottom: 4px;
    }

    /* Language item description */
    .language-description {
        font-size: 11px;
        color: var(--vscode-descriptionForeground);
        opacity: 0.8;
    }

    /* Modal closing animation */
    .modal-closing {
        animation: modalFadeOut 0.2s ease-out forwards;
    }

    @keyframes modalFadeOut {
        from {
            opacity: 1;
            transform: scale(1);
        }
        to {
            opacity: 0;
            transform: scale(0.95);
        }
    }

    /* Slash commands modal */
    .slash-commands-info {
        padding: 12px 16px;
        background-color: rgba(255, 149, 0, 0.1);
        border: 1px solid rgba(255, 149, 0, 0.2);
        border-radius: 4px;
        margin-bottom: 16px;
    }

    .slash-commands-info p {
        margin: 0;
        font-size: 11px;
        color: var(--vscode-descriptionForeground);
        text-align: center;
        opacity: 0.9;
    }

    .slash-commands-list {
        display: grid;
        gap: 8px;
        max-height: 400px;
        overflow-y: auto;
    }

    .slash-command-item {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 12px 16px;
        border-radius: 6px;
        cursor: pointer;
        transition: all 0.2s ease;
        border: 1px solid transparent;
    }

    .slash-command-item:hover {
        background-color: var(--vscode-list-hoverBackground);
        border-color: var(--vscode-focusBorder);
    }

    .slash-command-icon {
        font-size: 18px;
        min-width: 24px;
        text-align: center;
    }

    .slash-command-content {
        flex: 1;
    }

    .slash-command-title {
        font-size: 13px;
        font-weight: 600;
        color: var(--vscode-foreground);
        margin-bottom: 2px;
    }

    .slash-command-description {
        font-size: 11px;
        color: var(--vscode-descriptionForeground);
        opacity: 0.8;
    }

    /* Custom command input */
    .custom-command-item {
        cursor: default;
    }

    .custom-command-input-container {
        display: flex;
        align-items: center;
        gap: 2px;
        margin-top: 4px;
    }

    .command-prefix {
        font-size: 12px;
        color: var(--vscode-foreground);
        font-weight: 500;
    }

    .custom-command-input {
        background-color: var(--vscode-input-background);
        border: 1px solid var(--vscode-input-border);
        color: var(--vscode-input-foreground);
        padding: 2px 6px;
        border-radius: 3px;
        font-size: 11px;
        outline: none;
        min-width: 120px;
        font-family: var(--vscode-editor-font-family);
    }

    .custom-command-input:focus {
        border-color: var(--vscode-focusBorder);
        box-shadow: 0 0 0 1px var(--vscode-focusBorder);
    }

    .custom-command-input::placeholder {
        color: var(--vscode-input-placeholderForeground);
        opacity: 0.7;
    }

    .status {
        padding: 8px 12px;
        background: linear-gradient(135deg, #1e1e1e 0%, #2d2d2d 100%);
        color: #e1e1e1;
        font-size: 12px;
        border-top: 1px solid var(--vscode-panel-border);
        display: flex;
        align-items: center;
        gap: 8px;
        font-weight: 500;
    }

    .status-indicator {
        width: 8px;
        height: 8px;
        border-radius: 50%;
        flex-shrink: 0;
    }

    .status.ready .status-indicator {
        background-color: #00d26a;
        box-shadow: 0 0 6px rgba(0, 210, 106, 0.5);
    }

    .status.processing .status-indicator {
        background-color: #ff9500;
        box-shadow: 0 0 6px rgba(255, 149, 0, 0.5);
        animation: pulse 1.5s ease-in-out infinite;
    }

    .status.error .status-indicator {
        background-color: #ff453a;
        box-shadow: 0 0 6px rgba(255, 69, 58, 0.5);
    }

    /* Plan Mode status light: purple solid dot + pulse breathing animation (same effect as Processing, just different color) */
    .status.planning .status-indicator {
        background-color: #B794F4;
        box-shadow: 0 0 6px rgba(183, 148, 244, 0.5);
        animation: purplePulse 1.5s ease-in-out infinite;
    }

    /* Purple pulse breathing animation */
    @keyframes purplePulse {
        0%, 100% {
            opacity: 1;
            transform: scale(1);
            box-shadow: 0 0 6px rgba(183, 148, 244, 0.5);
        }
        50% {
            opacity: 0.85;
            transform: scale(1.15);
            box-shadow: 0 0 12px rgba(183, 148, 244, 0.8);
        }
    }

    .status-text {
        flex: 1;
    }

    pre {
        white-space: pre-wrap;
        word-wrap: break-word;
        margin: 0;
    }

    .session-badge {
        margin-left: 16px;
        background-color: var(--vscode-badge-background);
        color: var(--vscode-badge-foreground);
        padding: 4px 8px;
        border-radius: 12px;
        font-size: 11px;
        font-weight: 500;
        display: flex;
        align-items: center;
        gap: 4px;
        transition: background-color 0.2s, transform 0.1s;
    }

    .session-badge:hover {
        background-color: var(--vscode-button-hoverBackground);
        transform: scale(1.02);
    }

    .session-icon {
        font-size: 10px;
    }

    .session-label {
        opacity: 0.8;
        font-size: 10px;
    }

    .session-status {
        font-size: 12px;
        color: var(--vscode-descriptionForeground);
        padding: 2px 6px;
        border-radius: 4px;
        background-color: var(--vscode-badge-background);
        border: 1px solid var(--vscode-panel-border);
    }

    .session-status.active {
        color: var(--vscode-terminal-ansiGreen);
        background-color: rgba(0, 210, 106, 0.1);
        border-color: var(--vscode-terminal-ansiGreen);
    }

    /* Markdown content styles */
    .message h1, .message h2, .message h3, .message h4 {
        margin: 0.8em 0 0.4em 0;
        font-weight: 600;
        line-height: 1.3;
    }

    .message h1 {
        font-size: 1.5em;
        border-bottom: 2px solid var(--vscode-panel-border);
        padding-bottom: 0.3em;
    }

    .message h2 {
        font-size: 1.3em;
        border-bottom: 1px solid var(--vscode-panel-border);
        padding-bottom: 0.2em;
    }

    .message h3 {
        font-size: 1.1em;
    }

    .message h4 {
        font-size: 1.05em;
    }

    .message strong {
        font-weight: 600;
        color: var(--vscode-terminal-ansiBrightWhite);
    }

    .message em {
        font-style: italic;
    }

    .message ul, .message ol {
        margin: 0.6em 0;
        padding-left: 1.5em;
    }

    .message li {
        margin: 0.3em 0;
        line-height: 1.4;
    }

    .message ul li {
        list-style-type: disc;
    }

    .message ol li {
        list-style-type: decimal;
    }

    .message p {
        margin: 0.5em 0;
        line-height: 1.6;
    }

    .message p:first-child {
        margin-top: 0;
    }

    .message p:last-child {
        margin-bottom: 0;
    }

    .message br {
        line-height: 1.2;
    }

    .restore-container {
        display: flex;
        justify-content: space-between;
        align-items: center;
        margin-bottom: 10px
    }

    .restore-btn {
        background-color: var(--vscode-button-background);
        color: var(--vscode-button-foreground);
        border: none;
        padding: 4px 10px;
        border-radius: 4px;
        cursor: pointer;
        font-size: 12px;
        font-weight: 500;
    }

    .restore-btn.dark {
        background-color: #2d2d30;
        color: #999999;
    }

    .restore-btn:hover {
        background-color: var(--vscode-button-hoverBackground);
    }

    .restore-btn.dark:hover {
        background-color: #3e3e42;
    }

    .restore-date {
        font-size: 10px;
        color: var(--vscode-descriptionForeground);
        opacity: 0.8;
    }

    /* Transient line while a checkpoint restore runs */
    .restore-progress {
        font-size: 12px;
        font-style: italic;
        color: var(--vscode-descriptionForeground);
        padding: 2px 4px 10px;
    }

    /* One card per restore result: title, counts, Undo button */
    .restore-card {
        display: flex;
        align-items: center;
        gap: 10px;
        margin-bottom: 10px;
        padding: 8px 12px;
        background-color: var(--vscode-panel-background);
        border: 1px solid rgba(128, 128, 128, 0.2);
        border-left: 3px solid #66BB6A;
        border-radius: 6px;
        font-size: 12px;
    }

    .restore-card.undo {
        border-left-color: var(--vscode-textLink-foreground, #3794ff);
    }

    .restore-card-icon {
        font-size: 15px;
        line-height: 1;
        color: var(--vscode-descriptionForeground);
        flex-shrink: 0;
    }

    .restore-card-body {
        flex: 1;
        min-width: 0;
    }

    .restore-card-title {
        color: var(--vscode-foreground);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    .restore-card-meta {
        margin-top: 2px;
        font-size: 11px;
        color: var(--vscode-descriptionForeground);
    }

    .restore-card .restore-btn {
        flex-shrink: 0;
    }

    .conversation-history {
        position: absolute;
        top: 60px;
        left: 0;
        right: 0;
        bottom: 60px;
        background-color: var(--vscode-editor-background);
        border: 1px solid var(--vscode-widget-border);
        z-index: 1000;
    }

    .conversation-header {
        display: flex;
        justify-content: space-between;
        align-items: center;
        padding: 12px 16px;
        border-bottom: 1px solid var(--vscode-widget-border);
    }

    .conversation-header h3 {
        margin: 0;
        font-size: 16px;
    }

    .conversation-list {
        padding: 8px;
        overflow-y: auto;
        height: calc(100% - 60px);
    }

    .conversation-item {
        padding: 12px;
        margin: 4px 0;
        border: 1px solid var(--vscode-widget-border);
        border-radius: 6px;
        cursor: pointer;
        background-color: var(--vscode-list-inactiveSelectionBackground);
    }

    .conversation-item:hover {
        background-color: var(--vscode-list-hoverBackground);
    }

    .conversation-title {
        font-weight: 500;
        margin-bottom: 4px;
    }

    .conversation-meta {
        font-size: 12px;
        color: var(--vscode-descriptionForeground);
        margin-bottom: 4px;
    }

    .conversation-preview {
        font-size: 11px;
        color: var(--vscode-descriptionForeground);
        opacity: 0.8;
    }

    /* Tool loading animation */
    .tool-loading {
        padding: 16px 12px;
        display: flex;
        align-items: center;
        gap: 12px;
        background-color: var(--vscode-panel-background);
        border-top: 1px solid var(--vscode-panel-border);
    }

    .loading-spinner {
        display: flex;
        gap: 4px;
    }

    .loading-ball {
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background-color: var(--vscode-button-background);
        animation: bounce 1.4s ease-in-out infinite both;
    }

    .loading-ball:nth-child(1) { animation-delay: -0.32s; }
    .loading-ball:nth-child(2) { animation-delay: -0.16s; }
    .loading-ball:nth-child(3) { animation-delay: 0s; }

    @keyframes bounce {
        0%, 80%, 100% {
            transform: scale(0.6);
            opacity: 0.5;
        }
        40% {
            transform: scale(1);
            opacity: 1;
        }
    }

    .loading-text {
        font-size: 12px;
        color: var(--vscode-descriptionForeground);
        font-style: italic;
    }

    /* Compacting conversation message styles */
    .compacting-message {
        position: relative;
        overflow: hidden;
        padding: 16px 12px;
        background-color: var(--vscode-panel-background);
        border: 1px solid var(--vscode-panel-border);
        border-radius: 8px;
        margin: 8px 0;
    }

    .compacting-content {
        display: flex;
        align-items: center;
        gap: 10px;
    }

    .compacting-icon {
        font-size: 18px;
    }

    .compacting-text {
        font-size: 13px;
        color: var(--vscode-foreground);
        font-style: italic;
    }

    /* Yellow progress bar animation */
    .compacting-progress-bar {
        position: absolute;
        bottom: 0;
        left: 0;
        right: 0;
        height: 3px;
        background: linear-gradient(90deg, #f5a623, #ffcc00, #f5a623);
        animation: compactingProgress 1.5s ease-in-out infinite;
    }

    @keyframes compactingProgress {
        0% {
            transform: scaleX(0);
            transform-origin: left;
        }
        50% {
            transform: scaleX(1);
            transform-origin: left;
        }
        51% {
            transform: scaleX(1);
            transform-origin: right;
        }
        100% {
            transform: scaleX(0);
            transform-origin: right;
        }
    }

    /* Tool completion indicator */
    .tool-completion {
        padding: 8px 12px;
        display: flex;
        align-items: center;
        gap: 6px;
        background-color: rgba(76, 175, 80, 0.1);
        border-top: 1px solid rgba(76, 175, 80, 0.2);
        font-size: 12px;
    }

    .completion-icon {
        color: #4caf50;
        font-weight: bold;
    }

    .completion-text {
        color: var(--vscode-foreground);
        opacity: 0.8;
    }

    /* Request Stats Styles */
    .request-stats {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-family: 'Consolas', 'Monaco', 'Courier New', monospace;
        font-size: 12px;
        padding: 4px 0;
    }

    .stats-icon {
        font-size: 14px;
        font-style: normal;
    }

    .stats-text {
        display: flex;
        align-items: center;
        gap: 6px;
        color: var(--vscode-descriptionForeground);
    }

    .stats-input,
    .stats-output,
    .stats-total {
        font-weight: 500;
    }

    .stats-separator {
        opacity: 0.6;
    }

    .stats-cost {
        font-weight: 600;
        color: var(--vscode-foreground);
    }

    .stats-duration {
        opacity: 0.7;
    }

    /* Semantic colors - only keep Cost color */
    .stats-cost-value {
        color: var(--vscode-charts-orange);
        font-weight: 700;
    }

    /* Antigravity turns: same figure, Gemini violet (estimated list price) */
    .stats-cost-value.agy {
        color: #b388ff;
    }

    /* Statistics Panel Styles */
    .stats-panel {
        position: fixed;
        top: 0;
        left: 0;
        right: 0;
        bottom: 0;
        background-color: var(--vscode-editor-background);
        z-index: 100;
        display: flex;
        flex-direction: column;
    }

    /* Operation History Panel Styles */
    .operation-history-stats {
        display: flex;
        gap: 24px;
        padding: 16px 20px;
        background-color: var(--vscode-panel-background);
        border-bottom: 1px solid var(--vscode-panel-border);
    }

    .operation-stat-item {
        display: flex;
        align-items: center;
        gap: 8px;
    }

    .stat-label {
        font-size: 12px;
        color: var(--vscode-descriptionForeground);
    }

    .stat-value {
        font-size: 14px;
        font-weight: 600;
        color: var(--vscode-foreground);
    }

    .operation-empty-state {
        text-align: center;
        padding: 40px 20px;
    }

    .operation-history-list {
        padding: 20px;
    }

    .operation-section {
        margin-bottom: 24px;
    }

    .operation-section-title {
        font-size: 13px;
        margin: 0 0 12px 0;
        color: var(--vscode-foreground);
        font-weight: 600;
    }

    .operation-cards {
        display: flex;
        flex-direction: column;
        gap: 8px;
    }

    .operation-card {
        background: var(--vscode-editor-background);
        border: 1px solid var(--vscode-panel-border);
        border-radius: 4px;
        padding: 12px;
        transition: all 0.2s ease;
    }

    .operation-card:hover {
        border-color: var(--vscode-focusBorder);
        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
    }

    .operation-card.undone {
        opacity: 0.6;
    }

    .operation-card-header {
        display: flex;
        justify-content: space-between;
        align-items: center;
        margin-bottom: 8px;
    }

    .operation-info {
        display: flex;
        align-items: center;
        gap: 8px;
    }

    .operation-icon {
        font-size: 16px;
    }

    .operation-name {
        font-weight: 500;
        font-size: 13px;
    }

    .operation-id {
        color: var(--vscode-descriptionForeground);
        font-size: 11px;
    }

    .operation-timestamp {
        font-size: 11px;
        color: var(--vscode-descriptionForeground);
    }

    .operation-card-body {
        margin-bottom: 8px;
    }

    .operation-detail-item {
        font-size: 12px;
        color: var(--vscode-descriptionForeground);
        margin-bottom: 4px;
    }

    .operation-card-footer {
        display: flex;
        gap: 8px;
    }

    .operation-action-btn {
        padding: 4px 12px;
        border: none;
        border-radius: 2px;
        cursor: pointer;
        font-size: 12px;
        display: flex;
        align-items: center;
        gap: 4px;
        transition: all 0.2s ease;
    }

    .operation-action-btn:hover {
        opacity: 0.8;
        transform: translateY(-1px);
    }

    .operation-action-btn.undo {
        background: var(--vscode-button-background);
        color: var(--vscode-button-foreground);
    }

    .operation-action-btn.redo {
        background: var(--vscode-button-background);
        color: var(--vscode-button-foreground);
    }

    .stats-header {
        padding: 14px 20px;
        border-bottom: 1px solid var(--vscode-panel-border);
        background-color: var(--vscode-panel-background);
        display: flex;
        justify-content: space-between;
        align-items: center;
    }

    .stats-header h3 {
        margin: 0;
        font-size: 16px;
        font-weight: 500;
        color: var(--vscode-foreground);
    }

    .stats-tabs {
        display: flex;
        gap: 0;
        padding: 0 20px;
        background-color: var(--vscode-panel-background);
        border-bottom: 1px solid var(--vscode-panel-border);
    }

    .stats-tab {
        background: none;
        border: none;
        border-bottom: 2px solid transparent;
        color: var(--vscode-foreground);
        padding: 10px 20px;
        cursor: pointer;
        font-size: 13px;
        transition: all 0.2s ease;
        opacity: 0.7;
    }

    .stats-tab:hover {
        opacity: 1;
        background-color: var(--vscode-list-hoverBackground);
    }

    .stats-tab.active {
        opacity: 1;
        border-bottom-color: var(--vscode-focusBorder);
        color: var(--vscode-focusBorder);
    }

    .stats-content {
        flex: 1;
        overflow-y: auto;
        padding: 20px;
    }

    .stats-loading {
        text-align: center;
        padding: 40px;
        color: var(--vscode-descriptionForeground);
    }

    .stats-error {
        text-align: center;
        padding: 40px;
        color: var(--vscode-errorForeground);
    }

    .stats-table-container {
        overflow-x: auto;
    }

    .stats-table {
        width: 100%;
        border-collapse: collapse;
        margin-top: 10px;
        font-family: var(--vscode-editor-font-family);
        font-size: 13px;
    }

    .stats-table th,
    .stats-table td {
        padding: 6px 10px;
        text-align: left;
        border-bottom: 1px solid var(--vscode-panel-border);
    }

    .stats-table th {
        background-color: var(--vscode-panel-background);
        color: var(--vscode-foreground);
        font-weight: 600;
        position: sticky;
        top: 0;
        z-index: 10;
        text-transform: uppercase;
        font-size: 11px;
        letter-spacing: 0.5px;
    }

    .stats-table td {
        color: var(--vscode-foreground);
        font-variant-numeric: tabular-nums;
    }

    /* Right-align numeric columns for all views */
    .stats-table th:nth-child(2),
    .stats-table th:nth-child(3),
    .stats-table th:nth-child(4),
    .stats-table th:nth-child(5),
    .stats-table th:nth-child(6),
    .stats-table th:nth-child(7),
    .stats-table th:nth-child(8),
    .stats-table th:nth-child(9),
    .stats-table th:nth-child(10) {
        text-align: right;
    }
    
    .stats-table td:nth-child(2),
    .stats-table td:nth-child(3),
    .stats-table td:nth-child(4),
    .stats-table td:nth-child(5),
    .stats-table td:nth-child(6),
    .stats-table td:nth-child(7),
    .stats-table td:nth-child(8),
    .stats-table td:nth-child(9),
    .stats-table td:nth-child(10) {
        text-align: right;
        font-family: 'SF Mono', Monaco, 'Cascadia Code', 'Roboto Mono', Consolas, 'Courier New', monospace;
    }
    
    /* For blocks view status column (10th column) */
    .stats-table.blocks-view th:nth-child(10),
    .stats-table.blocks-view td:nth-child(10) {
        text-align: center;
    }
    
    /* For session view last activity column (11th column) */
    .stats-table.session-view th:nth-child(11),
    .stats-table.session-view td:nth-child(11) {
        text-align: left;
        font-family: var(--vscode-editor-font-family);
    }

    .stats-table tr:hover {
        background-color: var(--vscode-list-hoverBackground);
    }

    .stats-totals td {
        border-top: 2px solid var(--vscode-panel-border);
        background-color: var(--vscode-panel-background);
        font-weight: 600;
    }

    .stats-empty {
        text-align: center;
        color: var(--vscode-descriptionForeground);
        padding: 40px !important;
    }

    /* Status column styling for blocks view */
    .stats-table .status-active,
    .stats-table .status-inactive {
        text-align: center;
    }

    .stats-table .status-active {
        color: var(--vscode-testing-runAction);
        font-weight: 500;
    }

    .stats-table .status-inactive {
        color: var(--vscode-descriptionForeground);
        opacity: 0.7;
    }

    /* Statistics table value colors - semantic color scheme */
    .stats-table-input-value {
        color: var(--vscode-charts-blue);
        font-weight: 600;
    }

    .stats-table-output-value {
        color: var(--vscode-charts-green);
        font-weight: 600;
    }

    .stats-table-cost-value {
        color: var(--vscode-charts-orange);
        font-weight: 700;
    }

    /* MCP template buttons */
    .mcp-template-btn {
        background-color: var(--vscode-button-background);
        color: var(--vscode-button-foreground);
        border: none;
        padding: 4px 10px;
        border-radius: 4px;
        cursor: pointer;
        font-size: 12px;
        font-weight: 500;
        transition: all 0.2s ease;
    }

    .mcp-template-btn:hover {
        background-color: var(--vscode-button-hoverBackground);
    }

    /* Custom slash command item in list */
    .custom-slash-command {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 12px 16px;
        border-radius: 6px;
        cursor: pointer;
        transition: all 0.2s ease;
        border: 1px solid transparent;
    }

    .custom-slash-command:hover {
        background-color: var(--vscode-list-hoverBackground);
        border-color: var(--vscode-focusBorder);
    }

    .manage-btn {
        background-color: transparent;
        color: var(--vscode-button-foreground);
        border: 1px solid var(--vscode-button-border);
        padding: 2px 8px;
        border-radius: 4px;
        cursor: pointer;
        font-size: 11px;
        transition: all 0.2s ease;
    }

    .manage-btn:hover {
        background-color: var(--vscode-button-hoverBackground);
        border-color: var(--vscode-focusBorder);
    }

    /* Antigravity (agy) dual-engine UI */
    .engine-switch {
        display: flex;
        gap: 4px;
        margin: 8px 16px 0;
        padding: 3px;
        border-radius: 8px;
        background: var(--vscode-input-background);
    }

    .engine-tab {
        flex: 1;
        border: 0;
        background: transparent;
        color: var(--vscode-descriptionForeground);
        padding: 6px;
        border-radius: 6px;
        cursor: pointer;
        font-size: 12px;
        font-weight: 500;
        transition: background-color 0.15s ease, color 0.15s ease;
    }

    .engine-tab.on {
        background: var(--vscode-button-background);
        color: var(--vscode-button-foreground);
    }

    #engineTabAgy.on {
        background: #42A5F5;
        color: #ffffff;
    }

    .engine-status {
        font-size: 11px;
        margin: 6px 16px 0;
        color: var(--vscode-descriptionForeground);
    }

    .engine-status a {
        color: #42A5F5;
        cursor: pointer;
        text-decoration: underline;
    }

    .model-group-label {
        font-size: 11px;
        letter-spacing: 0.04em;
        text-transform: uppercase;
        padding: 8px 16px 2px;
        color: var(--vscode-descriptionForeground);
        opacity: 0.7;
    }

    .engine-badge {
        color: #42A5F5;
        margin-right: 2px;
    }

    body.engine-agy .claude-only {
        display: none !important;
    }

    .agy-only {
        display: none;
    }

    body.engine-agy .agy-only {
        display: flex;
    }

    .skills-share-row {
        align-items: center;
        gap: 8px;
        font-size: 12px;
        padding: 8px 12px;
        border-bottom: 1px solid var(--vscode-panel-border);
        cursor: pointer;
    }

    .skills-share-hint {
        margin-left: auto;
        color: #42A5F5;
        font-size: 11px;
    }

    .stats-quota {
        color: #42A5F5;
        font-weight: 600;
    }

    .history-badge-agy {
        display: inline-block;
        font-size: 9px;
        padding: 1px 5px;
        border-radius: 4px;
        background: rgba(66, 165, 245, 0.18);
        color: #42A5F5;
        margin-right: 6px;
        vertical-align: middle;
        font-weight: 600;
    }

    .message.message-denied {
        border-left: 3px solid #EF5350 !important;
    }

    .agy-settings-subsection {
        margin-top: 14px;
        padding-top: 12px;
        border-top: 1px solid var(--vscode-panel-border);
    }
`;
}

// getBodyContent function is now imported from ./getBodyContent

function getScript(): string {
  // Return the UI script from script-loader
  return uiScript;
}

// Export the generated HTML string as default
// Use IIFE to ensure we export a string, not a function
export default (() => {
  const html = generateUIHtml();
  console.log('[UI-V2] Generated HTML length:', html.length);
  return html;
})();