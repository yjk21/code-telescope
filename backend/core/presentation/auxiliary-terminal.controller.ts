import * as vscode from "vscode";
import { registerAndSubscribeCmd } from "../../utils/commands";

export const auxiliaryTerminalCommandIds = {
  showFromMain: "code-telescope.auxiliaryTerminal.showFromMain",
  showTerminal: "code-telescope.auxiliaryTerminal.show",
  returnToMain: "code-telescope.auxiliaryTerminal.returnToMain",
} as const;

const TERMINAL_NAME = "Code Telescope Terminal";

export type AuxiliaryTerminalHost = {
  ensureAuxiliaryWindow: () => Promise<void>;
  focusMainWindow: () => Promise<void>;
};

/**
 * Switches between the finder webview and a reusable terminal editor in the
 * same auxiliary editor group.
 */
export class AuxiliaryTerminalController implements vscode.Disposable {
  private terminal: vscode.Terminal | undefined;
  private readonly closeTerminalSubscription: vscode.Disposable;

  constructor(private readonly host: AuxiliaryTerminalHost) {
    this.closeTerminalSubscription = vscode.window.onDidCloseTerminal((terminal) => {
      if (terminal === this.terminal) {
        this.terminal = undefined;
      }
    });
  }

  /** Focuses the owned auxiliary window before switching it to the terminal. */
  async showFromMain(): Promise<void> {
    await this.host.ensureAuxiliaryWindow();
    this.showTerminal();
  }

  showTerminal(): void {
    if (!this.terminal) {
      this.terminal = vscode.window.createTerminal({
        name: TERMINAL_NAME,
        location: {
          viewColumn: vscode.ViewColumn.Active,
          preserveFocus: false,
        },
        // Do not make an otherwise empty auxiliary window reopen on reload.
        isTransient: true,
      });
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
