// Contract gate (make validate, part of make ci):
//  1. OpenAPI 3.1 style and validity (Redocly, redocly.yaml)
//  2. AsyncAPI 3.0 validity (@asyncapi/parser, refs to schemas/ resolved)
//  3. GraphQL SDL builds
//  4. Every JSON Schema compiles under JSON Schema 2020-12 (strict) and every example validates
//  5. Problem catalog: unique codes, every code used in the spec text exists
//  6. Seed snapshot (if present) validates line by line
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
import { buildSchema } from "graphql";
import { parse as parseYaml } from "yaml";
import { createAjv, schemaFiles, validate } from "./lib/schemas.ts";
import { repoRoot } from "./lib/tools.ts";

const require = createRequire(import.meta.url);
const failures: string[] = [];
const ok = (msg: string) => console.log(`  ok  ${msg}`);
const fail = (msg: string) => {
  failures.push(msg);
  console.error(`  FAIL ${msg}`);
};

// 1. OpenAPI
try {
  const cli = require.resolve("@redocly/cli/bin/cli.js");
  execFileSync(
    process.execPath,
    [cli, "lint", "openapi/katajam.openapi.yaml", "--format", "stylish"],
    {
      cwd: repoRoot,
      stdio: "pipe",
    },
  );
  ok("OpenAPI 3.1 lint (redocly recommended-strict)");
} catch (e) {
  const err = e as { stdout?: Buffer; stderr?: Buffer };
  fail(`OpenAPI lint\n${err.stdout?.toString() ?? ""}${err.stderr?.toString() ?? ""}`);
}

// 2. AsyncAPI
{
  const { Parser, fromFile } = require("@asyncapi/parser") as typeof import("@asyncapi/parser");
  const parser = new Parser();
  const { document, diagnostics } = await fromFile(
    parser,
    join(repoRoot, "asyncapi", "katajam.asyncapi.yaml"),
  ).parse();
  const errors = diagnostics.filter((d) => d.severity === 0);
  if (!document || errors.length) {
    fail(`AsyncAPI 3.0: ${errors.map((d) => `${d.path.join(".")}: ${d.message}`).join("; ")}`);
  } else {
    ok(`AsyncAPI ${document.version()} (${document.allMessages().length} messages)`);
  }
}

// 3. GraphQL
try {
  const schema = buildSchema(readFileSync(join(repoRoot, "graphql", "katajam.graphql"), "utf8"));
  ok(
    `GraphQL SDL (${Object.keys(schema.getTypeMap()).filter((t) => !t.startsWith("__")).length} types)`,
  );
} catch (e) {
  fail(`GraphQL SDL: ${(e as Error).message}`);
}

// 4. JSON Schemas + examples
const ajv = (() => {
  try {
    const a = createAjv();
    for (const f of schemaFiles()) a.getSchema(JSON.parse(readFileSync(f, "utf8")).$id as string);
    ok(`${schemaFiles().length} JSON Schemas compile (2020-12, strict)`);
    return a;
  } catch (e) {
    fail(`JSON Schema compile: ${(e as Error).message}`);
    return null;
  }
})();
if (ajv) {
  const exDir = join(repoRoot, "schemas", "examples");
  if (existsSync(exDir)) {
    let n = 0;
    for (const name of readdirSync(exDir).filter((f) => f.endsWith(".json"))) {
      // file name: <schema>[.<def>].<label>.json, e.g. jam.example.json, rating.PutRating.ok.json
      const doc = JSON.parse(readFileSync(join(exDir, name), "utf8")) as {
        $schema_ref: string;
        value: unknown;
      };
      const errs = validate(ajv, doc.$schema_ref, doc.value);
      if (errs.length) fail(`example ${name}: ${errs.join(", ")}`);
      n++;
    }
    ok(`${n} schema examples validate`);
  }
}

// 4b. Metrics and implementation-manifest examples
if (ajv) {
  const metricsDir = join(repoRoot, "metrics", "examples");
  for (const name of existsSync(metricsDir)
    ? readdirSync(metricsDir).filter((f) => f.endsWith(".json"))
    : []) {
    const errs = validate(
      ajv,
      "kata-metrics.v1.schema.json",
      JSON.parse(readFileSync(join(metricsDir, name), "utf8")),
    );
    if (errs.length) fail(`metrics/examples/${name}: ${errs.join(", ")}`);
    else ok(`metrics/examples/${name} is a valid kata-metrics.v1`);
  }
  const implDir = join(repoRoot, "impl", "examples");
  for (const name of existsSync(implDir)
    ? readdirSync(implDir).filter((f) => f.endsWith(".yaml"))
    : []) {
    const errs = validate(
      ajv,
      "r2-impl.v1.schema.json",
      parseYaml(readFileSync(join(implDir, name), "utf8")),
    );
    if (errs.length) fail(`impl/examples/${name}: ${errs.join(", ")}`);
    else ok(`impl/examples/${name} is a valid r2-impl.v1`);
  }
}

// 4c. devlog.v1: every JSONL line parses and carries its mandatory fields
{
  const required: Record<string, string[]> = {
    "sessions.jsonl": ["schema", "type", "id", "start", "end", "minutes", "phase", "token_source"],
    "errors.jsonl": [
      "schema",
      "type",
      "id",
      "at",
      "category",
      "detected_by",
      "symptom",
      "root_cause",
      "fix",
      "severity",
    ],
    "phases.jsonl": ["type", "phase", "start", "end", "exit_criteria"],
    "ci.jsonl": ["schema", "type", "at", "branch", "sha", "target", "conclusion", "minutes"],
  };
  let lines = 0;
  for (const [file, keys] of Object.entries(required)) {
    const p = join(repoRoot, "devlog", file);
    if (!existsSync(p)) continue;
    readFileSync(p, "utf8")
      .split("\n")
      .forEach((line, i) => {
        if (!line.trim()) return;
        lines++;
        try {
          const row = JSON.parse(line) as Record<string, unknown>;
          const absent = keys.filter((k) => !(k in row));
          if (absent.length) fail(`devlog/${file}:${i + 1} lacks ${absent.join(", ")}`);
        } catch {
          fail(`devlog/${file}:${i + 1} is not valid JSON`);
        }
      });
  }
  ok(`devlog.v1: ${lines} lines parse with their mandatory fields`);
}

// 5. Problem catalog
{
  const catalog = parseYaml(readFileSync(join(repoRoot, "openapi", "problems.yaml"), "utf8")) as {
    problems: { code: string; status: number }[];
  };
  const codes = new Set<string>();
  for (const p of catalog.problems) {
    if (codes.has(p.code)) fail(`problem code duplicated: ${p.code}`);
    codes.add(p.code);
  }
  const text = readFileSync(join(repoRoot, "docs", "spec", "domain.md"), "utf8");
  const used = [...text.matchAll(/`(\d{3}) ([a-z-]+)`/g)].map((m) => ({
    status: Number(m[1]),
    code: m[2]!,
  }));
  for (const u of used) {
    const p = catalog.problems.find((x) => x.code === u.code);
    if (!p) fail(`docs/spec/domain.md uses unknown problem ${u.status} ${u.code}`);
    else if (p.status !== u.status)
      fail(`problem ${u.code}: spec says ${u.status}, catalog ${p.status}`);
  }
  ok(`problem catalog: ${codes.size} codes, ${used.length} references in the spec text`);
}

// 6. Seed snapshot
{
  const snap = join(repoRoot, "seed", "snapshot", "katajam-seed-v1.ndjson");
  if (ajv && existsSync(snap)) {
    const lines = readFileSync(snap, "utf8").trim().split("\n");
    let bad = 0;
    for (const [i, line] of lines.entries()) {
      const errs = validate(ajv, "seed-record.schema.json", JSON.parse(line));
      if (errs.length && bad++ < 5) fail(`seed line ${i + 1}: ${errs.join(", ")}`);
    }
    if (!bad) ok(`seed snapshot: ${lines.length} records validate`);
  }
}

if (failures.length) {
  console.error(`\ncontract validation FAILED (${failures.length})`);
  process.exit(1);
}
console.log("\ncontract validation OK");
