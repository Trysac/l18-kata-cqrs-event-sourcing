// The release metrics (SPEC §12): metrics/kata-metrics.json must validate against the vendored
// kata-metrics.v1 schema, and its r2.change[] must be the projected change evidence (E111).
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { createAjv, validate } from "../../contract/katajam-spec/scripts/lib/schemas.ts";
import { changeItem } from "../../scripts/lib/change-evidence.ts";

const root = join(import.meta.dirname, "..", "..");
const read = (f: string) => readFileSync(join(root, f), "utf8");
const ajv = createAjv();
const CS = ["CS1", "CS2", "CS3", "CS4", "CS5"] as const;

describe("metrics/kata-metrics.json", () => {
  const file = join(root, "metrics", "kata-metrics.json");

  it("exists and validates against kata-metrics.v1", () => {
    expect(existsSync(file)).toBe(true);
    const m = JSON.parse(read("metrics/kata-metrics.json")) as unknown;
    expect(validate(ajv, "kata-metrics.v1.schema.json", m)).toEqual([]);
  });

  it("names this kata and its architecture", () => {
    const m = JSON.parse(read("metrics/kata-metrics.json")) as {
      kata: { id: string; architecture: string };
    };
    expect(m.kata).toMatchObject({
      id: "l18-kata-cqrs-event-sourcing",
      architecture: "cqrs-event-sourcing",
    });
  });

  it("copies r2.change[] from the change evidence through changeItem()", () => {
    const m = JSON.parse(read("metrics/kata-metrics.json")) as { r2: { change: unknown[] } };
    const expected = CS.map((cs) =>
      changeItem(
        JSON.parse(read(`evidence/change/${cs.toLowerCase()}.json`)) as Record<string, unknown>,
      ),
    );
    expect(m.r2.change).toEqual(expected);
  });

  it("lists every unmeasured group in pending", () => {
    const m = JSON.parse(read("metrics/kata-metrics.json")) as {
      pending: { metric: string }[];
    };
    const metrics = m.pending.map((p) => p.metric);
    for (const p of ["/r2/load", "/runtime", "/artifact"]) expect(metrics).toContain(p);
  });
});

describe("katajam.impl.yaml changeScenarios", () => {
  const impl = parse(read("katajam.impl.yaml")) as {
    changeScenarios: Record<string, { status: string; branch?: string; mergeCommit?: string }>;
  };

  it("validates against r2-impl.v1", () => {
    expect(validate(ajv, "r2-impl.v1.schema.json", impl)).toEqual([]);
  });

  it.each(CS)("%s is done with its change branch and merge commit", (cs) => {
    const entry = impl.changeScenarios[cs];
    expect(entry).toBeDefined();
    expect(entry!.status).toBe("done");
    expect(entry!.branch).toBe(`change/${cs.toLowerCase()}`);
    const subject = execFileSync("git", ["log", "-1", "--format=%s", entry!.mergeCommit!], {
      cwd: root,
      encoding: "utf8",
    }).trim();
    expect(subject).toBe(`merge: change/${cs.toLowerCase()}`);
  });
});
