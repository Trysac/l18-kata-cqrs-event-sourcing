// Runs the black-box acceptance suite with Hurl (R1 format: `hurl --test`, one file at a time).
//   node scripts/conformance.ts --suite base|cs|all [--target URL --prod-target URL | --skip-prod-mode]
// Without --target it starts the reference oracle in process on 127.0.0.1:29200 (test mode) and a
// second one without test mode on 29202 for the prod-mode check (test endpoints must be 404).
//
// After EVERY file (each one starts with /__test__/reset) it reads GET /__test__/events and
// validates each CloudEvent against schemas/events.schema.json, checks unique ids and per-subject
// order, and recomputes the HMAC of the CS3 webhook deliveries made with the published test
// secret. At the end every event type of the AsyncAPI document must have been observed.
import { spawn } from "node:child_process";
import { createHmac } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, join, relative } from "node:path";
import { parseArgs } from "node:util";
import { parse } from "yaml";
import { createAjv, validate } from "./lib/schemas.ts";
import { hurlBinary, repoRoot } from "./lib/tools.ts";

export const BASE_SCENARIOS = 46;
/** Published CS3 test secret (change-scenarios/CS3/issue.md); cs3-02 subscribes with it. */
const CS3_TEST_SECRET = "whsec-katajam-test-vector-000000000000";

const { values } = parseArgs({
  options: {
    suite: { type: "string", default: "all" },
    target: { type: "string" },
    "prod-target": { type: "string" },
    "skip-prod-mode": { type: "boolean", default: false },
    junit: { type: "string", default: "reports/junit-conformance.xml" },
    // Development aid: run only files whose name starts with this prefix (skips the count check).
    only: { type: "string" },
  },
});

const hurlDir = join(repoRoot, "conformance", "hurl");
const base = readdirSync(hurlDir)
  .filter((f) => f.endsWith(".hurl"))
  .sort()
  .map((f) => join(hurlDir, f));
const cs = readdirSync(join(repoRoot, "change-scenarios"))
  .filter((d) => /^CS\d$/.test(d))
  .sort()
  .flatMap((d) =>
    readdirSync(join(repoRoot, "change-scenarios", d))
      .filter((f) => f.endsWith(".hurl"))
      .sort()
      .map((f) => join(repoRoot, "change-scenarios", d, f)),
  );
const prod = readdirSync(join(hurlDir, "prod-mode"))
  .filter((f) => f.endsWith(".hurl"))
  .map((f) => join(hurlDir, "prod-mode", f));

if (!values.only && base.length !== BASE_SCENARIOS) {
  console.error(`expected ${BASE_SCENARIOS} base scenarios, found ${base.length}`);
  process.exit(1);
}
if (values.target && !values["prod-target"] && !values["skip-prod-mode"]) {
  console.error(
    "--target needs --prod-target <url of the same kata started WITHOUT KATAJAM_TEST_MODE>, " +
      "or --skip-prod-mode to skip that check explicitly (it is then reported as not run).",
  );
  process.exit(2);
}

const closers: (() => Promise<void>)[] = [];
async function startOracle(port: number, testMode: boolean): Promise<string> {
  const { createOracle, listen } = await import("../reference/src/server.ts");
  const oracle = createOracle({ testMode });
  await listen(oracle, port);
  closers.push(
    () =>
      new Promise((res) => {
        oracle.server.closeAllConnections();
        oracle.server.close(() => res());
      }),
  );
  return `http://127.0.0.1:${port}`;
}

const target = values.target ?? (await startOracle(29200, true));
const prodTarget =
  values["prod-target"] ?? (values.target ? null : await startOracle(29202, false));

const selected = values.suite === "base" ? base : values.suite === "cs" ? cs : [...base, ...cs];
const files = values.only ? selected.filter((f) => basename(f).startsWith(values.only!)) : selected;
mkdirSync(join(repoRoot, "reports"), { recursive: true });
console.log(`running ${files.length} Hurl files against ${target}`);

// Asynchronous on purpose: the oracle may run in this same process, so blocking the event loop
// (execFileSync) would deadlock Hurl against it (devlog E003). Hurl appends to the JUnit file,
// which accumulates one <testcase> per file across the per-file runs.
function hurl(list: string[], baseUrl: string, junit: string): Promise<boolean> {
  const args = [
    "--test",
    "--jobs",
    "1",
    "--variable",
    `base_url=${baseUrl}`,
    "--report-junit",
    junit,
  ];
  return new Promise((resolve) => {
    const child = spawn(hurlBinary(), [...args, ...list.map((f) => relative(repoRoot, f))], {
      cwd: repoRoot,
      stdio: ["ignore", "inherit", "inherit"],
    });
    child.on("error", (e) => {
      console.error(`could not run hurl: ${e.message}`);
      resolve(false);
    });
    child.on("exit", (code) => resolve(code === 0));
  });
}

interface Logged {
  seq: number;
  event: { id: string; type: string; subject: string };
}
interface Delivery {
  headers: Record<string, string>;
  body: string;
}

const ajv = createAjv();
const seenTypes = new Set<string>();
let eventsChecked = 0;
let eventsInvalid = 0;
let deliveriesVerified = 0;
const problems: string[] = [];

async function checkEvents(file: string): Promise<void> {
  const log = (await (await fetch(`${target}/__test__/events`)).json()) as { data: Logged[] };
  const ids = new Set<string>();
  const lastSeqBySubject = new Map<string, number>();
  let prevSeq = 0;
  for (const { seq, event } of log.data) {
    eventsChecked++;
    seenTypes.add(event.type);
    const errs = validate(ajv, "events.schema.json", event);
    if (errs.length) {
      eventsInvalid++;
      problems.push(
        `${basename(file)}: event seq ${seq} violates events.schema.json: ${errs.join("; ")}`,
      );
    }
    if (ids.has(event.id)) problems.push(`${basename(file)}: duplicate event id ${event.id}`);
    ids.add(event.id);
    if (seq <= prevSeq) problems.push(`${basename(file)}: seq ${seq} is not increasing`);
    prevSeq = seq;
    const last = lastSeqBySubject.get(event.subject) ?? 0;
    if (seq <= last)
      problems.push(`${basename(file)}: events of subject ${event.subject} out of order`);
    lastSeqBySubject.set(event.subject, seq);
  }
  if (/cs3-02/.test(basename(file))) {
    const res = await fetch(`${target}/__test__/webhook-deliveries`);
    const { data } = (await res.json()) as { data: Delivery[] };
    for (const d of data) {
      const m = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(d.headers["katajam-signature"] ?? "");
      const expected = m
        ? createHmac("sha256", CS3_TEST_SECRET).update(`${m[1]}.${d.body}`).digest("hex")
        : "";
      if (!m || m[2] !== expected)
        problems.push(`cs3-02: webhook signature does not verify with the test secret`);
      else deliveriesVerified++;
    }
    if (data.length === 0) problems.push("cs3-02: no webhook delivery to verify");
  }
}

rmSync(join(repoRoot, values.junit!), { force: true });
let ok = true;
for (const file of files) {
  if (!(await hurl([file], target, values.junit!))) {
    ok = false;
    continue;
  }
  await checkEvents(file);
}

// every event type of the published language must be observed somewhere in the full suite
const asyncapi = parse(
  readFileSync(join(repoRoot, "asyncapi", "katajam.asyncapi.yaml"), "utf8"),
) as {
  components: { messages: Record<string, { "x-cloudevents-type": string }> };
};
const allTypes = Object.values(asyncapi.components.messages).map((m) => m["x-cloudevents-type"]);
const unseen =
  values.suite === "all" && !values.only ? allTypes.filter((t) => !seenTypes.has(t)) : [];
for (const t of unseen) problems.push(`event type never observed by the suite: ${t}`);
for (const p of problems) console.error(`  FAIL ${p}`);
console.log(
  `event conformance: ${eventsChecked} CloudEvents checked in ${files.length} files, ${eventsInvalid} invalid, ` +
    `${seenTypes.size}/${allTypes.length} types observed, ${deliveriesVerified} webhook signatures verified`,
);
if (problems.length || eventsChecked === 0) ok = false;

let prodModeChecked = false;
if (ok && prodTarget && values.suite !== "cs") {
  rmSync(join(repoRoot, "reports", "junit-conformance-prod.xml"), { force: true });
  ok = await hurl(prod, prodTarget, "reports/junit-conformance-prod.xml");
  prodModeChecked = true;
} else if (values["skip-prod-mode"]) {
  console.warn("prod-mode check NOT run (--skip-prod-mode)");
}

writeFileSync(
  join(repoRoot, "reports", "conformance-summary.json"),
  JSON.stringify(
    {
      target,
      suite: values.suite,
      files: files.length,
      passed: ok,
      eventsChecked,
      eventsInvalid,
      eventTypesObserved: seenTypes.size,
      eventTypesTotal: allTypes.length,
      webhookSignaturesVerified: deliveriesVerified,
      prodModeChecked,
    },
    null,
    2,
  ) + "\n",
);

for (const close of closers) await close();
console.log(ok ? `conformance OK (${files.length} scenarios + prod-mode)` : "conformance FAILED");
process.exit(ok ? 0 : 1);
