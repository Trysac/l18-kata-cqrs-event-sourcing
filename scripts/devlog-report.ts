// `make report`: aggregates devlog/*.jsonl (devlog.v1) and git into docs/development-report.md
// plus simple SVG charts in docs/img/. Reads only local files; no network.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { repoRoot } from "./lib/tools.ts";

type Row = Record<string, unknown>;
const jsonl = (name: string): Row[] => {
  const p = join(repoRoot, "devlog", name);
  if (!existsSync(p)) return [];
  return readFileSync(p, "utf8")
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as Row);
};
const sessions = jsonl("sessions.jsonl");
const errors = jsonl("errors.jsonl");
const phases = jsonl("phases.jsonl");
const ci = jsonl("ci.jsonl");
const git = (...a: string[]) => execFileSync("git", a, { cwd: repoRoot, encoding: "utf8" }).trim();
const commits = git("log", "--pretty=%h %ad %s", "--date=short").split("\n").filter(Boolean);
const adrs = readdirSync(join(repoRoot, "docs", "adr")).filter((f) => /^\d{4}-.*\.md$/.test(f));
const tasksText = readdirSync(join(repoRoot, "odd", "tasks"))
  .map((f) => readFileSync(join(repoRoot, "odd", "tasks", f), "utf8"))
  .join("\n");
const needsOpen = (tasksText.match(/\| needs-miguel \(/g) ?? []).length;

const sum = (rows: Row[], k: string) =>
  rows.reduce((n, r) => n + (typeof r[k] === "number" ? (r[k] as number) : 0), 0);
const tok = (r: Row, k: string) => (r.tokens as Record<string, number> | undefined)?.[k] ?? 0;
const minutes = sum(sessions, "minutes");
const by = (rows: Row[], k: string) => {
  const m = new Map<string, number>();
  for (const r of rows) m.set(String(r[k]), (m.get(String(r[k])) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
};
const ciRuns = ci.filter((r) => r.target === "ci");
const greenFirst = (() => {
  // a "first attempt" is the first ci run of each commit (sha)
  const firsts = new Map<string, Row>();
  for (const r of ciRuns) if (!firsts.has(String(r.sha))) firsts.set(String(r.sha), r);
  const list = [...firsts.values()];
  return list.length
    ? Math.round((list.filter((r) => r.conclusion === "success").length / list.length) * 100)
    : 0;
})();
const fixTimes = errors
  .map((e) => e.minutes_to_fix)
  .filter((x): x is number => typeof x === "number");
const meanFix = fixTimes.length
  ? (fixTimes.reduce((a, b) => a + b, 0) / fixTimes.length).toFixed(1)
  : "n/a";
const recurrences = errors.filter((e) => e.recurrence_of).length;
const lastTests = [...ci]
  .reverse()
  .find((r) => typeof r.tests_total === "number" && r.conclusion === "success");

// ---------------------------------------------------------------- SVG charts
mkdirSync(join(repoRoot, "docs", "img"), { recursive: true });
function bars(title: string, data: [string, number][], file: string): void {
  const h = 26;
  const max = Math.max(1, ...data.map((d) => d[1]));
  const height = data.length * h + 40;
  const rows = data
    .map(([label, v], i) => {
      const w = (v / max) * 300;
      const y = 30 + i * h;
      return `<text x="0" y="${y + 14}" font-size="12">${label}</text><rect x="170" y="${y}" width="${w.toFixed(1)}" height="18" rx="3" fill="#f2b134"/><text x="${(176 + w).toFixed(1)}" y="${y + 14}" font-size="12">${v}</text>`;
    })
    .join("");
  writeFileSync(
    join(repoRoot, "docs", "img", file),
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 520 ${height}" font-family="system-ui, sans-serif" fill="#16130f" role="img" aria-label="${title}"><rect width="520" height="${height}" fill="#f8f4ec"/><text x="0" y="16" font-size="14" font-weight="700">${title}</text>${rows}</svg>\n`,
  );
}
function timeline(file: string): void {
  const w = 520;
  const n = Math.max(1, ciRuns.length);
  const step = (w - 20) / n;
  const dots = ciRuns
    .map(
      (r, i) =>
        `<rect x="${(10 + i * step).toFixed(1)}" y="40" width="${Math.max(2, step - 2).toFixed(1)}" height="24" fill="${r.conclusion === "success" ? "#0f7d6e" : "#b3261e"}"><title>${String(r.at)} ${String(r.conclusion)} ${String(r.failed_step ?? "")}</title></rect>`,
    )
    .join("");
  writeFileSync(
    join(repoRoot, "docs", "img", file),
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} 80" font-family="system-ui, sans-serif" role="img" aria-label="make ci runs in order, green success, red failure"><rect width="${w}" height="80" fill="#f8f4ec"/><text x="10" y="24" font-size="14" font-weight="700" fill="#16130f">make ci runs (green success, red failure)</text>${dots}</svg>\n`,
  );
}
bars("Errors by category", by(errors, "category"), "errors-by-category.svg");
bars("Errors by detector", by(errors, "detected_by"), "errors-by-detector.svg");
timeline("ci-runs.svg");

// ---------------------------------------------------------------- report
const table = (head: string[], rows: (string | number)[][]) =>
  [
    `| ${head.join(" | ")} |`,
    `|${head.map(() => "---").join("|")}|`,
    ...rows.map((r) => `| ${r.join(" | ")} |`),
  ].join("\n");
const usd = sum(sessions, "cost_usd");
const tokensKnown = sessions.filter((s) => s.token_source === "ccusage").length;
const report = `# Development report — l18-kata-cqrs-event-sourcing

Generated by \`scripts/devlog-report.ts\` from \`devlog/\` (schema \`devlog.v1\`) and git on
${new Date().toISOString().slice(0, 10)}. Figures are measured; token cost is API-equivalent
(\`ccusage\`), not an invoice.

## Totals

${table(
  ["Metric", "Value"],
  [
    ["Sessions", sessions.length],
    ["Hours of work", (minutes / 60).toFixed(1)],
    [
      "Tokens in / out",
      `${sessions.reduce((n, s) => n + tok(s, "input"), 0).toLocaleString("en")} / ${sessions.reduce((n, s) => n + tok(s, "output"), 0).toLocaleString("en")}`,
    ],
    [
      "Tokens cache creation / read",
      `${sessions.reduce((n, s) => n + tok(s, "cache_creation"), 0).toLocaleString("en")} / ${sessions.reduce((n, s) => n + tok(s, "cache_read"), 0).toLocaleString("en")}`,
    ],
    ["Cost, API-equivalent (USD)", tokensKnown ? usd.toFixed(2) : "unavailable"],
    ["Commits", commits.length],
    ["Errors recorded", errors.length],
    ["Mean time to fix (min)", meanFix],
    ["Recurrences", `${recurrences} of ${errors.length}`],
    [
      "Local validations (make ci)",
      `${ciRuns.length} runs, ${ciRuns.filter((r) => r.conclusion === "success").length} green`,
    ],
    ["Green on the first run of a commit", `${greenFirst} %`],
    ["Tests in the last green run", lastTests ? String(lastTests.tests_total) : "n/a"],
    ["ADRs", adrs.length],
    ["needs-miguel open", needsOpen],
  ],
)}

## By phase

${
  phases.length
    ? table(
        ["Phase", "Minutes", "Sessions", "Errors", "Tests", "Coverage %", "Exit"],
        phases.map((p) => [
          String(p.phase),
          String(p.minutes),
          String(p.sessions),
          String(p.errors),
          String(p.tests_total),
          String(p.coverage_pct),
          String(p.exit_criteria),
        ]),
      )
    : "No phase closed yet."
}

## Sessions

${
  sessions.length
    ? table(
        ["Id", "Start", "Minutes", "Phase", "Tasks", "Tokens out", "USD", "Source"],
        sessions.map((s) => [
          String(s.id),
          String(s.start),
          String(s.minutes),
          String(s.phase),
          ((s.tasks_done as string[]) ?? []).join(", "),
          tok(s, "output").toLocaleString("en"),
          typeof s.cost_usd === "number" ? (s.cost_usd as number).toFixed(2) : "-",
          String(s.token_source),
        ]),
      )
    : "No session closed yet."
}

## Errors

![Errors by category](img/errors-by-category.svg)
![Errors by detector](img/errors-by-detector.svg)

${table(
  ["Id", "Category", "Detected by", "Symptom", "Fix", "Min"],
  errors.map((e) => [
    String(e.id),
    String(e.category),
    String(e.detected_by),
    String(e.symptom).replace(/\|/g, "/"),
    String(e.fix).replace(/\|/g, "/"),
    String(e.minutes_to_fix),
  ]),
)}

## Local validation

![make ci runs](img/ci-runs.svg)

${table(
  ["Failed step", "Runs"],
  by(
    ciRuns.filter((r) => r.conclusion === "failure"),
    "failed_step",
  ),
)}

## Decisions

${adrs.map((a) => `- [${a.replace(/\.md$/, "")}](adr/${a})`).join("\n")}

## What worked and what we would improve

- **Worked:** writing an executable reference oracle before the katas exist turned the
  acceptance suite from a document into a verified artefact (59 files green, hand-derived
  rankings matched on the first run) and made it possible to measure the suite itself with
  seeded faults.
- **Worked:** pinning tools by version and SHA-256 inside the repository kept the shared PC
  untouched and removed a vulnerable installer.
- **Improve:** most lost minutes came from tooling, not from the domain: shell heredocs that
  strip backslashes and a blocking child process. Code with backslashes now goes through the
  editor only, and long-running children are always spawned asynchronously.
- **Improve:** the first \`ci.jsonl\` lines were over-counted because Hurl appends to JUnit
  files; reports are now deleted before each run and the counts cross-checked.
`;
writeFileSync(join(repoRoot, "docs", "development-report.md"), report);
console.log(
  `docs/development-report.md: ${sessions.length} sessions, ${errors.length} errors, ${ciRuns.length} ci runs`,
);
