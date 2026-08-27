import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as vscode from "vscode";
import { FinderResumeStore } from "../../../core/common/finder-resume.store";
import { PreContextManager } from "../../../core/common/pre-context";
import { FuzzyFinderPanelController } from "../../../core/presentation/fuzzy-panel.controller";
import { ClosePanelHandler } from "../../../core/presentation/handlers/close-panel.handler";
import { Globals } from "../../../globals";
import { execCmd } from "../../../utils/commands";

vi.mock("@backend/core/common/finder-resume.store", () => ({
  FinderResumeStore: {
    instance: {
      update: vi.fn(),
    },
  },
}));

const controller = vi.hoisted(() => ({
  presentationMode: "editor" as "editor" | "newWindow",
  dismiss: vi.fn(),
  provider: {
    fuzzyAdapterType: "workspace.files",
    onPanelClose: vi.fn(),
  },
}));

vi.mock("@backend/core/presentation/fuzzy-panel.controller", () => ({
  FuzzyFinderPanelController: {
    instance: controller,
  },
}));

vi.mock("@backend/core/common/pre-context", () => ({
  PreContextManager: {
    instance: {
      focusOnCapture: vi.fn(),
    },
  },
}));

vi.mock("@backend/utils/commands", () => ({
  execCmd: vi.fn(),
}));

describe("ClosePanelHandler", () => {
  let handler: ClosePanelHandler;
  let webview: vscode.Webview;
  const syncData = {
    query: "src",
    selectedValue: "README.md",
  };
  const expectedSnapshot = {
    providerType: "workspace.files",
    query: "src",
    selectedValue: "README.md",
  };

  beforeEach(() => {
    handler = new ClosePanelHandler();
    webview = {} as vscode.Webview;
    controller.presentationMode = "editor";
    vi.clearAllMocks();
  });

  it("dismisses the editor panel and restores its captured editor", async () => {
    await handler.handle({ type: "closePanel", data: { syncData } }, webview);
    expect(execCmd).toHaveBeenCalledWith(Globals.cmds.focusActiveFile);
    expect(FuzzyFinderPanelController.instance?.dismiss).toHaveBeenCalled();
    expect(PreContextManager.instance.focusOnCapture).toHaveBeenCalled();
    expect(FinderResumeStore.instance.update).toHaveBeenCalledWith(expectedSnapshot);
  });

  it("returns from the auxiliary panel without reopening the capture there", async () => {
    controller.presentationMode = "newWindow";

    await handler.handle({ type: "closePanel", data: { syncData } }, webview);

    expect(FuzzyFinderPanelController.instance?.dismiss).toHaveBeenCalled();
    expect(PreContextManager.instance.focusOnCapture).not.toHaveBeenCalled();
    expect(execCmd).toHaveBeenCalledWith(Globals.cmds.focusActiveFile);
  });

  it("closes active panel and calls onPanelClose", async () => {
    await handler.handle({ type: "closePanel", data: { syncData } }, webview);
    expect(FuzzyFinderPanelController.instance?.provider.onPanelClose).toHaveBeenCalled();
    expect(FinderResumeStore.instance.update).toHaveBeenCalledWith(expectedSnapshot);
  });
});
