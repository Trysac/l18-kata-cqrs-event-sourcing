// `make docker-phase` (odd/tasks/docker-phase.md). Docker was authorized by Miguel for the
// development laptop on 2026-12-17 (AUTHORIZED below; before that this target exited 1).
// Steps: secrets -> compose stack (compose.yaml + compose.test.yaml, project l18-dp) ->
// D1 contract tests on PostgreSQL 17 -> acceptance suite against the stack -> D2 stack checks
// (Mailpit, Jaeger) -> optional D3 load (--load) and D4 volume (--volume) -> teardown (down -v and
// the locally built image), unless --keep. Cross-platform: make on Windows has no inline env vars.
//   node scripts/docker-phase.mjs [--load] [--volume] [--keep]
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import { spawnSync } from "node:child_process";

export const AUTHORIZED = { by: "Miguel", on: "2026-12-17", scope: "development laptop" };

const root = join(import.meta.dirname, "..");
const args = new Set(process.argv.slice(2));
const compose = ["compose", "-f", "compose.yaml", "-f", "compose.test.yaml"];
const pgEnv = {
  KATA_PG_TEST_URL: "postgres://l18@127.0.0.1:21840/l18_unit",
  KATA_PG_TEST_PASSWORD_FILE: join(root, "deploy", "secrets", "pg_owner.password"),
};
// laptop-wide lock around acceptance runs (shared with the other katas' conformance runs)
const LOCK = process.env.KATA_CONFORMANCE_LOCK;

const run = (cmd, argv, env = {}) =>
  spawnSync(cmd, argv, {
    cwd: root,
    stdio: "inherit",
    env: { ...process.env, ...env },
    shell: process.platform === "win32",
  }).status ?? 1;

const sleep = (ms) => new Promise((r) => globalThis.setTimeout(r, ms));
async function withLock(fn) {
  if (!LOCK) return fn();
  for (;;) {
    try {
      mkdirSync(LOCK);
      break;
    } catch {
      await sleep(15_000);
    }
  }
  writeFileSync(join(LOCK, "owner"), `l18-kata-cqrs-event-sourcing ${new Date().toISOString()}\n`);
  try {
    return await fn();
  } finally {
    rmSync(LOCK, { recursive: true, force: true });
  }
}

async function stackChecks() {
  const get = async (url) => (await globalThis.fetch(url)).json();
  const mail = await get("http://127.0.0.1:21851/api/v1/messages?limit=1");
  const services = await get("http://127.0.0.1:21852/api/services");
  const traces = await get(
    "http://127.0.0.1:21852/api/traces?service=l18-kata-cqrs-event-sourcing-test&limit=100&lookback=1h",
  );
  const result = {
    mailpitMessages: mail.total,
    jaegerServices: services.data,
    jaegerTracesSampled: traces.data.length,
  };
  process.stdout.write(`D2 stack checks: ${JSON.stringify(result)}\n`);
  mkdirSync(join(root, "reports", "docker-phase"), { recursive: true });
  writeFileSync(
    join(root, "reports", "docker-phase", "stack.json"),
    JSON.stringify(result, null, 2),
  );
  return result.mailpitMessages > 0 && result.jaegerTracesSampled > 0 ? 0 : 1;
}

process.stdout.write(`docker phase authorized: ${JSON.stringify(AUTHORIZED)}\n`);
let rc = run("node", ["scripts/compose-secrets.mjs"]);
if (rc === 0)
  rc = run("docker", [...compose, "up", "-d", "--build", "--wait", "--wait-timeout", "240"]);
const step = async (name, fn) => {
  if (rc !== 0) return;
  process.stdout.write(`==> ${name}\n`);
  rc = await fn();
  if (rc !== 0) process.stderr.write(`docker phase: step '${name}' failed\n`);
};
await step("D1 contract tests on PostgreSQL 17", () =>
  run(
    "node",
    [
      "node_modules/vitest/vitest.mjs",
      "run",
      "--no-file-parallelism",
      "packages/eventstore/test/event-store.contract.test.ts",
      "test/postgres/postgres.test.ts",
    ],
    pgEnv,
  ),
);
await step("acceptance suite against the stack", () =>
  withLock(() =>
    run("node", [
      "scripts/conformance.ts",
      "--suite",
      "all",
      "--target",
      "http://127.0.0.1:21853",
      "--prod-target",
      "http://127.0.0.1:21850",
    ]),
  ),
);
await step("D2 stack checks (Mailpit, Jaeger)", stackChecks);
if (args.has("--load"))
  await step("D3 judging-rush load", () =>
    run("node", ["scripts/docker-load.ts", "--out", "reports/docker-phase/load.json"]),
  );
if (args.has("--volume"))
  await step("D4 volume on PostgreSQL", () =>
    run(
      "node",
      [
        "--max-old-space-size=8192",
        "scripts/volume.ts",
        "--store",
        "postgres",
        "--out",
        "reports/docker-phase/volume-postgres.json",
      ],
      pgEnv,
    ),
  );
if (!args.has("--keep")) {
  run("docker", [...compose, "down", "-v", "--remove-orphans"]);
  run("docker", ["image", "rm", "l18-dp-server:local"]);
}
process.exit(rc);
