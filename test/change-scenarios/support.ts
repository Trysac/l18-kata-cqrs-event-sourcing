// Shared check for one change scenario (SPEC §2, contract change-scenarios/README.md): once a CS is
// applied, kata.config.json lists it, GET /api/v1/meta advertises it, its own Hurl files pass
// (hurl-lite, memory store) and so do the 46 base scenarios (backward compatibility).
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer } from "../../apps/server/main.ts";
import {
  appliedChangeScenarios,
  type ChangeScenario,
} from "../../packages/shared/src/kata-config.ts";
import { runHurlFile } from "../../scripts/lib/hurl-lite.ts";

const spec = join(import.meta.dirname, "..", "..", "contract", "katajam-spec");
const hurlFiles = (dir: string) =>
  readdirSync(dir)
    .filter((f) => f.endsWith(".hurl"))
    .sort()
    .map((f) => join(dir, f));

export function changeScenarioSuite(id: ChangeScenario, port: number): void {
  const url = `http://127.0.0.1:${port}`;
  let server: Awaited<ReturnType<typeof createServer>>;

  beforeAll(async () => {
    server = await createServer({ testMode: true, store: "memory" });
    await server.listen(port);
  });
  afterAll(async () => {
    await server.close();
  });

  describe(`change scenario ${id}`, () => {
    it("is applied in kata.config.json", () => {
      expect(appliedChangeScenarios()).toContain(id);
    });

    it("is advertised by GET /api/v1/meta", async () => {
      const res = await fetch(`${url}/api/v1/meta`);
      expect(res.status).toBe(200);
      const body = (await res.json()) as { changeScenarios: string[] };
      expect(body.changeScenarios).toContain(id);
    });

    it("passes its own Hurl files and the 46 base scenarios", { timeout: 120_000 }, async () => {
      const own = hurlFiles(join(spec, "change-scenarios", id));
      const base = hurlFiles(join(spec, "conformance", "hurl"));
      expect(own.length).toBeGreaterThan(0);
      expect(base).toHaveLength(46);
      const failed: string[] = [];
      for (const f of [...own, ...base]) {
        const r = await runHurlFile(f, url);
        if (!r.ok) failed.push(`${f}: ${r.failure}`);
      }
      expect(failed).toEqual([]);
    });
  });
}
