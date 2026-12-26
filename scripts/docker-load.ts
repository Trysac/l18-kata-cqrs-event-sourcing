// Docker phase D3: the spec's judging-rush k6 profile against the test-mode server of the compose
// stack (PostgreSQL 17), plus a leaderboard_live lag probe and `docker stats` sampling.
//   node scripts/docker-load.ts --target http://127.0.0.1:21853 [--vus 200] [--duration 5m] [--out <json>]
// Per run: /__test__/reset, seed through the API, clock at 2027-03-20T12:00:00Z (judging), then k6.
// Lag probe: after a warm-up, a fresh participant casts a first rating (201, so ratingsCount of
// that submission grows by one) and polls GET leaderboard until the count shows it; the lag is
// the time from the vote's response to that read. The load raters re-vote the same pairs once
// they have voted every submission, so after the warm-up only the probe moves the counts.
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { installK6 } from "../contract/katajam-spec/scripts/lib/tools.ts";
import { loadSeed } from "../contract/katajam-spec/seed/load-via-api.ts";
import { repoRoot } from "./lib/tools.ts";

const { values } = parseArgs({
  options: {
    target: { type: "string", default: "http://127.0.0.1:21853" },
    vus: { type: "string", default: "200" },
    duration: { type: "string", default: "5m" },
    "probe-delay": { type: "string", default: "60" },
    project: { type: "string", default: "l18-dp" },
    out: { type: "string", default: "reports/docker-load.json" },
  },
});
const base = values.target;
const JAM = "tiny-worlds-2027";

async function call(method: string, path: string, body?: unknown, token?: string) {
  // Loopback-only harness against the local compose stack; TLS does not apply.
  // nosemgrep: typescript.react.security.react-insecure-request.react-insecure-request
  const res = await fetch(base + path, {
    method,
    headers: {
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  return { status: res.status, body: text ? (JSON.parse(text) as Record<string, unknown>) : {} };
}

const pct = (xs: number[], p: number) => {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  return Math.round(s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]! * 100) / 100;
};

// 1. fresh log, seed, judging clock
const reset = await call("POST", "/__test__/reset");
if (reset.status >= 300) throw new Error(`reset failed: ${reset.status}`);
const seeded = await loadSeed(base, () => undefined);
if (!seeded.ok) throw new Error("seed load failed");
console.log(`seed: ${seeded.requests} requests in ${seeded.ms} ms`);
await call("POST", "/__test__/clock", { now: "2027-03-20T12:00:00Z" });
const subs = (await call("GET", `/api/v1/jams/${JAM}/submissions?limit=100`)).body.data as {
  id: string;
}[];

// 2. docker stats sampler (memory of this project's containers)
const peaks = new Map<string, number>();
const toMiB = (s: string) => {
  const m = /([\d.]+)\s*([KMG]i?B)/.exec(s);
  if (!m) return 0;
  const f = { KiB: 1 / 1024, KB: 1 / 1024, MiB: 1, MB: 1, GiB: 1024, GB: 1024 }[m[2]!] ?? 1;
  return Number(m[1]) * f;
};
let sampling = true;
const sampler = (async () => {
  while (sampling) {
    try {
      const out = execFileSync(
        "docker",
        [
          "stats",
          "--no-stream",
          "--format",
          "{{.Name}}\t{{.MemUsage}}",
          ...execFileSync("docker", [
            "ps",
            "-q",
            "--filter",
            `label=com.docker.compose.project=${values.project}`,
          ])
            .toString()
            .trim()
            .split(/\s+/),
        ],
        { encoding: "utf8" },
      );
      for (const line of out.trim().split("\n")) {
        const [name, usage] = line.split("\t");
        const mib = toMiB(usage ?? "");
        if (name && mib > (peaks.get(name) ?? 0)) peaks.set(name, mib);
      }
    } catch {
      /* a sample may fail while containers start or stop */
    }
    await new Promise((r) => setTimeout(r, 5000));
  }
})();

// 3. lag probe
const lags: number[] = [];
let probing = true;
const probe = (async () => {
  await new Promise((r) => setTimeout(r, Number(values["probe-delay"]) * 1000));
  for (let i = 1; probing; i++) {
    const tok = await call("POST", "/api/v1/auth/demo-token", {
      role: "participant",
      handle: `lag-probe-${String(i).padStart(4, "0")}`,
    });
    const token = tok.body.accessToken as string;
    const sub = subs[i % subs.length]!;
    const count = async () => {
      const lb = await call("GET", `/api/v1/jams/${JAM}/leaderboard`);
      const rows = lb.body.entries as { submissionId: string; ratingsCount: number }[];
      return rows.find((r) => r.submissionId === sub.id)?.ratingsCount ?? 0;
    };
    const before = await count();
    const vote = await call(
      "PUT",
      `/api/v1/submissions/${sub.id}/ratings/me`,
      { scores: { fun: 3, graphics: 3, audio: 3, theme: 3 } },
      token,
    );
    if (vote.status !== 201) continue;
    const t0 = performance.now();
    while ((await count()) < before + 1) {
      if (performance.now() - t0 > 10_000) break;
    }
    lags.push(performance.now() - t0);
    await new Promise((r) => setTimeout(r, 1000));
  }
})();

// 4. k6 (spec-pinned v2.3.0, checksum-verified by the spec's installer)
const k6 = process.env.K6_BIN ?? (await installK6());
const k6Out = join(repoRoot, "reports", "docker-load-k6.json");
const k6Summary = join(repoRoot, "reports", "docker-load-k6-summary.json");
mkdirSync(dirname(k6Out), { recursive: true });
const code = await new Promise<number>((resolve) => {
  const child = spawn(
    k6,
    [
      "run",
      "--quiet",
      "--summary-export",
      k6Summary,
      "-e",
      `BASE_URL=${base}`,
      "-e",
      `VUS=${values.vus}`,
      "-e",
      `DURATION=${values.duration}`,
      "-e",
      `RESULT_FILE=${k6Out}`,
      "load/k6/judging-rush.js",
    ],
    { cwd: join(repoRoot, "contract", "katajam-spec"), stdio: ["ignore", "inherit", "inherit"] },
  );
  child.on("exit", (c) => resolve(c ?? 1));
});
probing = false;
await probe;
sampling = false;
await sampler;

const result = JSON.parse(readFileSync(k6Out, "utf8")) as Record<string, unknown>;
const summary = JSON.parse(readFileSync(k6Summary, "utf8")) as {
  metrics: Record<string, Record<string, number>>;
};
const op = (name: string) => summary.metrics[`http_req_duration{op:${name}}`] ?? null;
const vote = op("vote");
const read = op("leaderboard");
const fingerprint = (await call("GET", "/__test__/fingerprint")).body;
const report = {
  measuredAt: new Date().toISOString(),
  target: base,
  store: "postgres (PostgreSQL 17, compose stack l18-dp)",
  k6: { version: "2.3.0", exitCode: code, ...result },
  commandLatencyMs: vote && {
    p50: vote.med,
    p95: vote["p(95)"],
    p99: vote["p(99)"],
    max: vote.max,
    targetP95: 100,
    met: vote["p(95)"]! < 100,
  },
  leaderboardReadLatencyMs: read && { p50: read.med, p95: read["p(95)"], p99: read["p(99)"] },
  leaderboardLiveLagMs: {
    samples: lags.length,
    p50: pct(lags, 50),
    p95: pct(lags, 95),
    max: pct(lags, 100),
    targetP95: 500,
    met: lags.length > 0 && pct(lags, 95)! < 500,
    probeDelaySeconds: Number(values["probe-delay"]),
  },
  fingerprintAfter: fingerprint,
  containerMemoryPeakMiB: Object.fromEntries(
    [...peaks].map(([k, v]) => [k, Math.round(v)] as const),
  ),
};
const out = join(repoRoot, values.out);
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
process.exit(code);
