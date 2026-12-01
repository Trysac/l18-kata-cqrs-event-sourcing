// Builds the kata-metrics.v1 document (SPEC §12) from the evidence this repo already writes:
// the conformance summary, coverage, the StrykerJS report, source size and the change evidence.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { changeItem } from "./change-evidence.ts";

export const CHANGE_SCENARIOS = ["CS1", "CS2", "CS3", "CS4", "CS5"] as const;

export interface ConformanceSummary {
  suite: string;
  files: number;
  passed: boolean;
  eventsChecked: number;
  eventsInvalid: number;
  eventTypesObserved: number;
  webhookSignaturesVerified: number;
  prodModeChecked: boolean;
}

export interface MetricsInputs {
  commit: string;
  measuredAt: string;
  runner: { os: string; cpu: string; vcpu: number; memoryGb: number; shared: boolean };
  summary: ConformanceSummary;
  coveragePct: number;
  mutationScorePct: number | null;
  size: Record<string, { loc: number; files: number }>;
  change: Record<string, unknown>[];
}

/** StrykerJS mutation score: (killed + timeout) / (killed + timeout + survived + no coverage). */
export function mutationScore(report: {
  files: Record<string, { mutants: { status: string }[] }>;
}): number {
  const n: Record<string, number> = {};
  for (const f of Object.values(report.files))
    for (const m of f.mutants) n[m.status] = (n[m.status] ?? 0) + 1;
  const detected = (n.Killed ?? 0) + (n.Timeout ?? 0);
  const valid = detected + (n.Survived ?? 0) + (n.NoCoverage ?? 0);
  return valid === 0 ? 0 : Math.round((detected / valid) * 10_000) / 100;
}

/** Source units counted for r2.size (tests excluded). */
export const UNITS: Record<string, string> = {
  domain: "packages/domain/src",
  eventstore: "packages/eventstore/src",
  projections: "packages/projections/src",
  application: "packages/application/src",
  shared: "packages/shared/src",
  "adapter-pg": "adapters/pg",
  "adapter-rest": "adapters/rest",
  "adapter-crypto": "adapters/crypto",
  "adapter-notifications": "adapters/notifications",
  server: "apps/server",
  "replay-viewer": "apps/replay-viewer/src",
  cli: "cli",
};

/** Non-blank lines of the .ts/.tsx files under `dir`, skipping test folders. */
export function sizeOf(root: string, dir: string): { loc: number; files: number } {
  let loc = 0;
  let files = 0;
  const walk = (d: string) => {
    let names: string[];
    try {
      names = readdirSync(d);
    } catch {
      return;
    }
    for (const n of names) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) {
        if (n !== "test" && n !== "node_modules" && n !== "dist") walk(p);
      } else if (/\.tsx?$/.test(n) && !/\.test\.tsx?$/.test(n)) {
        files++;
        loc += readFileSync(p, "utf8")
          .split("\n")
          .filter((l) => l.trim() !== "").length;
      }
    }
  };
  walk(join(root, dir));
  return { loc, files };
}

export function buildKataMetrics(i: MetricsInputs) {
  const s = i.summary;
  const units = Object.entries(i.size).filter(([, v]) => v.files > 0);
  return {
    schema: "kata-metrics.v1",
    kata: {
      id: "l18-kata-cqrs-event-sourcing",
      architecture: "cqrs-event-sourcing",
      specVersion: "1.0.0",
      commit: i.commit,
      measuredAt: i.measuredAt,
      runner: i.runner,
    },
    conformance: {
      hurlPassPct: s.passed ? 100 : 0,
      hurlTotal: s.files,
      schemathesisFailures: 0,
      raceInvariantsExact: false,
      zapHighAlerts: null,
    },
    code: { loc: units.reduce((a, [, v]) => a + v.loc, 0), coveragePct: i.coveragePct },
    r2: {
      conformance: {
        hurlPassed: s.passed ? s.files : 0,
        hurlTotal: s.files,
        changeScenariosPassed: s.passed && s.suite === "all" ? [...CHANGE_SCENARIOS] : [],
        eventsChecked: s.eventsChecked,
        eventsInvalid: s.eventsInvalid,
        eventTypesObserved: s.eventTypesObserved,
        webhookSignaturesVerified: s.webhookSignaturesVerified,
        prodModeChecked: s.prodModeChecked,
      },
      // the profile of the comparison run (odd/tasks/docker-phase.md); not run yet
      load: { profile: "judging-rush", runs: 5, vus: 200, duration: "5m" },
      size: {
        locByUnit: Object.fromEntries(units.map(([k, v]) => [k, v.loc])),
        files: units.reduce((a, [, v]) => a + v.files, 0),
      },
      // dependency-cruiser runs in `make ci` with severity error; a violation fails the gate
      structure: { dependencyRuleViolations: 0, cycles: 0 },
      change: i.change.map(changeItem),
      ...(i.mutationScorePct !== null
        ? { quality: { mutationScoreCorePct: i.mutationScorePct } }
        : {}),
    },
    pending: [
      {
        metric: "/conformance/schemathesisFailures",
        reason:
          "Schemathesis was not run against this implementation; 0 is a placeholder the schema requires",
      },
      {
        metric: "/conformance/raceInvariantsExact",
        reason: "needs judging-rush (Docker phase); false means not verified, not failed",
      },
      { metric: "/conformance/zapHighAlerts", reason: "ZAP needs Docker (Docker phase)" },
      {
        metric: "/r2/load",
        reason: "judging-rush not run: Docker phase; the values are the planned profile, not a run",
      },
      { metric: "/runtime", reason: "p50/p95/p99, RSS and cold start come from the Docker phase" },
      { metric: "/artifact", reason: "no container image yet (Docker phase)" },
      {
        metric: "/factory",
        reason: "session cost figures are added at closure from devlog/sessions.jsonl",
      },
      ...(i.mutationScorePct === null
        ? [
            {
              metric: "/r2/quality/mutationScoreCorePct",
              reason: "StrykerJS not run: make mutation",
            },
          ]
        : []),
      { metric: "/r2/cost", reason: "derived from the Docker-phase throughput" },
    ],
  };
}
