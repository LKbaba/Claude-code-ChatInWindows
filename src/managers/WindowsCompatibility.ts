import * as vscode from 'vscode';
import * as cp from 'child_process';
import * as path from 'path';
import * as fs from 'fs';
import { ApiConfigManager } from './config/ApiConfigManager';

export interface ExecutionEnvironment {
    spawnOptions: cp.SpawnOptions;
    claudeExecutablePath: string | undefined;
}

export class WindowsCompatibility {
    constructor(
        private readonly _npmPrefixPromise: Promise<string | undefined>,
        private readonly _configurationManager: ApiConfigManager
    ) {}

    /**
     * Get CLI command name
     * If custom API is enabled, use configured command name (e.g., xxxxclaude); otherwise use default 'claude'
     */
    private getCliCommand(): string {
        const apiConfig = this._configurationManager.getApiConfig();
        return apiConfig.useCustomAPI ? (apiConfig.cliCommand || 'claude') : 'claude';
    }

    /**
     * Get Bun global bin path
     * Bun installs global packages to ~/.bun/bin/
     */
    private getBunBinPath(): string {
        const homeDir = require('os').homedir();
        return path.join(homeDir, '.bun', 'bin');
    }

    /**
     * Find CLI executable path
     * Search priority: native installer path > npm > Bun (Windows) / Homebrew (Mac)
     */
    private findCliExecutable(cliCommand: string, npmPrefix: string | undefined): string | undefined {
        const searchPaths: string[] = [];
        const homeDir = require('os').homedir();

        // 1. Official installer path (highest priority)
        const localBin = path.join(homeDir, '.local', 'bin');
        searchPaths.push(localBin);

        // 2. Fallback path
        const claudeBin = path.join(homeDir, '.claude', 'bin');
        searchPaths.push(claudeBin);

        if (process.platform === 'darwin') {
            // Mac: Homebrew paths
            searchPaths.push('/opt/homebrew/bin');  // Apple Silicon
            searchPaths.push('/usr/local/bin');     // Intel Mac

            // Mac: nvm paths - dynamically find all installed node versions
            const nvmDir = path.join(homeDir, '.nvm', 'versions', 'node');
            if (fs.existsSync(nvmDir)) {
                try {
                    const versions = fs.readdirSync(nvmDir);
                    for (const version of versions) {
                        searchPaths.push(path.join(nvmDir, version, 'bin'));
                    }
                } catch (e) {
                    // Ignore read errors
                }
            }
        }

        // 3. npm prefix (legacy method, for backward compatibility)
        if (npmPrefix) {
            searchPaths.push(npmPrefix);
        }

        // 4. Bun bin path (for Bun-installed packages, e.g., third-party mirror services)
        const bunBinPath = this.getBunBinPath();
        if (fs.existsSync(bunBinPath)) {
            searchPaths.push(bunBinPath);
        }

        // Search for the executable in all paths
        for (const searchPath of searchPaths) {
            if (process.platform === 'win32') {
                // Windows: check .cmd, .exe, and no extension
                const cmdPath = path.join(searchPath, `${cliCommand}.cmd`);
                const exePath = path.join(searchPath, `${cliCommand}.exe`);
                const noExtPath = path.join(searchPath, cliCommand);

                if (fs.existsSync(cmdPath)) {
                    return cmdPath;
                }
                if (fs.existsSync(exePath)) {
                    return exePath;
                }
                if (fs.existsSync(noExtPath)) {
                    return noExtPath;
                }
            } else {
                // Mac/Linux: only check no extension
                const noExtPath = path.join(searchPath, cliCommand);
                if (fs.existsSync(noExtPath)) {
                    return noExtPath;
                }
            }
        }

        return undefined;
    }

    async getExecutionEnvironment(forTerminal = false): Promise<ExecutionEnvironment> {
        const spawnOptions: cp.SpawnOptions = {
            env: { ...process.env }
        };
        let claudeExecutablePath: string | undefined = 'claude'; // Default

        const platform = process.platform;
        
        // Claude Code v1.0.48+ uses ~/.claude instead of /tmp for shell snapshots
        // Set CLAUDE_HOME to ensure Claude uses the correct directory
        const homeDir = require('os').homedir();
        let claudeHome = path.join(homeDir, '.claude');
        
        // Convert to Unix-style path for Git Bash on Windows
        if (platform === 'win32') {
            claudeHome = claudeHome.replace(/\\/g, '/');
        }
        
        spawnOptions.env!.CLAUDE_HOME = claudeHome;
        
        // On Windows, also set proper temp directory to avoid path issues
        if (platform === 'win32') {
            // Ensure ~/.claude directory exists
            if (!fs.existsSync(claudeHome)) {
                fs.mkdirSync(claudeHome, { recursive: true });
            }
            
            // Set temp directory to /tmp for Git Bash compatibility
            // This avoids Windows path format issues when Claude CLI runs in Git Bash
            spawnOptions.env!.TEMP = '/tmp';
            spawnOptions.env!.TMP = '/tmp';
            spawnOptions.env!.TMPDIR = '/tmp';
            
            const npmPrefix = await this._npmPrefixPromise;
            const cliCommand = this.getCliCommand();

            // Add all possible CLI paths to PATH for terminal commands
            if (forTerminal) {
                let pathAdditions = '';

                // 1. Add native installer path (highest priority)
                const nativeLocalBin = path.join(homeDir, '.local', 'bin');
                if (fs.existsSync(nativeLocalBin)) {
                    pathAdditions = nativeLocalBin;
                }

                // 2. Add fallback native path
                const nativeClaudeBin = path.join(homeDir, '.claude', 'bin');
                if (fs.existsSync(nativeClaudeBin)) {
                    pathAdditions = pathAdditions ? `${pathAdditions}${path.delimiter}${nativeClaudeBin}` : nativeClaudeBin;
                }

                // 3. Add npm path (legacy method)
                if (npmPrefix) {
                    pathAdditions = pathAdditions ? `${pathAdditions}${path.delimiter}${npmPrefix}` : npmPrefix;
                }

                // 4. Add Bun bin path (for Bun-installed packages)
                const bunBinPath = this.getBunBinPath();
                if (fs.existsSync(bunBinPath)) {
                    pathAdditions = pathAdditions ? `${pathAdditions}${path.delimiter}${bunBinPath}` : bunBinPath;
                }

                if (pathAdditions) {
                    spawnOptions.env!.PATH = `${pathAdditions}${path.delimiter}${spawnOptions.env!.PATH}`;
                }
                spawnOptions.shell = true;
            } else {
                // For direct spawn, search for executable in multiple locations
                const executablePath = this.findCliExecutable(cliCommand, npmPrefix);
                if (executablePath) {
                    claudeExecutablePath = executablePath;
                } else {
                    // Log searched paths for debugging
                    const nativeLocalBin = path.join(homeDir, '.local', 'bin');
                    const nativeClaudeBin = path.join(homeDir, '.claude', 'bin');
                    const searchedPaths = [nativeLocalBin, nativeClaudeBin, npmPrefix, this.getBunBinPath()].filter(Boolean);
                    console.error(`${cliCommand} not found in paths: ${searchedPaths.join(', ')}`);
                    return { spawnOptions, claudeExecutablePath: undefined };
                }
            }

            // Both scenarios need the Posix shell
            const windowsConfig = this._configurationManager.getWindowsConfig();
            const gitBashPath = windowsConfig.gitBashPath;
            if (gitBashPath && fs.existsSync(gitBashPath)) {
                spawnOptions.shell = true;
                spawnOptions.env!.SHELL = gitBashPath;
            } else if (gitBashPath) {
                // Only log warning if path is configured but not found
                console.warn(`Git Bash path configured but not found at: ${gitBashPath}`);
            }
            // If no Git Bash path configured, Claude will use the default shell
        } else if (platform === 'darwin') {
            // Mac: Find CLI path and set PATH to ensure node is available
            const npmPrefix = await this._npmPrefixPromise;
            const cliCommand = this.getCliCommand();

            // Mac always needs PATH setup (Claude CLI is a node script, requires node in PATH)
            let pathAdditions = '';

            // 1. Add official installer path (highest priority)
            const localBin = path.join(homeDir, '.local', 'bin');
            if (fs.existsSync(localBin)) {
                pathAdditions = localBin;
            }

            // 2. Add fallback path
            const claudeBin = path.join(homeDir, '.claude', 'bin');
            if (fs.existsSync(claudeBin)) {
                pathAdditions = pathAdditions ? `${pathAdditions}${path.delimiter}${claudeBin}` : claudeBin;
            }

            // 3. Add Homebrew paths
            const homebrewPaths = ['/opt/homebrew/bin', '/usr/local/bin'];
            for (const hbPath of homebrewPaths) {
                if (fs.existsSync(hbPath)) {
                    pathAdditions = pathAdditions ? `${pathAdditions}${path.delimiter}${hbPath}` : hbPath;
                }
            }

            // 4. Add nvm paths (critical: node scripts need node in PATH)
            const nvmDir = path.join(homeDir, '.nvm', 'versions', 'node');
            if (fs.existsSync(nvmDir)) {
                try {
                    const versions = fs.readdirSync(nvmDir);
                    for (const version of versions) {
                        const nvmBinPath = path.join(nvmDir, version, 'bin');
                        if (fs.existsSync(nvmBinPath)) {
                            pathAdditions = pathAdditions ? `${pathAdditions}${path.delimiter}${nvmBinPath}` : nvmBinPath;
                        }
                    }
                } catch (e) {
                    // Ignore read errors
                }
            }

            // 5. Add npm path
            if (npmPrefix) {
                pathAdditions = pathAdditions ? `${pathAdditions}${path.delimiter}${npmPrefix}` : npmPrefix;
            }

            if (pathAdditions) {
                spawnOptions.env!.PATH = `${pathAdditions}${path.delimiter}${spawnOptions.env!.PATH}`;
            }

            if (forTerminal) {
                spawnOptions.shell = true;
            } else {
                // For direct spawn, search for executable
                const executablePath = this.findCliExecutable(cliCommand, npmPrefix);
                if (executablePath) {
                    claudeExecutablePath = executablePath;
                } else {
                    // Fallback: if not found, use default 'claude' (relies on PATH)
                    console.warn(`Claude CLI not found in standard paths, falling back to 'claude'`);
                }
            }
            // Mac: Don't use shell in non-terminal mode to avoid special characters being parsed by shell
            // This is important for --append-system-prompt and other arguments containing newlines
            if (!forTerminal) {
                spawnOptions.shell = false;
            }
        }

        // Windows must use shell (Git Bash) to execute .cmd files
        // Mac non-terminal mode doesn't use shell, can directly execute binary files
        if (platform === 'win32' && !spawnOptions.shell) {
            spawnOptions.shell = true;
        }

        return { spawnOptions, claudeExecutablePath };
    }

    fixWindowsPath(cwd: string, spawnOptions: cp.SpawnOptions): string {
        // Fix Windows path issue when using Git Bash
        if (process.platform === 'win32' && spawnOptions.shell) {
            // Convert Windows paths to Unix-style for Git Bash
            return cwd.replace(/\\/g, '/');
        }
        return cwd;
    }

    /**
     * Environment banner prepended to the first message of a conversation.
     * Claude Code gets the short form (its own system prompt already covers headless
     * constraints via --append-system-prompt). The Antigravity CLI has no equivalent
     * flag, so the agy variant also carries the shell facts verified on agy 1.5.25:
     * run_command executes in Windows PowerShell 5.1 (not Git Bash), and each reply
     * is a fresh CLI process.
     */
    getEnvironmentInfo(engine: 'claude' | 'agy' = 'claude'): string {
        const osRelease = require('os').release();
        const shell = process.env.SHELL || 'default';

        if (engine === 'agy') {
            const headless = 'Each reply runs in a fresh CLI process that exits when the reply ends: background processes, timers, watchers and scheduled tasks do not survive between replies, so finish work within one reply or persist progress to files. Project rules in AGENTS.md / GEMINI.md apply.';
            const timeoutHint = ' Always set NotificationTimeoutSeconds on non-daemon run_command calls (30-60s for quick/SSH commands, 120-300s for builds/tests) and use < /dev/null + timeout on non-interactive remote commands so nothing hangs on stdin EOF.';
            if (process.platform === 'win32') {
                const gitBash = this.findGitBashPath();
                const bashHint = gitBash
                    ? ` NEVER pass inline quotes, backslashes, or multiline heredocs to bash.exe -lc or ssh from PowerShell 5.1 (it strips quotes and causes hangs on stdin EOF); instead write a standalone .sh file with write_file and execute & "${gitBash}" path/to/script.sh.`
                    : ' NEVER pass inline quotes, backslashes, or multiline heredocs to external .exe binaries from PowerShell 5.1 (it strips quotes and causes hangs on stdin EOF); write a standalone script file instead.';
                return `[SYSTEM INFO: You are running on Windows ${osRelease} inside the Claude Code ChatUI extension for VS Code, driven through the headless Antigravity CLI (agy). run_command executes in Windows PowerShell 5.1, NOT Bash: chain commands with ";", read variables as $env:NAME, and quote paths containing spaces.${bashHint}${timeoutHint} Use Windows paths; the file system is case-insensitive. ${headless}]\n\n`;
            } else if (process.platform === 'darwin') {
                return `[SYSTEM INFO: You are running on macOS ${osRelease} inside the Claude Code ChatUI extension for VS Code, driven through the headless Antigravity CLI (agy). run_command executes in the login shell (${shell}). Use Unix-style paths and commands.${timeoutHint} ${headless}]\n\n`;
            }
            return `[SYSTEM INFO: You are running inside the Claude Code ChatUI extension for VS Code, driven through the headless Antigravity CLI (agy).${timeoutHint} ${headless}]\n\n`;
        }

        if (process.platform === 'win32') {
            return `[SYSTEM INFO: You are running on Windows ${osRelease}. Shell: Git Bash. Use Windows-compatible commands and paths. File system is case-insensitive.]\n\n`;
        } else if (process.platform === 'darwin') {
            return `[SYSTEM INFO: You are running on macOS ${osRelease}. Shell: ${shell}. Use Unix-style paths and commands.]\n\n`;
        }
        return '';
    }

    /**
     * Git Bash location for the agy environment banner and AGENTS.md rules:
     * the configured `windows.gitBashPath` if it exists, otherwise the default Git for Windows path.
     */
    public findGitBashPath(): string | undefined {
        const configured = vscode.workspace.getConfiguration('claudeCodeChatUI').get<string>('windows.gitBashPath');
        if (configured && fs.existsSync(configured)) {
            return configured;
        }
        const fallback = 'C:\\Program Files\\Git\\bin\\bash.exe';
        return fs.existsSync(fallback) ? fallback : undefined;
    }

    async createTerminal(
        name: string,
        _forModel = false
    ): Promise<vscode.Terminal> {
        const { spawnOptions } = await this.getExecutionEnvironment(true);
        const terminalOptions: vscode.TerminalOptions = {
            name: name,
            env: spawnOptions.env
        };
        
        // On Windows, use Git Bash for slash commands to avoid PowerShell issues
        if (process.platform === 'win32') {
            const config = vscode.workspace.getConfiguration('claudeCodeChatUI');
            const gitBashPath = config.get<string>('windows.gitBashPath');
            
            // Check if Git Bash path is configured and exists
            if (gitBashPath && fs.existsSync(gitBashPath)) {
                terminalOptions.shellPath = gitBashPath;
                // Add shell args to ensure proper bash behavior
                terminalOptions.shellArgs = ['--login', '-i'];
            }
        }
        
        return vscode.window.createTerminal(terminalOptions);
    }

    getTerminalCommand(
        command: string,
        sessionId?: string
    ): string {
        let fullCommand = command;
        if (sessionId) {
            fullCommand = `${command} --session ${sessionId}`;
        }

        // Use configured CLI command name (supports mirror service custom commands like xxxxclaude)
        const cliCommand = this.getCliCommand();
        return `${cliCommand} ${fullCommand}`;
    }

    getLoginCommand(): string {
        // Use configured CLI command name (supports mirror service custom commands like xxxxclaude)
        return this.getCliCommand();
    }

    providePlatformSpecificError(error: any): string {
        let errorMessage = error.message;

        if (process.platform === 'win32') {
            if (error.message.includes('ENOENT') || error.message.includes('not found')) {
                // Updated error message with recommended installation methods
                errorMessage = `Failed to start Claude. Please ensure:\n` +
                    `1. Claude Code is installed:\n` +
                    `   • Recommended: irm https://claude.ai/install.ps1 | iex\n` +
                    `   • Or WinGet: winget install Anthropic.ClaudeCode\n` +
                    `   • Or npm (deprecated): npm install -g @anthropic-ai/claude-code\n` +
                    `2. Git Bash is installed and configured in settings\n` +
                    `3. Run 'claude' in terminal to complete login\n\n` +
                    `Original error: ${error.message}`;
            } else if (error.message.includes('npm')) {
                // npm error is optional now, not required
                errorMessage = `npm configuration error. This can be ignored if using native installer.\n` +
                    `If you need npm installation, ensure Node.js and npm are properly installed.\n\n` +
                    `Original error: ${error.message}`;
            } else if (error.message.includes('Git Bash') || error.message.includes('bash.exe')) {
                errorMessage = `Git Bash not found. Please install Git for Windows and configure bash.exe path in settings.\n\n` +
                    `Original error: ${error.message}`;
            }
        }

        if (process.platform === 'darwin') {
            if (error.message.includes('ENOENT') || error.message.includes('not found')) {
                errorMessage = `Failed to start Claude. Please ensure Claude Code is installed:\n` +
                    `  • Recommended: curl -fsSL https://claude.ai/install.sh | bash\n` +
                    `  • Or Homebrew: brew install --cask claude-code\n\n` +
                    `Original error: ${error.message}`;
            }
        }

        return errorMessage;
    }

    async killProcess(pid: number): Promise<void>;
    async killProcess(processToKill: cp.ChildProcess): Promise<void>;
    async killProcess(processOrPid: cp.ChildProcess | number): Promise<void> {
        const pid = typeof processOrPid === 'number' ? processOrPid : processOrPid.pid;
        const processToKill = typeof processOrPid === 'number' ? null : processOrPid;
        
        // Platform-specific termination
        if (process.platform === 'win32' && pid) {
            // On Windows, use taskkill to ensure all child processes are terminated
            // Wrap in Promise so callers can properly await completion
            await new Promise<void>((resolve) => {
                try {
                    // /T flag terminates child processes, /F forces termination
                    cp.exec(`taskkill /pid ${pid} /t /f`, (error) => {
                        if (error) {
                            console.error('Failed to kill process with taskkill:', error);
                        }
                        resolve(); // Always resolve - process may already be dead
                    });
                } catch (error) {
                    console.error('Error executing taskkill:', error);
                    // Fallback to Node.js kill
                    if (processToKill) {
                        processToKill.kill();
                    }
                    resolve();
                }
            });
        } else {
            // On Unix-like systems, use standard signals
            if (processToKill) {
                processToKill.kill('SIGTERM');
                
                // Force kill after 2 seconds if still running
                setTimeout(() => {
                    if (processToKill && !processToKill.killed) {
                        // DEBUG: console.log('Force killing Claude process...');
                        processToKill.kill('SIGKILL');
                    }
                }, 2000);
            } else if (pid) {
                // If we only have a PID, use process.kill
                try {
                    process.kill(pid, 'SIGTERM');
                    setTimeout(() => {
                        try {
                            process.kill(pid, 'SIGKILL');
                        } catch (error) {
                            // Process may have already terminated
                        }
                    }, 2000);
                } catch (error) {
                    console.error('Error killing process:', error);
                }
            }
        }
    }
}