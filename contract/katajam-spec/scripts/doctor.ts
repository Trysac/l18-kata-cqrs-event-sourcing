// `make doctor`: explains what is installed, what is missing and what waits on Miguel.
// It never fails silently: every line says ok / missing / pending and how to fix it.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { hurlBinary, hurlVersion, k6Binary, repoRoot } from "./lib/tools.ts";

type Status = "ok" | "missing" | "pending";
const rows: [Status, string, string][] = [];
const add = (s: Status, what: string, fix: string) => rows.push([s, what, fix]);
const version = (cmd: string, args: string[]) => {
  try {
    return execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
      .split("\n")[0]!
      .trim();
  } catch {
    return null;
  }
};

const node = process.versions.node;
add(
  Number(node.split(".")[0]) >= 24 ? "ok" : "missing",
  `Node.js ${node}`,
  "install Node.js 24 LTS or newer",
);
add(
  existsSync(join(repoRoot, "node_modules")) ? "ok" : "missing",
  "dependencies (node_modules)",
  "make setup",
);
const hurl = hurlVersion(hurlBinary());
add(
  hurl ? "ok" : "missing",
  `Hurl: ${hurl ?? "not found"}`,
  "make setup (downloads the pinned Hurl into .tools/)",
);
const k6 = version(k6Binary(), ["version"]);
add(
  k6 ? "ok" : "missing",
  `k6: ${k6 ?? "not found"}`,
  "make load-smoke downloads it on Windows; elsewhere set K6_BIN",
);
for (const [tool, args, fix] of [
  ["gitleaks", ["version"], "install gitleaks (secret scan in make ci)"],
  ["osv-scanner", ["--version"], "install osv-scanner (dependency scan in make ci)"],
  ["semgrep", ["--version"], "install semgrep (SAST in make ci)"],
] as const) {
  const v = version(tool, [...args]);
  add(v ? "ok" : "missing", `${tool}: ${v ?? "not found"}`, fix);
}
add(
  existsSync(join(repoRoot, ".git", "hooks", "pre-push")) ? "ok" : "missing",
  "pre-push hook (runs make ci)",
  "make setup",
);
add(
  version("docker", ["--version"]) ? "pending" : "missing",
  "Docker: not authorized in this phase",
  "odd/tasks/docker-phase.md (needs Miguel)",
);
add(
  process.env.PORTFOLIO_DOMAIN ? "ok" : "pending",
  "PORTFOLIO_DOMAIN (site subdomain katajam-spec.<domain>)",
  "docs/handoff/miguel-checklist.md",
);
add(
  process.env.CLOUDFLARE_API_TOKEN ? "ok" : "pending",
  "CLOUDFLARE_API_TOKEN for make deploy",
  "docs/handoff/miguel-checklist.md",
);
add(
  process.env.CLOUDFLARE_ACCOUNT_ID ? "ok" : "pending",
  "CLOUDFLARE_ACCOUNT_ID for make deploy",
  "docs/handoff/miguel-checklist.md",
);

for (const [s, what, fix] of rows)
  console.log(`${s.padEnd(8)} ${what}${s === "ok" ? "" : `  ->  ${fix}`}`);
const missing = rows.filter(([s]) => s === "missing").length;
console.log(
  `\n${missing} missing, ${rows.filter(([s]) => s === "pending").length} pending on Miguel`,
);
process.exit(missing ? 1 : 0);
