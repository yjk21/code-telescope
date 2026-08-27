import { exec, execFile } from "child_process";
import { promisify } from "util";
import * as vscode from "vscode";
import { Globals } from "../globals";
import { TelemetryService } from "../telemetry";

/**
 * Produces a command id based in a parts array
 */
export function getCmdId(...parts: string[]) {
  return `${Globals.EXTENSION_NAME}.${parts.join(".")}`;
}

export function registerAndSubscribeCmd<TArgs extends unknown[]>(
  cmdId: string,
  cb: (...args: TArgs) => void | Promise<void>,
  ctx: vscode.ExtensionContext,
) {
  const cmdDisposable = vscode.commands.registerCommand(cmdId, cb);
  ctx.subscriptions.push(cmdDisposable);
}

export function registerFuzzyCmd<TArgs extends unknown[]>(
  commandSuffix: string,
  cb: (...args: TArgs) => void | Promise<void>,
  ctx: vscode.ExtensionContext,
) {
  registerAndSubscribeCmd(getCmdId("fuzzy", commandSuffix), cb, ctx);
}

export function registerFuzzyFinder<TArgs extends unknown[]>(
  commandSuffix: string,
  cb: (...args: TArgs) => void | Promise<void>,
  ctx: vscode.ExtensionContext,
) {
  const telemetryService = TelemetryService.instance;
  registerFuzzyCmd(
    commandSuffix,
    async (...args: TArgs) => {
      telemetryService.trackFinderInvoked(`finder-${commandSuffix}`);
      await cb(...args);
    },
    ctx,
  );
}

export function registerHarpoonCmd(cmdSuffix: string, cb: () => void, ctx: vscode.ExtensionContext) {
  const cmdId = getCmdId("harpoon", cmdSuffix);
  const cmdDisposable = vscode.commands.registerCommand(cmdId, cb);
  ctx.subscriptions.push(cmdDisposable);
}

export async function execCmd<T = any>(cmd: string, ...rest: any[]): Promise<T> {
  return (await vscode.commands.executeCommand(cmd, ...rest)) as T;
}

export function stringifyError(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

export const execAsync = promisify(exec);
export const execFileAsync = promisify(execFile);
