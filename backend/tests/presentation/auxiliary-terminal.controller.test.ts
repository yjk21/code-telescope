import { beforeEach, describe, expect, it, vi } from "vitest";
import * as vscode from "vscode";
import {
  AuxiliaryTerminalController,
  type AuxiliaryTerminalHost,
  auxiliaryTerminalCommandIds,
  registerAuxiliaryTerminalCommands,
} from "../../core/presentation/auxiliary-terminal.controller";

vi.mock("../../telemetry", () => ({
  TelemetryService: {
    instance: {
      trackFinderInvoked: vi.fn(),
    },
  },
}));

describe("AuxiliaryTerminalController", () => {
  let closeTerminal: ((terminal: vscode.Terminal) => void) | undefined;
  let terminal: vscode.Terminal;
  let host: AuxiliaryTerminalHost;

  beforeEach(() => {
    closeTerminal = undefined;
    terminal = {
      show: vi.fn(),
      dispose: vi.fn(),
    } as unknown as vscode.Terminal;
    host = {
      ensureAuxiliaryWindow: vi.fn().mockResolvedValue(undefined),
      focusMainWindow: vi.fn().mockResolvedValue(undefined),
    };

    vi.mocked(vscode.window.createTerminal).mockReturnValue(terminal);
    vscode.window.activeTerminal = undefined;
    vi.mocked(vscode.window.onDidCloseTerminal).mockImplementation((listener) => {
      closeTerminal = listener;
      return { dispose: vi.fn() };
    });
  });

  it("creates and focuses a terminal editor in the active auxiliary group", async () => {
    const controller = new AuxiliaryTerminalController(host);

    await controller.showTerminal();

    expect(vscode.window.createTerminal).toHaveBeenCalledExactlyOnceWith({
      name: "Code Telescope Terminal",
      location: {
        viewColumn: vscode.ViewColumn.Active,
        preserveFocus: false,
      },
      isTransient: true,
    });
    expect(terminal.show).toHaveBeenCalledExactlyOnceWith(false);
  });

  it("reuses the terminal while it remains open", async () => {
    const controller = new AuxiliaryTerminalController(host);

    await controller.showTerminal();
    await controller.showTerminal();

    expect(vscode.window.createTerminal).toHaveBeenCalledOnce();
    expect(terminal.show).toHaveBeenCalledTimes(2);
  });

  it("creates a replacement after the terminal is closed", async () => {
    const replacement = { show: vi.fn() } as unknown as vscode.Terminal;
    vi.mocked(vscode.window.createTerminal).mockReturnValueOnce(terminal).mockReturnValueOnce(replacement);
    const controller = new AuxiliaryTerminalController(host);

    await controller.showTerminal();
    closeTerminal?.(terminal);
    await controller.showTerminal();

    expect(vscode.window.createTerminal).toHaveBeenCalledTimes(2);
    expect(replacement.show).toHaveBeenCalledWith(false);
  });

  it("returns from the auxiliary terminal to the main window", async () => {
    const controller = new AuxiliaryTerminalController(host);
    await controller.showTerminal();
    vscode.window.activeTerminal = terminal;

    await controller.returnToMain();

    expect(host.focusMainWindow).toHaveBeenCalledOnce();
  });

  it("does not leave the auxiliary window for an unrelated terminal", async () => {
    const controller = new AuxiliaryTerminalController(host);
    await controller.showTerminal();
    vscode.window.activeTerminal = { show: vi.fn() } as unknown as vscode.Terminal;

    await controller.returnToMain();

    expect(host.focusMainWindow).not.toHaveBeenCalled();
  });

  it("focuses the auxiliary anchor before opening a terminal from main", async () => {
    const controller = new AuxiliaryTerminalController(host);

    await controller.showFromMain();

    expect(host.ensureAuxiliaryWindow).toHaveBeenCalledOnce();
    expect(vscode.window.createTerminal).toHaveBeenCalledOnce();
    expect(terminal.show).toHaveBeenCalledWith(false);
  });

  it("disposes its owned terminal when the extension shuts down", () => {
    const controller = new AuxiliaryTerminalController(host);
    controller.showTerminal();

    controller.dispose();

    expect(terminal.dispose).toHaveBeenCalledOnce();
  });

  it("registers both switching commands", async () => {
    const controller = new AuxiliaryTerminalController(host);
    const context = { subscriptions: [] } as unknown as vscode.ExtensionContext;

    registerAuxiliaryTerminalCommands(controller, context);

    expect(vscode.commands.registerCommand).toHaveBeenCalledWith(
      auxiliaryTerminalCommandIds.showFromMain,
      expect.any(Function),
    );
    expect(vscode.commands.registerCommand).toHaveBeenCalledWith(
      auxiliaryTerminalCommandIds.showTerminal,
      expect.any(Function),
    );
    expect(vscode.commands.registerCommand).toHaveBeenCalledWith(
      auxiliaryTerminalCommandIds.returnToMain,
      expect.any(Function),
    );
    expect(context.subscriptions).toHaveLength(3);
  });
});
