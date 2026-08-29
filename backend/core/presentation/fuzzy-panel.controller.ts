import path from "node:path";
import * as vscode from "vscode";
import { IFuzzyFinderProvider } from "../../../shared/abstractions/fuzzy-finder.provider";
import { FuzzyProviderType } from "../../../shared/adapters-namespace";
import { FromWebviewKindMessage } from "../../../shared/extension-webview-protocol";
import { Globals } from "../../globals";
import { getProviderTabTitle } from "../../utils/configuration";
import { joinPath } from "../../utils/files";
import { FinderResumeStore } from "../common/finder-resume.store";
import { PreContextManager } from "../common/pre-context";
import { FuzzyFinderAdapterRegistry } from "../registry/fuzzy-provider.registry";
import { WebviewMessageHandlerRegistry } from "../registry/webview-handler.registry";
import { getPanelPresentationMode, type PanelPresentationMode, PanelPresenter } from "./panel-presenter";
import { WebviewController } from "./webview.controller";

export type ProviderStartOptions = {
  initialQuery?: string;
  initialSelectedValue?: any | undefined;
};

/**
 * Handles communication between backend (extension) and frontend (Webview UI)
 */
export class FuzzyFinderPanelController {
  public readonly wvPanel: vscode.WebviewPanel;
  private static _instance: FuzzyFinderPanelController | undefined;

  private static panelRevealPosition = vscode.ViewColumn.Active;
  private _provider!: IFuzzyFinderProvider;
  private providerLive = false;
  private readonly presenter = new PanelPresenter();

  private constructor(
    _wvPanel: vscode.WebviewPanel,
    public readonly presentationMode: PanelPresentationMode,
  ) {
    console.log("[FuzzyPanel] Creating a new panel instance");
    this.wvPanel = _wvPanel;

    _wvPanel.onDidDispose(() => {
      console.log("[FuzzyPanel] Panel disposed");
      this.providerLive = false;
      FuzzyFinderPanelController._instance = undefined;
    });
  }

  public static get instance() {
    return this._instance;
  }

  public get provider() {
    return this._provider;
  }

  public get hasLiveProvider() {
    return this.providerLive;
  }

  private static createPanel() {
    console.log("[FuzzyPanel] Creating a new WebviewPanel");

    const panel = vscode.window.createWebviewPanel(
      "code-telescope-fuzzy",
      "Code Telescope - Fuzzy Finder",
      {
        viewColumn: this.panelRevealPosition,
        preserveFocus: false,
      },
      {
        retainContextWhenHidden: true,
        enableScripts: true,
        localResourceRoots: [
          joinPath(Globals.EXTENSION_URI, "ui"),
          joinPath(Globals.EXTENSION_URI, "node_modules/material-icon-theme/icons"),
        ],
      },
    );

    return panel;
  }

  /**
   * Shows an existing panel or creates and displays a new one.
   * @returns The active FuzzyPanelController instance.
   */
  private static async createOrShow(
    presentationMode = getPanelPresentationMode(),
  ): Promise<{ instance: FuzzyFinderPanelController; created: boolean }> {
    const existing = FuzzyFinderPanelController._instance;

    if (existing?.presentationMode === presentationMode) {
      console.log("[FuzzyPanel] Reusing existing panel");
      return { instance: existing, created: false };
    }

    if (existing) {
      await existing.dispose();
    }

    const panel = this.createPanel();
    FuzzyFinderPanelController._instance = new FuzzyFinderPanelController(panel, presentationMode);
    const basePath = path.join(Globals.EXTENSION_URI.fsPath, "images");
    const logoPath = path.normalize(`${basePath}/logo-transparent.webp`);
    this._instance!.wvPanel.iconPath = vscode.Uri.file(logoPath);
    FuzzyFinderPanelController._instance.listenWebview();

    if (presentationMode === "newWindow") {
      // Move before assigning provider HTML because VS Code reloads webviews
      // when moving them between the main and auxiliary editor windows.
      await FuzzyFinderPanelController._instance.presenter.moveActivePanelToNewWindow();
    }

    return { instance: FuzzyFinderPanelController._instance, created: true };
  }

  /** Creates the persistent auxiliary anchor, or focuses it when it already exists. */
  public static async ensureAuxiliaryWindow(): Promise<void> {
    const { instance, created } = await this.createOrShow("newWindow");
    if (!created && !instance.wvPanel.active) {
      await instance.presenter.focusNewWindow();
    }
  }

  public static async focusMainWindow(): Promise<void> {
    await new PanelPresenter().focusMainWindow();
  }

  public static async setupProvider(providerType: FuzzyProviderType, startOptions: ProviderStartOptions = {}) {
    PreContextManager.instance.captureFromActiveEditor();
    const { instance, created } = await this.createOrShow();

    const hasExplicitStart = Object.keys(startOptions).length > 0;
    if (instance.hasLiveProvider && instance.provider.fuzzyAdapterType === providerType && !hasExplicitStart) {
      await instance.show(created);
      return;
    }

    this.instance!.wvPanel.title = `Code Telescope - ${getProviderTabTitle(providerType)}`;
    await instance.startProvider(providerType, startOptions);
    await instance.show(created);
  }

  public static async resumeLastSession(): Promise<void> {
    const snapshot = FinderResumeStore.instance.getSnapshot();
    if (!snapshot) {
      await vscode.window.showInformationMessage("No previous finder session to resume yet.");
      return;
    }

    await this.setupProvider(snapshot.providerType, {
      initialQuery: snapshot.query,
      initialSelectedValue: snapshot.selectedValue,
    });
  }

  public async startProvider(providerType: FuzzyProviderType, startOptions?: ProviderStartOptions) {
    const provider = FuzzyFinderAdapterRegistry.instance.getAdapter(providerType);
    if (!provider) {
      this.dispose();
      await vscode.window.showErrorMessage("Failed to start provider: ", providerType);
      return;
    }

    if (this.providerLive) {
      await this._provider.onPanelClose?.();
    }

    this.setFuzzyProvider(provider as IFuzzyFinderProvider);
    this.providerLive = true;
    this.wvPanel.webview.html = await WebviewController.resolveProviderWebviewHtml(
      this.webview,
      this._provider,
      startOptions,
    );
  }

  private async show(created: boolean): Promise<void> {
    if (this.presentationMode === "newWindow") {
      if (!created && !this.wvPanel.active) {
        await this.presenter.focusNewWindow();
        this.presenter.revealInCurrentEditor(this.wvPanel);
      }
      return;
    }

    this.presenter.revealInCurrentEditor(this.wvPanel);
  }

  /**
   * Ends the current search. Auxiliary panels stay alive for fast reuse, while
   * editor-group panels retain the original close-and-dispose behaviour.
   */
  public async dismiss(): Promise<void> {
    if (this.presentationMode === "newWindow") {
      this.providerLive = false;
      await this.presenter.focusMainWindow();
      return;
    }

    await this.dispose();
  }

  /**
   * Assigns the active fuzzy provider, loads HTML, and sends the initial option list.
   * @param provider The provider responsible for options and preview logic.
   */
  private async setFuzzyProvider(provider: IFuzzyFinderProvider) {
    console.log(`[FuzzyPanel] Setting provider of type "${provider.fuzzyAdapterType}"`);
    this._provider = provider;
  }

  public get webview() {
    return this.wvPanel.webview;
  }

  public get webviewPanel() {
    return this.wvPanel;
  }

  /**
   * Sets up event listeners for messages sent from the Webview UI.
   */
  public listenWebview() {
    console.log("[FuzzyPanel] Listening for webview messages");
    WebviewController.receiveMessage(this.webview, async (msg: FromWebviewKindMessage) => {
      console.log(`[FuzzyPanel] Received message of type: ${msg.type}`);
      const handler = WebviewMessageHandlerRegistry.instance.getAdapter(msg.type);
      if (!handler) {
        console.log("No handler found");
        return;
      }

      await handler.handle(msg, this.webview);
    });
  }

  /**
   * Disposes (closes) the current panel.
   */
  public async dispose() {
    console.log("[FuzzyPanel] Closing panel");
    this.wvPanel.dispose();
  }
}
