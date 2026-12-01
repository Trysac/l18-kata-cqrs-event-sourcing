// Runs the vendored KataJam acceptance suite (contract/katajam-spec, spec-v1.0.0) against the
// event-sourced server, started in process twice: in test mode (21800) and without it (21801,
// prod-mode check). Reports land in reports/cqrs-es/.
//   node scripts/conformance.ts [--suite base|cs|all] [--store pglite|memory]
import { spawn } from "node:child_process";
import { cpSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { repoRoot } from "./lib/tools.ts";
import { appliedChangeScenarios, CHANGE_SCENARIOS } from "../packages/shared/src/kata-config.ts";

const { values } = parseArgs({
  options: {
    suite: { type: "string", default: "base" },
    store: { type: "string", default: "pglite" },
  },
});
const PORTS = [21800, 21801] as const;

async function start(testMode: boolean, port: number) {
  // the module path is a variable so this runner type-checks before apps/server exists
  const serverModule = "../apps/server/main.ts";
  const { createServer } = (await import(serverModule)) as {
    createServer(o: { testMode: boolean; store: "pglite" | "memory" }): Promise<{
      listen(port: number): Promise<void>;
      close(): Promise<void>;
    }>;
  };
  const app = await createServer({ testMode, store: values.store as "pglite" | "memory" });
  await app.listen(port);
  return app.close;
}

const closeTest = await start(true, PORTS[0]);
const closeProd = await start(false, PORTS[1]);
const spec = join(repoRoot, "contract", "katajam-spec");
const out = join(repoRoot, "reports", "cqrs-es");
mkdirSync(out, { recursive: true });

/** One run of the vendored runner; its reports are kept under reports/cqrs-es/ with a label. */
async function run(label: string, args: string[]): Promise<number> {
  const code = await new Promise<number>((resolve) => {
    const child = spawn(
      process.execPath,
      [
        join(spec, "scripts", "conformance.ts"),
        ...args,
        "--target",
        `http://127.0.0.1:${PORTS[0]}`,
        "--prod-target",
        `http://127.0.0.1:${PORTS[1]}`,
      ],
      { cwd: spec, stdio: "inherit" },
    );
    child.on("exit", (c) => resolve(c ?? 1));
  });
  const suffix = label === "base" ? "" : `-${label}`;
  for (const f of ["junit-conformance", "conformance-summary", "junit-conformance-prod"]) {
    const ext = f.startsWith("junit") ? "xml" : "json";
    try {
      cpSync(join(spec, "reports", `${f}.${ext}`), join(out, `${f}${suffix}.${ext}`));
    } catch {
      /* a failed run may not produce every report */
    }
  }
  return code;
}

const applied = appliedChangeScenarios();
let code = 0;
if (values.suite === "base") code = await run("base", ["--suite", "base"]);
else if (values.suite === "all" && applied.length === CHANGE_SCENARIOS.length)
  code = await run("base", ["--suite", "all"]);
else {
  if (values.suite === "all") code = await run("base", ["--suite", "base"]);
  for (const id of applied) {
    const c = await run(id.toLowerCase(), ["--suite", "cs", "--only", id.toLowerCase()]);
    code = code || c;
  }
}
await closeTest();
await closeProd();
process.exit(code);
