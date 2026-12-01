// Replay viewer build (SPEC §2, F009): a static site under 1.5 MB that bundles the seed and the
// deciders, loads from any sub-path (relative assets, e.g. GitHub Pages) and carries no Node module.
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "vite";
import { describe, expect, it } from "vitest";

const BUDGET_BYTES = 1_500_000;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p) : [p];
  });
}

describe("replay viewer build", () => {
  it("is a static site under 1.5 MB with relative assets and no Node module", async () => {
    const out = mkdtempSync(join(tmpdir(), "l18-viewer-"));
    try {
      await build({
        configFile: "apps/replay-viewer/vite.config.ts",
        logLevel: "silent",
        build: { outDir: out, emptyOutDir: true },
      });
      const all = files(out);
      const total = all.reduce((n, f) => n + statSync(f).size, 0);
      expect(total).toBeGreaterThan(0);
      expect(total).toBeLessThan(BUDGET_BYTES);

      const html = readFileSync(join(out, "index.html"), "utf8");
      expect(html).toMatch(/<script type="module"[^>]* src="\.\/assets\/[^"]+\.js"/);
      expect(html).toMatch(/<input[^>]+type="range"/);

      const js = all
        .filter((f) => f.endsWith(".js"))
        .map((f) => readFileSync(f, "utf8"))
        .join("\n");
      expect(js).not.toMatch(/["']node:[a-z]+["']/);
      expect(js).toContain("winter-echoes-2027");
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  }, 120_000);
});
