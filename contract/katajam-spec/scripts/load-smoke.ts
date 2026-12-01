// `make load-smoke`: starts the reference oracle in process, loads the seed through the API and
// runs the judging-rush k6 profile in smoke size (5 VU, 20 s by default) against it.
// Full-size runs (200 VU, 5 min) belong to the katas' comparison runs, not to this machine.
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { createOracle, listen } from "../reference/src/server.ts";
import { loadSeed } from "../seed/load-via-api.ts";
import { installK6, k6Binary, repoRoot } from "./lib/tools.ts";

const { values } = parseArgs({
  options: {
    vus: { type: "string", default: "5" },
    duration: { type: "string", default: "20s" },
    out: { type: "string", default: "reports/load-smoke.json" },
  },
});

const bin = process.platform === "win32" ? await installK6() : k6Binary();
const oracle = createOracle({ testMode: true });
await listen(oracle, 29205);
const base = "http://127.0.0.1:29205";
const seeded = await loadSeed(base);
if (!seeded.ok) process.exit(1);
// Loopback-only test harness against the in-process oracle; TLS does not apply.
// nosemgrep: typescript.react.security.react-insecure-request.react-insecure-request
await fetch(`${base}/__test__/clock`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ now: "2027-03-20T12:00:00Z" }),
});
mkdirSync(join(repoRoot, "reports"), { recursive: true });

// Race probe (r1-bench raceInvariantsExact): 50 concurrent PUTs of the same (rater, submission)
// must leave exactly one more stored rating.
{
  const post = async (path: string, body: unknown, token?: string, method = "POST") => {
    // nosemgrep: typescript.react.security.react-insecure-request.react-insecure-request
    const r = await fetch(base + path, {
      method,
      headers: {
        "content-type": "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    });
    return { status: r.status, body: (await r.json()) as Record<string, unknown> };
  };
  const count = async () => {
    // nosemgrep: typescript.react.security.react-insecure-request.react-insecure-request
    const res = await fetch(`${base}/__test__/fingerprint`);
    return ((await res.json()) as { counts: { ratings: number } }).counts.ratings;
  };
  const token = (
    await post("/api/v1/auth/demo-token", { role: "participant", handle: "race-probe" })
  ).body.accessToken as string;
  const subsUrl = `${base}/api/v1/jams/tiny-worlds-2027/submissions?limit=1`;
  // nosemgrep: typescript.react.security.react-insecure-request.react-insecure-request
  const subsRes = await fetch(subsUrl);
  const subs = (await subsRes.json()) as { data: { id: string }[] };
  const before = await count();
  const scores = { fun: 3, graphics: 3, audio: 3, theme: 3 };
  const results = await Promise.all(
    Array.from({ length: 50 }, () =>
      post(`/api/v1/submissions/${subs.data[0]!.id}/ratings/me`, { scores }, token, "PUT"),
    ),
  );
  const after = await count();
  const created = results.filter((r) => r.status === 201).length;
  const exact =
    after - before === 1 &&
    created === 1 &&
    results.every((r) => r.status === 200 || r.status === 201);
  writeFileSync(
    join(repoRoot, "reports", "race.json"),
    JSON.stringify(
      { probe: "50 concurrent PUT ratings/me, same pair", before, after, created, exact },
      null,
      2,
    ) + "\n",
  );
  console.log(
    `race probe: ${after - before} rating(s) stored, ${created} created -> ${exact ? "exact" : "NOT exact"}`,
  );
}

const code = await new Promise<number>((resolve) => {
  const child = spawn(
    bin,
    [
      "run",
      "--quiet",
      "-e",
      `BASE_URL=${base}`,
      "-e",
      `VUS=${values.vus}`,
      "-e",
      `DURATION=${values.duration}`,
      "-e",
      `RESULT_FILE=${values.out}`,
      "load/k6/judging-rush.js",
    ],
    { cwd: repoRoot, stdio: ["ignore", "inherit", "inherit"] },
  );
  child.on("exit", (c) => resolve(c ?? 1));
});
oracle.server.closeAllConnections();
oracle.server.close();
console.log(code === 0 ? `load smoke OK -> ${values.out}` : "load smoke FAILED");
process.exit(code);
