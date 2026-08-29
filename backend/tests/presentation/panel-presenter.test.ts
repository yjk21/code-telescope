import { beforeEach, describe, expect, it, vi } from "vitest";
import * as vscode from "vscode";
import {
  getPanelPresentationMode,
  PanelPresenter,
  shouldFullscreenAuxiliaryWindow,
} from "../../core/presentation/panel-presenter";
import { execCmd } from "../../utils/commands";
import { getConfigurationSection } from "../../utils/configuration";

vi.mock("@backend/utils/configuration", () => ({
  getConfigurationSection: vi.fn(),
}));

vi.mock("@backend/utils/commands", () => ({
  execCmd: vi.fn().mockResolvedValue(undefined),
}));

describe("PanelPresenter", () => {
  beforeEach(() => {
    vi.useRealTimers();
    vi.mocked(getConfigurationSection).mockImplementation((_section, defaultValue) => defaultValue);
  });

  it("defaults to the existing editor presentation", () => {
    expect(getPanelPresentationMode()).toBe("editor");
    expect(getConfigurationSection).toHaveBeenCalledWith("codeTelescope.layout.presentation", "editor");
  });

  it("returns the configured new-window presentation", () => {
    vi.mocked(getConfigurationSection).mockReturnValue("newWindow");
    expect(getPanelPresentationMode()).toBe("newWindow");
  });

  it("leaves auxiliary fullscreen disabled by default", () => {
    expect(shouldFullscreenAuxiliaryWindow()).toBe(false);
    expect(getConfigurationSection).toHaveBeenCalledWith("codeTelescope.layout.auxiliaryWindowFullscreen", false);
  });

  it("moves a newly created panel into an auxiliary window", async () => {
    await new PanelPresenter().moveActivePanelToNewWindow();
    expect(execCmd).toHaveBeenCalledExactlyOnceWith("workbench.action.moveEditorToNewWindow");
  });

  it("enters fullscreen after creating the auxiliary window when enabled", async () => {
    vi.mocked(getConfigurationSection).mockImplementation((section, defaultValue) =>
      section === "codeTelescope.layout.auxiliaryWindowFullscreen" ? true : defaultValue,
    );

    await new PanelPresenter().moveActivePanelToNewWindow();

    expect(execCmd).toHaveBeenNthCalledWith(1, "workbench.action.moveEditorToNewWindow");
    expect(execCmd).toHaveBeenNthCalledWith(2, "workbench.action.toggleFullScreen");
  });

  it("focuses the next auxiliary window through the window picker", async () => {
    vi.useFakeTimers();
    const presenter = new PanelPresenter();

    const focusing = presenter.focusNewWindow();
    expect(execCmd).toHaveBeenCalledExactlyOnceWith("workbench.action.switchWindow");

    await vi.advanceTimersByTimeAsync(50);
    await focusing;

    expect(execCmd).toHaveBeenNthCalledWith(2, "workbench.action.acceptSelectedQuickOpenItem");
  });

  it("returns focus to the main window", async () => {
    await new PanelPresenter().focusMainWindow();
    expect(execCmd).toHaveBeenCalledExactlyOnceWith("workbench.action.switchToMainWindow");
  });

  it("reveals editor-mode panels in the active group", () => {
    const panel = { reveal: vi.fn() } as unknown as vscode.WebviewPanel;
    new PanelPresenter().revealInCurrentEditor(panel);
    expect(panel.reveal).toHaveBeenCalledWith(vscode.ViewColumn.Active, false);
  });
});
