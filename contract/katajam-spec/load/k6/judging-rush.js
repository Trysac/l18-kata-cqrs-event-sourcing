// KataJam load profile "judging-rush" (R2-comun §7): the last hours of judging, when everybody
// votes and refreshes the leaderboard. 70 % votes (PUT ratings/me), 30 % leaderboard reads.
//
// Preconditions: the kata runs in test mode with the seed loaded (seed/load-via-api.ts); the jam
// `tiny-worlds-2027` is in phase judging. Raters are 200 load-only community accounts created in
// setup(), so every vote is valid (no self-votes) and the first vote of a pair is 201, then 200.
//
// Full profile (comparison runs, 5 medians on the shared runner):  VUS=200 DURATION=5m
// Local smoke (make load-smoke):                                    VUS=5   DURATION=20s
//   k6 run -e BASE_URL=http://127.0.0.1:8080 -e RESULT_FILE=load/results/x.json load/k6/judging-rush.js
import http from "k6/http";
import { check } from "k6";
import { Counter } from "k6/metrics";

const BASE = __ENV.BASE_URL || "http://127.0.0.1:29200";
const JAM = __ENV.JAM || "tiny-worlds-2027";
const VUS = Number(__ENV.VUS || 200);
const DURATION = __ENV.DURATION || "5m";
const RATERS = Number(__ENV.RATERS || 200);
const LEADERBOARD_JAM = __ENV.LEADERBOARD_JAM || JAM;
const CRITERIA = ["fun", "graphics", "audio", "theme"];

const votes = new Counter("katajam_votes");
const reads = new Counter("katajam_leaderboard_reads");

export const options = {
  scenarios: {
    judging_rush: {
      executor: "constant-vus",
      vus: VUS,
      duration: DURATION,
    },
  },
  thresholds: {
    // indicative gates; the comparison publishes the measured values, not pass/fail
    http_req_failed: ["rate<0.01"],
    "http_req_duration{op:vote}": ["p(95)<500"],
    "http_req_duration{op:leaderboard}": ["p(95)<500"],
  },
  summaryTrendStats: ["min", "med", "avg", "p(90)", "p(95)", "p(99)", "max"],
};

export function setup() {
  const submissions = [];
  let cursor = null;
  do {
    const url = `${BASE}/api/v1/jams/${JAM}/submissions?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
    const page = http.get(url).json();
    for (const s of page.data) submissions.push({ id: s.id, ai: s.aiDeclaration.used });
    cursor = page.nextCursor;
  } while (cursor);
  if (submissions.length === 0) throw new Error(`no submissions in ${JAM}: load the seed first`);
  const tokens = [];
  for (let i = 1; i <= RATERS; i++) {
    const handle = `load-rater-${String(i).padStart(4, "0")}`;
    const res = http.post(
      `${BASE}/api/v1/auth/demo-token`,
      JSON.stringify({ role: "participant", handle }),
      {
        headers: { "content-type": "application/json" },
      },
    );
    tokens.push(res.json("accessToken"));
  }
  return { submissions, tokens };
}

// Seeded per-VU generator (mulberry32) so two runs issue the same request mix (review: reproducibility).
let rngState = 0;
function rand() {
  if (rngState === 0) rngState = (2027 * 1000 + __VU) >>> 0;
  rngState = (rngState + 0x6d2b79f5) >>> 0;
  let t = rngState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export default function (data) {
  if (rand() < 0.7) {
    const s = data.submissions[Math.floor(rand() * data.submissions.length)];
    const token = data.tokens[(__VU - 1) % data.tokens.length];
    const scores = {};
    for (const c of CRITERIA) scores[c] = 1 + Math.floor(rand() * 5);
    const res = http.put(
      `${BASE}/api/v1/submissions/${s.id}/ratings/me`,
      JSON.stringify({ scores }),
      {
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        tags: { op: "vote" },
      },
    );
    check(res, { "vote accepted": (r) => r.status === 200 || r.status === 201 });
    votes.add(1);
  } else {
    // LEADERBOARD_JAM=winter-echoes-2027 reads the final (Bayesian) leaderboard instead
    const res = http.get(`${BASE}/api/v1/jams/${LEADERBOARD_JAM}/leaderboard`, {
      tags: { op: "leaderboard" },
    });
    check(res, { "leaderboard ok": (r) => r.status === 200 });
    reads.add(1);
  }
}

// Output in the execution-group shape of kata-metrics.v1 (same fields as r1-bench.v1).
const r2 = (x) => Math.round(x * 100) / 100;

export function handleSummary(data) {
  const d = data.metrics.http_req_duration.values;
  const result = {
    schema: "katajam-load-result.v1",
    profile: "judging-rush",
    target: BASE,
    vus: VUS,
    duration: DURATION,
    requests: data.metrics.http_reqs.values.count,
    rps: Math.round(data.metrics.http_reqs.values.rate * 10) / 10,
    latencyMs: { p50: r2(d.med), p95: r2(d["p(95)"]), p99: r2(d["p(99)"]), max: r2(d.max) },
    errorRate: data.metrics.http_req_failed.values.rate,
    votes: data.metrics.katajam_votes ? data.metrics.katajam_votes.values.count : 0,
    leaderboardReads: data.metrics.katajam_leaderboard_reads
      ? data.metrics.katajam_leaderboard_reads.values.count
      : 0,
    thresholdsPassed: Object.values(data.metrics).every(
      (m) => !m.thresholds || Object.values(m.thresholds).every((t) => t.ok),
    ),
  };
  const out = { stdout: `${JSON.stringify(result, null, 2)}\n` };
  if (__ENV.RESULT_FILE) out[__ENV.RESULT_FILE] = JSON.stringify(result, null, 2) + "\n";
  return out;
}
