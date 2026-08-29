import { beforeEach, describe, expect, it, vi } from "vitest";
import * as vscode from "vscode";
import { FuzzyFinderPanelController } from "../../core/presentation/fuzzy-panel.controller";
import { getPanelPresentationMode } from "../../core/presentation/panel-presenter";
import { WebviewController } from "../../core/presentation/webview.controller";
import { FuzzyFinderAdapterRegistry } from "../../core/registry/fuzzy-provider.registry";
import { Globals } from "../../globals";

const presenter = vi.hoisted(() => ({
  moveActivePanelToNewWindow: vi.fn(),
  focusNewWindow: vi.fn(),
  focusMainWindow: vi.fn(),
  revealInCurrentEditor: vi.fn(),
}));

const provider = vi.hoisted(() => ({
  fuzzyAdapterType: "workspace.files" as const,
  querySelectableOptions: vi.fn(),
  getPreviewData: vi.fn(),
  onSelect: vi.fn(),
  onPanelClose: vi.fn(),
}));

const textProvider = vi.hoisted(() => ({
  fuzzyAdapterType: "workspace.text" as const,
  querySelectableOptions: vi.fn(),
  getPreviewData: vi.fn(),
  onSelect: vi.fn(),
  onPanelClose: vi.fn(),
}));

vi.mock("@backend/core/presentation/panel-presenter", () => ({
  getPanelPresentationMode: vi.fn(),
  PanelPresenter: class {
    moveActivePanelToNewWindow = presenter.moveActivePanelToNewWindow;
    focusNewWindow = presenter.focusNewWindow;
    focusMainWindow = presenter.focusMainWindow;
    revealInCurrentEditor = presenter.revealInCurrentEditor;
  },
}));

vi.mock("@backend/core/presentation/webview.controller", () => ({
  WebviewController: {
    receiveMessage: vi.fn(),
    resolveProviderWebviewHtml: vi.fn().mockResolvedValue("<html></html>"),
  },
}));

vi.mock("@backend/core/registry/fuzzy-provider.registry", () => ({
  FuzzyFinderAdapterRegistry: {
    instance: {
      getAdapter: vi.fn(() => provider),
    },
  },
}));

vi.mock("@backend/core/registry/webview-handler.registry", () => ({
  WebviewMessageHandlerRegistry: {
    instance: {
      getAdapter: vi.fn(),
    },
  },
}));

vi.mock("@backend/core/common/pre-context", () => ({
  PreContextManager: {
    instance: {
      captureFromActiveEditor: vi.fn(),
    },
  },
}));

describe("FuzzyFinderPanelController presentation", () => {
  let disposeListener: (() => void) | undefined;
  let panel: vscode.WebviewPanel;
  let panelActive: boolean;

  beforeEach(async () => {
    if (FuzzyFinderPanelController.instance) {
      await FuzzyFinderPanelController.instance.dispose();
    }

    disposeListener = undefined;
    panelActive = false;
    panel = {
      webview: { html: "" },
      get active() {
        return panelActive;
      },
      reveal: vi.fn(),
      dispose: vi.fn(() => disposeListener?.()),
      onDidDispose: vi.fn((listener: () => void) => {
        disposeListener = listener;
        return { dispose: vi.fn() };
      }),
      title: "",
      iconPath: undefined,
    } as unknown as vscode.WebviewPanel;

    vi.mocked(vscode.window.createWebviewPanel).mockReturnValue(panel);
    vi.mocked(getPanelPresentationMode).mockReturnValue("editor");
    Globals.EXTENSION_URI = { fsPath: "/extension" } as vscode.Uri;
  });

  it("keeps the current editor-group behaviour by default", async () => {
    await FuzzyFinderPanelController.setupProvider("workspace.files");

    expect(vscode.window.createWebviewPanel).toHaveBeenCalledOnce();
    expect(presenter.moveActivePanelToNewWindow).not.toHaveBeenCalled();
    expect(presenter.revealInCurrentEditor).toHaveBeenCalledWith(panel);
  });

  it("moves a new panel before assigning its webview HTML", async () => {
    vi.mocked(getPanelPresentationMode).mockReturnValue("newWindow");

    await FuzzyFinderPanelController.setupProvider("workspace.files");

    expect(presenter.moveActivePanelToNewWindow).toHaveBeenCalledOnce();
    expect(WebviewController.resolveProviderWebviewHtml).toHaveBeenCalledOnce();
    expect(presenter.moveActivePanelToNewWindow.mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(WebviewController.resolveProviderWebviewHtml).mock.invocationCallOrder[0],
    );
  });

  it("reuses and refocuses an existing auxiliary window", async () => {
    vi.mocked(getPanelPresentationMode).mockReturnValue("newWindow");

    await FuzzyFinderPanelController.setupProvider("workspace.files");
    await FuzzyFinderPanelController.setupProvider("workspace.files");

    expect(vscode.window.createWebviewPanel).toHaveBeenCalledOnce();
    expect(presenter.moveActivePanelToNewWindow).toHaveBeenCalledOnce();
    expect(presenter.focusNewWindow).toHaveBeenCalledOnce();
  });

  it("does not switch windows when changing provider inside the active auxiliary window", async () => {
    vi.mocked(getPanelPresentationMode).mockReturnValue("newWindow");

    await FuzzyFinderPanelController.setupProvider("workspace.files");
    panelActive = true;
    await FuzzyFinderPanelController.setupProvider("workspace.files");

    expect(presenter.focusNewWindow).not.toHaveBeenCalled();
  });

  it("does not reload or clean up a repeated live finder", async () => {
    vi.mocked(getPanelPresentationMode).mockReturnValue("newWindow");

    await FuzzyFinderPanelController.setupProvider("workspace.files");
    panelActive = true;
    await FuzzyFinderPanelController.setupProvider("workspace.files");

    expect(WebviewController.resolveProviderWebviewHtml).toHaveBeenCalledOnce();
    expect(provider.onPanelClose).not.toHaveBeenCalled();
    expect(presenter.focusNewWindow).not.toHaveBeenCalled();
  });

  it("cleans up and replaces a different finder inside the active auxiliary window", async () => {
    vi.mocked(getPanelPresentationMode).mockReturnValue("newWindow");
    vi.mocked(FuzzyFinderAdapterRegistry.instance.getAdapter).mockImplementation((providerType) =>
      providerType === "workspace.text" ? textProvider : provider,
    );

    await FuzzyFinderPanelController.setupProvider("workspace.files");
    panelActive = true;
    await FuzzyFinderPanelController.setupProvider("workspace.text");

    expect(provider.onPanelClose).toHaveBeenCalledOnce();
    expect(WebviewController.resolveProviderWebviewHtml).toHaveBeenCalledTimes(2);
    expect(FuzzyFinderPanelController.instance?.provider).toBe(textProvider);
    expect(presenter.focusNewWindow).not.toHaveBeenCalled();
  });

  it("can create an auxiliary anchor without starting a finder", async () => {
    await FuzzyFinderPanelController.ensureAuxiliaryWindow();

    expect(vscode.window.createWebviewPanel).toHaveBeenCalledOnce();
    expect(presenter.moveActivePanelToNewWindow).toHaveBeenCalledOnce();
    expect(WebviewController.resolveProviderWebviewHtml).not.toHaveBeenCalled();
    expect(FuzzyFinderPanelController.instance?.hasLiveProvider).toBe(false);
  });

  it("keeps an auxiliary panel alive when dismissed", async () => {
    vi.mocked(getPanelPresentationMode).mockReturnValue("newWindow");
    await FuzzyFinderPanelController.setupProvider("workspace.files");

    await FuzzyFinderPanelController.instance!.dismiss();

    expect(presenter.focusMainWindow).toHaveBeenCalledOnce();
    expect(panel.dispose).not.toHaveBeenCalled();
    expect(FuzzyFinderPanelController.instance).toBeDefined();
  });

  it("disposes an editor-mode panel when dismissed", async () => {
    await FuzzyFinderPanelController.setupProvider("workspace.files");

    await FuzzyFinderPanelController.instance!.dismiss();

    expect(panel.dispose).toHaveBeenCalledOnce();
    expect(FuzzyFinderPanelController.instance).toBeUndefined();
  });
});
