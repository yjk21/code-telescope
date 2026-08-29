import { existsSync } from "node:fs";
import path from "node:path";
import * as vscode from "vscode";
import { registerAndSubscribeCmd } from "../../utils/commands";
import { getConfigurationSection } from "../../utils/configuration";
import { PreContextManager } from "../common/pre-context";

export const auxiliaryTerminalCommandIds = {
  showFromMain: "code-telescope.auxiliaryTerminal.showFromMain",
  showTerminal: "code-telescope.auxiliaryTerminal.show",
  returnToMain: "code-telescope.auxiliaryTerminal.returnToMain",
} as const;

const TERMINAL_NAME = "Code Telescope Terminal";
const ON_CREATE_COMMAND_CONFIGURATION = "codeTelescope.auxiliaryTerminal.onCreateCommand";

export type AuxiliaryTerminalHost = {
  ensureAuxiliaryWindow: () => Promise<void>;
  focusMainWindow: () => Promise<void>;
};

export type AuxiliaryTerminalDependencies = {
  resolveCwd: () => vscode.Uri | undefined;
  fileExists: (filePath: string) => boolean;
  getOnCreateCommand: () => string;
};

export function resolveAuxiliaryTerminalCwd(): vscode.Uri | undefined {
  const contextUri =
    vscode.window.activeTextEditor?.document.uri ?? PreContextManager.instance.getContext()?.document.uri;
  const contextualFolder = contextUri ? vscode.workspace.getWorkspaceFolder(contextUri) : undefined;

  if (contextualFolder) return contextualFolder.uri;
  if (vscode.workspace.workspaceFolders?.[0]) return vscode.workspace.workspaceFolders[0].uri;
  if (contextUri?.scheme === "file") return vscode.Uri.file(path.dirname(contextUri.fsPath));

  return undefined;
}

function quoteForPosixShell(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

export function renderTerminalOnCreateCommand(template: string, cwd?: vscode.Uri): string {
  const cwdPath = cwd?.fsPath ?? "";

  return template
    .replaceAll("${cwdBasename}", quoteForPosixShell(path.basename(cwdPath)))
    .replaceAll("${cwd}", quoteForPosixShell(cwdPath));
}

const defaultDependencies: AuxiliaryTerminalDependencies = {
  resolveCwd: resolveAuxiliaryTerminalCwd,
  fileExists: existsSync,
  getOnCreateCommand: () => getConfigurationSection<string>(ON_CREATE_COMMAND_CONFIGURATION, ""),
};

/**
 * Switches between the finder webview and a reusable terminal editor in the
 * same auxiliary editor group.
 */
export class AuxiliaryTerminalController implements vscode.Disposable {
  private terminal: vscode.Terminal | undefined;
  private terminalCwd: string | undefined;
  private readonly closeTerminalSubscription: vscode.Disposable;

  constructor(
    private readonly host: AuxiliaryTerminalHost,
    private readonly dependencies: AuxiliaryTerminalDependencies = defaultDependencies,
  ) {
    this.closeTerminalSubscription = vscode.window.onDidCloseTerminal((terminal) => {
      if (terminal === this.terminal) {
        this.terminal = undefined;
        this.terminalCwd = undefined;
      }
    });
  }

  /** Focuses the owned auxiliary window before switching it to the terminal. */
  async showFromMain(): Promise<void> {
    // Resolve this before focus leaves the source editor for the auxiliary window.
    const cwd = this.dependencies.resolveCwd();
    await this.host.ensureAuxiliaryWindow();
    this.showTerminal(cwd);
  }

  showTerminal(cwd = this.dependencies.resolveCwd()): void {
    const cwdKey = cwd?.toString();
    if (this.terminal && cwdKey !== this.terminalCwd) {
      this.terminal.dispose();
      this.terminal = undefined;
      this.terminalCwd = undefined;
    }

    if (!this.terminal) {
      const terminalOptions: vscode.TerminalOptions = {
        name: TERMINAL_NAME,
        cwd,
        location: {
          viewColumn: vscode.ViewColumn.Active,
          preserveFocus: false,
        },
        // Do not make an otherwise empty auxiliary window reopen on reload.
        isTransient: true,
      };

      if (cwd) {
        const venvActivate = path.join(cwd.fsPath, ".venv", "bin", "activate");
        if (this.dependencies.fileExists(venvActivate)) {
          terminalOptions.env = { VIRTUAL_ENV_ACTIVATE: venvActivate };
        }
      }

      this.terminal = vscode.window.createTerminal(terminalOptions);
      this.terminalCwd = cwdKey;

      const onCreateCommand = this.dependencies.getOnCreateCommand().trim();
      if (onCreateCommand) {
        this.terminal.sendText(renderTerminalOnCreateCommand(onCreateCommand, cwd), true);
      }
    }

    this.terminal.show(false);
  }

  async returnToMain(): Promise<void> {
    if (!this.terminal || vscode.window.activeTerminal !== this.terminal) {
      return;
    }

    await this.host.focusMainWindow();
  }

  dispose(): void {
    this.closeTerminalSubscription.dispose();
    this.terminal?.dispose();
    this.terminal = undefined;
    this.terminalCwd = undefined;
  }
}

export function registerAuxiliaryTerminalCommands(
  controller: AuxiliaryTerminalController,
  ctx: vscode.ExtensionContext,
): void {
  registerAndSubscribeCmd(auxiliaryTerminalCommandIds.showFromMain, () => controller.showFromMain(), ctx);
  registerAndSubscribeCmd(auxiliaryTerminalCommandIds.showTerminal, () => controller.showTerminal(), ctx);
  registerAndSubscribeCmd(auxiliaryTerminalCommandIds.returnToMain, () => controller.returnToMain(), ctx);
}
