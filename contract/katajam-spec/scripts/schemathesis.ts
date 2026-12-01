// `make schemathesis`: property-based contract testing of the OpenAPI document against a target
// (default: the reference oracle in process on 127.0.0.1:29206), with Schemathesis via `uvx`
// (project-local, nothing installed globally). Writes reports/schemathesis-summary.json.
//   node scripts/schemathesis.ts [--target URL] [--max-examples N]
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { repoRoot } from "./lib/tools.ts";

export const SCHEMATHESIS_VERSION = "4.33.4";

const { values } = parseArgs({
  options: {
    target: { type: "string" },
    "max-examples": { type: "string", default: "25" },
  },
});

let base = values.target;
let stop: (() => void) | undefined;
if (!base) {
  const { createOracle, listen } = await import("../reference/src/server.ts");
  const o = createOracle({ testMode: false });
  await listen(o, 29206);
  base = "http://127.0.0.1:29206";
  stop = () => {
    o.server.closeAllConnections();
    o.server.close();
  };
}

// An organizer token so the authenticated operations are exercised beyond 401.
const tokenRes = await fetch(`${base}/api/v1/auth/demo-token`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ role: "organizer", handle: "schemathesis-org" }),
});
const { accessToken } = (await tokenRes.json()) as { accessToken: string };

let output = "";
const code = await new Promise<number>((resolve) => {
  const child = spawn(
    "uvx",
    [
      `schemathesis@${SCHEMATHESIS_VERSION}`,
      "run",
      "openapi/katajam.openapi.yaml",
      "--url",
      base!,
      "--checks",
      "not_a_server_error,status_code_conformance,content_type_conformance,response_schema_conformance",
      "--max-examples",
      values["max-examples"]!,
      "--exclude-tag",
      "test-mode",
      "--seed",
      "2027",
      "--no-color",
      "--header",
      `Authorization: Bearer ${accessToken}`,
    ],
    {
      cwd: repoRoot,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8" },
    },
  );
  const collect = (d: Buffer) => {
    output += d.toString();
    process.stdout.write(d);
  };
  child.stdout.on("data", collect);
  child.stderr.on("data", collect);
  child.on("error", (e) => {
    console.error(`could not run uvx schemathesis: ${e.message}`);
    resolve(2);
  });
  child.on("exit", (c) => resolve(c ?? 1));
});
stop?.();

const cases = Number(/(\d+) generated/.exec(output)?.[1] ?? NaN);
const failures = Number(/(\d+) failures?/i.exec(output)?.[1] ?? (code === 0 ? 0 : NaN));
mkdirSync(join(repoRoot, "reports"), { recursive: true });
writeFileSync(
  join(repoRoot, "reports", "schemathesis-summary.json"),
  JSON.stringify(
    {
      tool: `schemathesis ${SCHEMATHESIS_VERSION}`,
      target: base,
      exitCode: code,
      failures,
      cases: Number.isNaN(cases) ? null : cases,
    },
    null,
    2,
  ) + "\n",
);
console.log(
  `schemathesis: exit ${code}, ${Number.isNaN(failures) ? "unknown" : failures} failures`,
);
process.exit(code === 0 ? 0 : 1);
