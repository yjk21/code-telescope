import * as vscode from "vscode";
import { execCmd } from "../../utils/commands";
import { getConfigurationSection } from "../../utils/configuration";

export type PanelPresentationMode = "editor" | "newWindow";

const PRESENTATION_CONFIGURATION = "codeTelescope.layout.presentation";
const AUXILIARY_FULLSCREEN_CONFIGURATION = "codeTelescope.layout.auxiliaryWindowFullscreen";
const WINDOW_PICKER_SETTLE_MS = 50;

export function getPanelPresentationMode(): PanelPresentationMode {
  return getConfigurationSection<PanelPresentationMode>(PRESENTATION_CONFIGURATION, "editor");
}

export function shouldFullscreenAuxiliaryWindow(): boolean {
  return getConfigurationSection<boolean>(AUXILIARY_FULLSCREEN_CONFIGURATION, false);
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Owns the VS Code workbench commands needed to present the fuzzy finder.
 *
 * VS Code does not expose a stable API for targeting an existing auxiliary
 * window by id. The window switcher does include auxiliary windows and selects
 * the next window by default, so accepting that selection lets us cheaply
 * return to the single auxiliary window owned by Code Telescope.
 */
export class PanelPresenter {
  async moveActivePanelToNewWindow(): Promise<void> {
    await execCmd("workbench.action.moveEditorToNewWindow");
    if (shouldFullscreenAuxiliaryWindow()) {
      await execCmd("workbench.action.toggleFullScreen");
    }
  }

  async focusNewWindow(): Promise<void> {
    const switchWindow = execCmd("workbench.action.switchWindow");
    await wait(WINDOW_PICKER_SETTLE_MS);
    await execCmd("workbench.action.acceptSelectedQuickOpenItem");
    await switchWindow;
  }

  async focusMainWindow(): Promise<void> {
    await execCmd("workbench.action.switchToMainWindow");
  }

  revealInCurrentEditor(panel: vscode.WebviewPanel): void {
    panel.reveal(vscode.ViewColumn.Active, false);
  }
}
