import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_EXCLUDE_PATTERNS } from "../../../config/exclude-patterns";
import { ExtensionConfigManager } from "../../../core/common/config-manager";
import { RipgrepLineStreamer, type RipgrepLineStreamerOptions } from "../../../core/common/rg/rg-line-streamer";
import { RipgrepFileFinder } from "../../../core/finders/file/ripgrep-file.finder";

describe("RipgrepFileFinder", () => {
  beforeEach(() => {
    vi.spyOn(ExtensionConfigManager, "wsFileFinderCfg", "get").mockReturnValue({
      excludeHidden: false,
      includePatterns: ["**/*.ts"],
      excludePatterns: ["**/target/**"],
      maxResults: 100,
      maxFileSize: 1024,
      asRelativePath: true,
      textDisplay: "relative",
    });
  });

  it("keeps ripgrep ignore files enabled while applying configured exclusions", async () => {
    let captured: RipgrepLineStreamerOptions | undefined;
    vi.spyOn(RipgrepLineStreamer, "stream").mockImplementation(async function* (options) {
      captured = options;
      yield ["src/main.ts"];
    });

    const chunks: string[][] = [];
    for await (const chunk of new RipgrepFileFinder().streamFiles("/workspace")) {
      chunks.push(chunk);
    }

    expect(captured?.args).not.toContain("--no-ignore");
    expect(captured?.args).toEqual(expect.arrayContaining(["--files", "--glob", "**/*.ts", "--hidden"]));
    expect(captured?.args).toEqual(expect.arrayContaining(["--glob", "!**/target/**"]));
    expect(captured?.args).toEqual(expect.arrayContaining(["--glob", `!${DEFAULT_EXCLUDE_PATTERNS[0]}`]));
    expect(captured?.args.slice(-2)).toEqual(["--", "/workspace"]);
    expect(chunks).toEqual([["/workspace/src/main.ts"]]);
  });
});
