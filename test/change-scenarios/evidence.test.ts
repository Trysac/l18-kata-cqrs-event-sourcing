// The per-scenario evidence (evidence/change/csN.json) keeps extra measurement fields (branchFiles,
// preLanded); the release copies only the kata-metrics.v1 `r2.change[]` item, which must validate.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createAjv, validate } from "../../contract/katajam-spec/scripts/lib/schemas.ts";
import { changeItem } from "../../scripts/lib/change-evidence.ts";

const dir = join(import.meta.dirname, "..", "..", "evidence", "change");
const ITEM = "kata-metrics.v1.schema.json#/properties/r2/properties/change/items";
const ajv = createAjv();

describe("change evidence", () => {
  const files = readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort();

  it("covers CS1-CS5", () => {
    expect(files).toEqual(["cs1.json", "cs2.json", "cs3.json", "cs4.json", "cs5.json"]);
  });

  it.each(files)("%s projects to a valid kata-metrics.v1 r2.change item", (f) => {
    const evidence = JSON.parse(readFileSync(join(dir, f), "utf8")) as Record<string, unknown>;
    const item = changeItem(evidence);
    expect(validate(ajv, ITEM, item)).toEqual([]);
    expect(item).not.toHaveProperty("branchFiles");
    expect(item).not.toHaveProperty("preLanded");
    expect(item.scenario).toBe(f.slice(0, 3).toUpperCase());
  });
});
