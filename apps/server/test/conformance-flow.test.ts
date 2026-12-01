// End-to-end over HTTP: the vendored Hurl suites (base, change scenarios, prod mode) run in process
// through hurl-lite against the composition root on the memory store (ADR-0011, ADR-0012).
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runHurlFile } from "../../../scripts/lib/hurl-lite.ts";
import { createServer } from "../main.ts";

const spec = join(import.meta.dirname, "..", "..", "..", "contract", "katajam-spec");
const hurlDir = join(spec, "conformance", "hurl");
const hurlFiles = (dir: string) =>
  readdirSync(dir)
    .filter((f) => f.endsWith(".hurl"))
    .sort()
    .map((f) => join(dir, f));
const base = hurlFiles(hurlDir);
const cs = readdirSync(join(spec, "change-scenarios"))
  .filter((d) => /^CS\d$/.test(d))
  .sort()
  .flatMap((d) => hurlFiles(join(spec, "change-scenarios", d)));
const prod = hurlFiles(join(hurlDir, "prod-mode"));

type Server = Awaited<ReturnType<typeof createServer>>;
let testServer: Server;
let prodServer: Server;
const TEST_URL = "http://127.0.0.1:21810";
const PROD_URL = "http://127.0.0.1:21811";

async function runAll(files: string[], url: string): Promise<string[]> {
  const failed: string[] = [];
  for (const f of files) {
    const r = await runHurlFile(f, url);
    if (!r.ok) failed.push(`${f}: ${r.failure}`);
  }
  return failed;
}

beforeAll(async () => {
  testServer = await createServer({ testMode: true, store: "memory" });
  await testServer.listen(21810);
  prodServer = await createServer({ testMode: false, store: "memory" });
  await prodServer.listen(21811);
});
afterAll(async () => {
  await testServer.close();
  await prodServer.close();
});

describe("conformance suites over HTTP (hurl-lite, memory store)", () => {
  it("passes the 46 base scenarios", { timeout: 120_000 }, async () => {
    expect(base).toHaveLength(46);
    expect(await runAll(base, TEST_URL)).toEqual([]);
  });

  it("passes the change scenarios", { timeout: 120_000 }, async () => {
    expect(cs.length).toBeGreaterThan(0);
    expect(await runAll(cs, TEST_URL)).toEqual([]);
  });

  it("passes the prod-mode scenarios without test endpoints", { timeout: 60_000 }, async () => {
    expect(prod.length).toBeGreaterThan(0);
    expect(await runAll(prod, PROD_URL)).toEqual([]);
  });

  it("publishes a contiguous feed and labels reads as eventually consistent", async () => {
    const res = await fetch(`${TEST_URL}/__test__/events?after=0`);
    const body = (await res.json()) as { data: { seq: number }[] };
    expect(body.data.map((e) => e.seq)).toEqual(body.data.map((_, i) => i + 1));
    const meta = await fetch(`${TEST_URL}/api/v1/meta`);
    expect(((await meta.json()) as { consistency: string }).consistency).toBe("eventual");
    const jams = await fetch(`${TEST_URL}/api/v1/jams`);
    expect(jams.headers.get("x-consistency")).toBe("eventual");
    expect(Number(jams.headers.get("x-projection-position"))).toBeGreaterThanOrEqual(0);
  });
});
