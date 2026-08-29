import { beforeEach, describe, expect, it, vi } from "vitest";
import * as vscode from "vscode";
import {
  AuxiliaryTerminalController,
  type AuxiliaryTerminalDependencies,
  type AuxiliaryTerminalHost,
  auxiliaryTerminalCommandIds,
  registerAuxiliaryTerminalCommands,
  renderTerminalOnCreateCommand,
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
  let cwd: vscode.Uri;
  let dependencies: AuxiliaryTerminalDependencies;

  beforeEach(() => {
    closeTerminal = undefined;
    terminal = {
      show: vi.fn(),
      sendText: vi.fn(),
      dispose: vi.fn(),
    } as unknown as vscode.Terminal;
    host = {
      ensureAuxiliaryWindow: vi.fn().mockResolvedValue(undefined),
      focusMainWindow: vi.fn().mockResolvedValue(undefined),
    };
    cwd = vscode.Uri.file("/workspace/project");
    dependencies = {
      resolveCwd: vi.fn(() => cwd),
      fileExists: vi.fn(() => false),
      getOnCreateCommand: vi.fn(() => ""),
    };

    vi.mocked(vscode.window.createTerminal).mockReturnValue(terminal);
    vscode.window.activeTerminal = undefined;
    vi.mocked(vscode.window.onDidCloseTerminal).mockImplementation((listener) => {
      closeTerminal = listener;
      return { dispose: vi.fn() };
    });
  });

  it("creates and focuses a terminal editor in the active auxiliary group", async () => {
    const controller = new AuxiliaryTerminalController(host, dependencies);

    await controller.showTerminal();

    expect(vscode.window.createTerminal).toHaveBeenCalledExactlyOnceWith({
      name: "Code Telescope Terminal",
      cwd,
      location: {
        viewColumn: vscode.ViewColumn.Active,
        preserveFocus: false,
      },
      isTransient: true,
    });
    expect(terminal.show).toHaveBeenCalledExactlyOnceWith(false);
  });

  it("reuses the terminal while it remains open", async () => {
    const controller = new AuxiliaryTerminalController(host, dependencies);

    await controller.showTerminal();
    await controller.showTerminal();

    expect(vscode.window.createTerminal).toHaveBeenCalledOnce();
    expect(terminal.show).toHaveBeenCalledTimes(2);
  });

  it("creates a replacement after the terminal is closed", async () => {
    const replacement = { show: vi.fn(), sendText: vi.fn() } as unknown as vscode.Terminal;
    vi.mocked(vscode.window.createTerminal).mockReturnValueOnce(terminal).mockReturnValueOnce(replacement);
    const controller = new AuxiliaryTerminalController(host, dependencies);

    await controller.showTerminal();
    closeTerminal?.(terminal);
    await controller.showTerminal();

    expect(vscode.window.createTerminal).toHaveBeenCalledTimes(2);
    expect(replacement.show).toHaveBeenCalledWith(false);
  });

  it("creates a replacement when the source workspace changes", () => {
    const replacement = {
      show: vi.fn(),
      sendText: vi.fn(),
      dispose: vi.fn(),
    } as unknown as vscode.Terminal;
    vi.mocked(vscode.window.createTerminal).mockReturnValueOnce(terminal).mockReturnValueOnce(replacement);
    const controller = new AuxiliaryTerminalController(host, dependencies);

    controller.showTerminal();
    cwd = vscode.Uri.file("/workspace/other-project");
    controller.showTerminal();

    expect(terminal.dispose).toHaveBeenCalledOnce();
    expect(vscode.window.createTerminal).toHaveBeenCalledTimes(2);
    expect(vscode.window.createTerminal).toHaveBeenLastCalledWith(expect.objectContaining({ cwd }));
    expect(replacement.show).toHaveBeenCalledWith(false);
  });

  it("runs the configured creation hook only once for a reused terminal", () => {
    vi.mocked(dependencies.getOnCreateCommand).mockReturnValue("screen -dR ${cwdBasename}");
    const controller = new AuxiliaryTerminalController(host, dependencies);

    controller.showTerminal();
    controller.showTerminal();

    expect(terminal.sendText).toHaveBeenCalledExactlyOnceWith("screen -dR 'project'", true);
  });

  it("passes a local virtualenv activation path to a new terminal", () => {
    vi.mocked(dependencies.fileExists).mockReturnValue(true);
    const controller = new AuxiliaryTerminalController(host, dependencies);

    controller.showTerminal();

    expect(dependencies.fileExists).toHaveBeenCalledExactlyOnceWith("/workspace/project/.venv/bin/activate");
    expect(vscode.window.createTerminal).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        env: { VIRTUAL_ENV_ACTIVATE: "/workspace/project/.venv/bin/activate" },
      }),
    );
  });

  it("returns from the auxiliary terminal to the main window", async () => {
    const controller = new AuxiliaryTerminalController(host, dependencies);
    await controller.showTerminal();
    vscode.window.activeTerminal = terminal;

    await controller.returnToMain();

    expect(host.focusMainWindow).toHaveBeenCalledOnce();
  });

  it("does not leave the auxiliary window for an unrelated terminal", async () => {
    const controller = new AuxiliaryTerminalController(host, dependencies);
    await controller.showTerminal();
    vscode.window.activeTerminal = { show: vi.fn() } as unknown as vscode.Terminal;

    await controller.returnToMain();

    expect(host.focusMainWindow).not.toHaveBeenCalled();
  });

  it("captures the source cwd before focusing the auxiliary anchor", async () => {
    const controller = new AuxiliaryTerminalController(host, dependencies);

    await controller.showFromMain();

    expect(vi.mocked(dependencies.resolveCwd).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(host.ensureAuxiliaryWindow).mock.invocationCallOrder[0],
    );
    expect(host.ensureAuxiliaryWindow).toHaveBeenCalledOnce();
    expect(vscode.window.createTerminal).toHaveBeenCalledWith(expect.objectContaining({ cwd }));
    expect(terminal.show).toHaveBeenCalledWith(false);
  });

  it("disposes its owned terminal when the extension shuts down", () => {
    const controller = new AuxiliaryTerminalController(host, dependencies);
    controller.showTerminal();

    controller.dispose();

    expect(terminal.dispose).toHaveBeenCalledOnce();
  });

  it("registers all switching commands", async () => {
    const controller = new AuxiliaryTerminalController(host, dependencies);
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

  it("shell-quotes both creation-hook placeholders", () => {
    const quotedCwd = vscode.Uri.file("/workspace/it's project");

    expect(renderTerminalOnCreateCommand("cd ${cwd}; screen -dR ${cwdBasename}", quotedCwd)).toBe(
      "cd '/workspace/it'\\''s project'; screen -dR 'it'\\''s project'",
    );
  });
});
