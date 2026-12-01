// Appends one devlog.v1 "ci" line to devlog/ci.jsonl. Called by the Makefile after each target.
// Usage: node scripts/ci-log.ts <target> <exit-code> <start-epoch-seconds> [failed-step] [reports/junit.xml]
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { repoRoot } from "./lib/tools.ts";

const [target = "ci", code = "1", start = "0", failedStep = "", junit = ""] = process.argv.slice(2);

function git(...args: string[]): string {
  try {
    return execFileSync("git", args, { cwd: repoRoot, encoding: "utf8" }).trim();
  } catch {
    return "unknown";
  }
}

function isoLima(d: Date): string {
  const shifted = new Date(d.getTime() - 5 * 3600_000);
  return shifted.toISOString().replace(/\.\d{3}Z$/, "-05:00");
}

function countTests(): { total: number | null; failed: number | null } {
  const file = junit ? join(repoRoot, junit) : "";
  if (!file || !existsSync(file)) return { total: null, failed: null };
  const xml = readFileSync(file, "utf8");
  const sum = (attr: string) =>
    [...xml.matchAll(new RegExp(`<testsuite[^>]*\\s${attr}="(\\d+)"`, "g"))].reduce(
      (n, m) => n + Number(m[1]),
      0,
    );
  return { total: sum("tests"), failed: sum("failures") + sum("errors") };
}

const now = new Date();
const minutes = Math.round(((now.getTime() / 1000 - Number(start)) / 60) * 100) / 100;
const tests = countTests();
const line = {
  schema: "devlog.v1",
  type: "ci",
  at: isoLima(now),
  branch: git("rev-parse", "--abbrev-ref", "HEAD"),
  sha: git("rev-parse", "--short", "HEAD"),
  target,
  conclusion: code === "0" ? "success" : "failure",
  minutes,
  failed_step: code === "0" ? null : failedStep || null,
  tests_total: tests.total,
  tests_failed: tests.failed,
};
appendFileSync(join(repoRoot, "devlog", "ci.jsonl"), JSON.stringify(line) + "\n");
console.log(`devlog/ci.jsonl += ${target} ${line.conclusion} (${minutes} min)`);
