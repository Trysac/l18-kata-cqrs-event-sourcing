// Loads every JSON Schema of schemas/ (and optional extra folders) into one Ajv 2020-12 instance.
// Shared by the contract validator, the unit tests and the conformance helpers.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import addFormatsModule from "ajv-formats";
import { repoRoot } from "./tools.ts";

// ajv-formats ships CommonJS; under nodenext the default import is the module object.
type AddFormats = (ajv: Ajv2020) => Ajv2020;
const addFormats = ((addFormatsModule as unknown as { default?: AddFormats }).default ??
  addFormatsModule) as unknown as AddFormats;

export const SCHEMA_BASE = "https://katajam.example/schemas/";
export const SCHEMA_DIRS = ["schemas", "metrics", "impl"];

export function schemaFiles(): string[] {
  const files: string[] = [];
  for (const dir of SCHEMA_DIRS) {
    let names: string[];
    try {
      names = readdirSync(join(repoRoot, dir));
    } catch {
      continue;
    }
    for (const n of names) if (n.endsWith(".schema.json")) files.push(join(repoRoot, dir, n));
  }
  return files;
}

export function createAjv(): Ajv2020 {
  const ajv = new Ajv2020({ allErrors: true, strict: true, strictRequired: false });
  addFormats(ajv);
  ajv.addKeyword({ keyword: "x-katajam-change-scenario", schemaType: "string" });
  for (const file of schemaFiles()) {
    ajv.addSchema(JSON.parse(readFileSync(file, "utf8")) as object);
  }
  return ajv;
}

/** Validates `value` against `<name>.schema.json[#/$defs/<def>]`; returns error strings. */
export function validate(ajv: Ajv2020, ref: string, value: unknown): string[] {
  const id = ref.startsWith("https://") ? ref : SCHEMA_BASE + ref;
  const fn = ajv.getSchema(id);
  if (!fn) throw new Error(`Unknown schema ${id}`);
  if (fn(value)) return [];
  return (fn.errors ?? []).map((e) => `${e.instancePath || "/"} ${e.message ?? "invalid"}`);
}
