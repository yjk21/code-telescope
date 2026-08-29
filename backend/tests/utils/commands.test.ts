import { describe, expect, it, vi } from "vitest";
import * as vscode from "vscode";
import { registerFuzzyFinder } from "../../utils/commands";

const telemetryMock = vi.hoisted(() => ({
  trackFinderInvoked: vi.fn(),
}));

vi.mock("../../telemetry", () => ({
  TelemetryService: {
    instance: telemetryMock,
  },
}));

describe("registerFuzzyFinder", () => {
  it("forwards command arguments to the finder callback", async () => {
    const callback = vi.fn().mockResolvedValue(undefined);
    const context = { subscriptions: [] } as unknown as vscode.ExtensionContext;
    const options = { initialQuery: "selected text" };

    registerFuzzyFinder("wsText", callback, context);

    const registeredHandler = vi.mocked(vscode.commands.registerCommand).mock.calls[0][1];
    await registeredHandler(options);

    expect(callback).toHaveBeenCalledExactlyOnceWith(options);
    expect(telemetryMock.trackFinderInvoked).toHaveBeenCalledWith("finder-wsText");
    expect(context.subscriptions).toHaveLength(1);
  });
});
