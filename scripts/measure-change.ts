// Measures one change scenario (ADR-0019) into evidence/change/csN.json (kata-metrics.v1 `change`
// item plus the pre-landed estimate). Reads only git; no network.
//   node scripts/measure-change.ts CS1 [--ci-minutes 1.7] [--tests-broken 0]
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { CHANGE_SCENARIOS, type ChangeScenario } from "../packages/shared/src/kata-config.ts";
import { repoRoot } from "./lib/tools.ts";

/** Contract names of each scenario, searched in the source to locate the pre-landed behaviour. */
const NAMES: Record<ChangeScenario, string[]> = {
  CS1: ["aiUsageCriterion", "ai-usage", "reserved-criterion-key"],
  CS2: ["judgeWeights", "judgeType"],
  CS3: ["webhook", "Webhook"],
  CS4: ["deadline-extensions", "DeadlineExtended", "extendDeadline"],
  CS5: ["ParticipantDeleted", "deleteParticipant", "participant-erased", "[erased]"],
};
/** Bounded contexts each scenario touches (contract change-scenarios/CSn/issue.md). */
const CONTEXTS: Record<ChangeScenario, string[]> = {
  CS1: ["jams", "evaluation", "results"],
  CS2: ["evaluation", "results"],
  CS3: ["notifications"],
  CS4: ["jams"],
  CS5: ["teams", "submissions", "evaluation", "results"],
};
/** Tracking and evidence files are bookkeeping, not the change. */
const TRACKING =
  /^(STATE\.md|feature_list\.json|odd\/|devlog\/|evidence\/|docs\/CHANGE-SCENARIOS\.md$|scripts\/measure-change\.ts$)/;
const SOURCE = ["packages", "adapters", "apps", "cli"];

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    "ci-minutes": { type: "string" },
    "tests-broken": { type: "string", default: "0" },
    base: { type: "string", default: "main" },
  },
});
const id = positionals[0] as ChangeScenario;
if (!CHANGE_SCENARIOS.includes(id)) throw new Error(`usage: measure-change.ts CS1..CS5`);

const git = (...a: string[]) => execFileSync("git", a, { cwd: repoRoot, encoding: "utf8" });
const numstat = git("diff", "--numstat", `${values.base}...HEAD`)
  .split("\n")
  .filter(Boolean)
  .map((l) => l.split("\t"))
  .filter(([, , file]) => !TRACKING.test(file!));
const added = numstat.reduce((n, [a]) => n + (Number(a) || 0), 0);
const deleted = numstat.reduce((n, [, d]) => n + (Number(d) || 0), 0);

const grep = (args: string[]): string[] => {
  try {
    return git("grep", ...args)
      .split("\n")
      .filter(Boolean);
  } catch {
    return []; // git grep exits 1 when nothing matches
  }
};
const pathspec = ["--", ...SOURCE, ":!**/test/**", ":!**/dist/**"];
const patterns = NAMES[id].flatMap((n) => ["-e", n]);
const files = grep(["-l", "-F", ...patterns, ...pathspec]).sort();
const lines = grep(["-c", "-F", ...patterns, ...pathspec]).reduce(
  (n, l) => n + Number(l.slice(l.lastIndexOf(":") + 1)),
  0,
);

const out = {
  scenario: id,
  filesTouched: numstat.length,
  linesAdded: added,
  linesDeleted: deleted,
  testsBroken: Number(values["tests-broken"]),
  contextsTouched: CONTEXTS[id],
  ...(values["ci-minutes"] ? { ciMinutes: Number(values["ci-minutes"]) } : {}),
  branchFiles: numstat.map(([, , f]) => f),
  preLanded: {
    note: "estimate (ADR-0019): source files and lines naming the scenario's contract terms",
    names: NAMES[id],
    files,
    matchingLines: lines,
  },
};
mkdirSync(join(repoRoot, "evidence", "change"), { recursive: true });
writeFileSync(
  join(repoRoot, "evidence", "change", `${id.toLowerCase()}.json`),
  `${JSON.stringify(out, null, 2)}\n`,
);
console.log(JSON.stringify(out, null, 2));
