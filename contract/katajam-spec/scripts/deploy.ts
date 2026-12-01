// `make deploy`: publishes site/dist to Cloudflare Pages (project katajam-spec) with Wrangler,
// served at https://katajam-spec.<PORTFOLIO_DOMAIN>. Stops with a clear message when the
// configuration that only Miguel can provide is missing (docs/handoff/miguel-checklist.md).
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { repoRoot } from "./lib/tools.ts";

const missing = ["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID", "PORTFOLIO_DOMAIN"].filter(
  (k) => !process.env[k],
);
if (missing.length) {
  console.error(`make deploy stopped: missing ${missing.join(", ")}.`);
  console.error("See docs/handoff/miguel-checklist.md (section 'Keys and accounts').");
  process.exit(2);
}
if (!existsSync(join(repoRoot, "site", "dist", "index.html"))) {
  console.error("site/dist is empty: run make site first.");
  process.exit(2);
}
const res = spawnSync(
  "npx",
  [
    "-y",
    "wrangler@4.158.0", // exact pin (security review M2); see docs/deploy.md
    "pages",
    "deploy",
    "site/dist",
    "--project-name",
    "katajam-spec",
    "--branch",
    "main",
  ],
  { cwd: repoRoot, stdio: "inherit", shell: process.platform === "win32" },
);
if (res.status === 0) {
  console.log(
    `deployed; custom domain: https://katajam-spec.${process.env.PORTFOLIO_DOMAIN} (set once in the Pages project)`,
  );
}
process.exit(res.status ?? 1);
