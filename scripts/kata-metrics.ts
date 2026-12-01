// Writes metrics/kata-metrics.json (kata-metrics.v1, SPEC §12) and validates it, with
// katajam.impl.yaml, against the vendored contract schemas.
// Inputs: reports/cqrs-es/conformance-summary.json (make conformance), coverage/coverage-summary.json
// (make ci), reports/mutation/mutation.json (make mutation), evidence/change/cs1-5.json.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { cpus, platform, totalmem } from "node:os";
import { join } from "node:path";
import { format, resolveConfig } from "prettier";
import { parse as parseYaml } from "yaml";
import { createAjv, validate } from "../contract/katajam-spec/scripts/lib/schemas.ts";
import {
  buildKataMetrics,
  CHANGE_SCENARIOS,
  mutationScore,
  sizeOf,
  UNITS,
  type ConformanceSummary,
} from "./lib/kata-metrics.ts";

const root = join(import.meta.dirname, "..");
const json = <T>(f: string) => JSON.parse(readFileSync(join(root, f), "utf8")) as T;

const mutationFile = "reports/mutation/mutation.json";
const metrics = buildKataMetrics({
  commit: execFileSync("git", ["rev-parse", "--short", "HEAD"], {
    cwd: root,
    encoding: "utf8",
  }).trim(),
  measuredAt: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
  runner: {
    os: `${platform() === "win32" ? "Windows_NT" : platform()} (local development PC)`,
    cpu: cpus()[0]?.model.trim() ?? "unknown",
    vcpu: cpus().length,
    memoryGb: Math.round(totalmem() / 2 ** 30),
    shared: true,
  },
  summary: json<ConformanceSummary>("reports/cqrs-es/conformance-summary.json"),
  coveragePct: json<{ total: { lines: { pct: number } } }>("coverage/coverage-summary.json").total
    .lines.pct,
  mutationScorePct: existsSync(join(root, mutationFile))
    ? mutationScore(json<Parameters<typeof mutationScore>[0]>(mutationFile))
    : null,
  size: Object.fromEntries(Object.entries(UNITS).map(([k, d]) => [k, sizeOf(root, d)])),
  change: CHANGE_SCENARIOS.map((cs) =>
    json<Record<string, unknown>>(`evidence/change/${cs.toLowerCase()}.json`),
  ),
});

mkdirSync(join(root, "metrics"), { recursive: true });
const out = join(root, "metrics", "kata-metrics.json");
const options = (await resolveConfig(out)) ?? {};
writeFileSync(out, await format(JSON.stringify(metrics), { ...options, filepath: out }));

const ajv = createAjv();
const errors = [
  ...validate(ajv, "kata-metrics.v1.schema.json", json("metrics/kata-metrics.json")).map(
    (e) => `metrics/kata-metrics.json ${e}`,
  ),
  ...validate(
    ajv,
    "r2-impl.v1.schema.json",
    parseYaml(readFileSync(join(root, "katajam.impl.yaml"), "utf8")),
  ).map((e) => `katajam.impl.yaml ${e}`),
];
if (errors.length) {
  for (const e of errors) console.error(e);
  process.exit(1);
}
console.log("wrote metrics/kata-metrics.json (valid kata-metrics.v1); katajam.impl.yaml valid");
