// Interim conformance runner (ADR-0011, revisable-por-miguel): the vendored suite's logic with the
// in-process hurl-lite runner instead of the hurl binary, whose download waits on Miguel.
//   node scripts/conformance-lite.ts --oracle            validates hurl-lite on the reference oracle
//   node scripts/conformance-lite.ts --oracle --fault X  must FAIL for every KNOWN_FAULTS entry
//   node scripts/conformance-lite.ts [--suite base|cs|all] [--only prefix]   runs against our server
// Same post-file checks as contract/katajam-spec/scripts/conformance.ts: CloudEvents against
// events.schema.json, unique ids, per-subject order, CS3 HMAC, every AsyncAPI type observed, and
// the prod-mode files against a second instance started without test mode.
import { createHmac } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { parseArgs } from "node:util";
import { parse } from "yaml";
import { createAjv, validate } from "../contract/katajam-spec/scripts/lib/schemas.ts";
import { runHurlFile } from "./lib/hurl-lite.ts";

const BASE_SCENARIOS = 46;
const CS3_TEST_SECRET = "whsec-katajam-test-vector-000000000000";
const spec = join(import.meta.dirname, "..", "contract", "katajam-spec");

const { values } = parseArgs({
  options: {
    suite: { type: "string", default: "all" },
    oracle: { type: "boolean", default: false },
    only: { type: "string" },
    // Oracle only: seed a known fault (suite-mutation); the run must then FAIL.
    fault: { type: "string", multiple: true },
  },
});

const hurlFiles = (dir: string) =>
  readdirSync(dir)
    .filter((f) => f.endsWith(".hurl"))
    .sort()
    .map((f) => join(dir, f));
const hurlDir = join(spec, "conformance", "hurl");
const base = hurlFiles(hurlDir);
const cs = readdirSync(join(spec, "change-scenarios"))
  .filter((d) => /^CS\d$/.test(d))
  .sort()
  .flatMap((d) => hurlFiles(join(spec, "change-scenarios", d)));
const prod = hurlFiles(join(hurlDir, "prod-mode"));
if (!values.only && base.length !== BASE_SCENARIOS) {
  console.error(`expected ${BASE_SCENARIOS} base scenarios, found ${base.length}`);
  process.exit(1);
}

const closers: (() => Promise<void>)[] = [];
async function start(port: number, testMode: boolean): Promise<string> {
  if (values.oracle) {
    const { createOracle, listen } =
      await import("../contract/katajam-spec/reference/src/server.ts");
    const oracle = createOracle({ testMode, faults: values.fault ?? [] });
    await listen(oracle, port);
    closers.push(
      () =>
        new Promise((res) => {
          oracle.server.closeAllConnections();
          oracle.server.close(() => res());
        }),
    );
  } else {
    // same contract as scripts/conformance.ts; a variable path so this type-checks before apps/server
    const serverModule = "../apps/server/main.ts";
    const { createServer } = (await import(serverModule)) as {
      createServer(o: { testMode: boolean; store: "pglite" | "memory" }): Promise<{
        listen(port: number): Promise<void>;
        close(): Promise<void>;
      }>;
    };
    const server = await createServer({ testMode, store: "memory" });
    await server.listen(port);
    closers.push(() => server.close());
  }
  return `http://127.0.0.1:${port}`;
}

const [port, prodPort] = values.oracle ? [21890, 21891] : [21800, 21801];
const target = await start(port, true);
const prodTarget = await start(prodPort, false);
const selected = values.suite === "base" ? base : values.suite === "cs" ? cs : [...base, ...cs];
const files = values.only ? selected.filter((f) => basename(f).startsWith(values.only!)) : selected;
console.log(
  `hurl-lite: ${files.length} files against ${values.oracle ? "oracle" : "cqrs-es"} ${target}`,
);

const ajv = createAjv();
const seenTypes = new Set<string>();
let eventsChecked = 0;
let deliveriesVerified = 0;
const problems: string[] = [];

async function checkEvents(file: string): Promise<void> {
  type Logged = { seq: number; event: { id: string; type: string; subject: string } };
  const log = (await (await fetch(`${target}/__test__/events`)).json()) as { data: Logged[] };
  const ids = new Set<string>();
  const lastBySubject = new Map<string, number>();
  let prev = 0;
  const f = basename(file);
  for (const { seq, event } of log.data) {
    eventsChecked++;
    seenTypes.add(event.type);
    const errs = validate(ajv, "events.schema.json", event);
    if (errs.length) problems.push(`${f}: event seq ${seq} invalid: ${errs.join("; ")}`);
    if (ids.has(event.id)) problems.push(`${f}: duplicate event id ${event.id}`);
    ids.add(event.id);
    if (seq <= prev) problems.push(`${f}: seq ${seq} is not increasing`);
    prev = seq;
    if (seq <= (lastBySubject.get(event.subject) ?? 0))
      problems.push(`${f}: events of subject ${event.subject} out of order`);
    lastBySubject.set(event.subject, seq);
  }
  if (/cs3-02/.test(f)) {
    type Delivery = { headers: Record<string, string>; body: string };
    const { data } = (await (await fetch(`${target}/__test__/webhook-deliveries`)).json()) as {
      data: Delivery[];
    };
    for (const d of data) {
      const m = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(d.headers["katajam-signature"] ?? "");
      const want = m
        ? createHmac("sha256", CS3_TEST_SECRET).update(`${m[1]}.${d.body}`).digest("hex")
        : "";
      if (!m || m[2] !== want) problems.push("cs3-02: webhook signature does not verify");
      else deliveriesVerified++;
    }
    if (data.length === 0) problems.push("cs3-02: no webhook delivery to verify");
  }
}

let passed = 0;
const failed: string[] = [];
for (const file of files) {
  const r = await runHurlFile(file, target);
  if (!r.ok) {
    failed.push(`${basename(file)}: ${r.failure}`);
    continue;
  }
  passed++;
  await checkEvents(file);
}

const asyncapi = parse(readFileSync(join(spec, "asyncapi", "katajam.asyncapi.yaml"), "utf8")) as {
  components: { messages: Record<string, { "x-cloudevents-type": string }> };
};
const allTypes = Object.values(asyncapi.components.messages).map((m) => m["x-cloudevents-type"]);
if (values.suite === "all" && !values.only)
  for (const t of allTypes) if (!seenTypes.has(t)) problems.push(`event type never observed: ${t}`);

let prodOk = true;
if (values.suite !== "cs" && !values.only)
  for (const file of prod) {
    const r = await runHurlFile(file, prodTarget);
    if (!r.ok) {
      prodOk = false;
      failed.push(`prod-mode/${basename(file)}: ${r.failure}`);
    }
  }

for (const c of closers) await c();
for (const f of failed) console.error(`  FAIL ${f}`);
for (const p of problems) console.error(`  FAIL ${p}`);
const ok = failed.length === 0 && problems.length === 0 && eventsChecked > 0 && prodOk;
const summary = {
  runner: "hurl-lite",
  target: values.oracle ? "reference-oracle" : "cqrs-es",
  suite: values.suite,
  files: files.length,
  filesPassed: passed,
  passed: ok,
  eventsChecked,
  eventTypesObserved: seenTypes.size,
  eventTypesTotal: allTypes.length,
  webhookSignaturesVerified: deliveriesVerified,
  prodModeChecked: values.suite !== "cs" && !values.only,
};
const out = join(import.meta.dirname, "..", "reports", values.oracle ? "oracle-lite" : "cqrs-es");
mkdirSync(out, { recursive: true });
writeFileSync(join(out, "conformance-lite-summary.json"), JSON.stringify(summary, null, 2) + "\n");
console.log(
  `${passed}/${files.length} files, ${eventsChecked} events, ${seenTypes.size}/${allTypes.length} types, ` +
    `${deliveriesVerified} signatures; ${ok ? "conformance-lite OK" : "conformance-lite FAILED"}`,
);
process.exit(ok ? 0 : 1);
