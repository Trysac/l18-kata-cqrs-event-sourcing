// Runs the vendored KataJam acceptance suite (contract/katajam-spec, spec-v1.0.0) against the
// event-sourced server, started in process twice: in test mode (21800) and without it (21801,
// prod-mode check). Reports land in reports/cqrs-es/.
//   node scripts/conformance.ts [--suite base|cs|all] [--store pglite|memory]
// Against running servers instead (docker-phase: the compose stack on PostgreSQL):
//   node scripts/conformance.ts --suite all --target http://127.0.0.1:21853 --prod-target http://127.0.0.1:21850
// (or KATA_CONFORMANCE_TARGET / KATA_CONFORMANCE_PROD_TARGET). Reports then land in
// reports/cqrs-es-target/ so they never overwrite the in-process run.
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
    target: { type: "string", default: process.env.KATA_CONFORMANCE_TARGET },
    "prod-target": { type: "string", default: process.env.KATA_CONFORMANCE_PROD_TARGET },
  },
});
const external = values.target !== undefined;
if (external && values["prod-target"] === undefined) {
  console.error("--target needs --prod-target (the same kata without test mode)");
  process.exit(2);
}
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

const none = async () => undefined;
const closeTest = external ? none : await start(true, PORTS[0]);
const closeProd = external ? none : await start(false, PORTS[1]);
const target = values.target ?? `http://127.0.0.1:${PORTS[0]}`;
const prodTarget = values["prod-target"] ?? `http://127.0.0.1:${PORTS[1]}`;
const spec = join(repoRoot, "contract", "katajam-spec");
const out = join(repoRoot, "reports", external ? "cqrs-es-target" : "cqrs-es");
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
        target,
        "--prod-target",
        prodTarget,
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
