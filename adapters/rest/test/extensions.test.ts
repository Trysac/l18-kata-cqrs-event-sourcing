// Contract test of the L18 extensions (contract/extensions/l18-extensions.openapi.yaml, SPEC §2):
// leaderboard ?asOf (bounded replay, ADR-0007), GET /streams/{id} and GET /projections. Bodies are
// validated against the contract schemas; every response must say it is eventually consistent.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import addFormatsModule from "ajv-formats";
import { parse } from "yaml";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer } from "../../../apps/server/main.ts";

const CONTRACT = join(
  import.meta.dirname,
  "..",
  "..",
  "..",
  "contract",
  "extensions",
  "l18-extensions.openapi.yaml",
);
const doc = parse(readFileSync(CONTRACT, "utf8")) as {
  paths: Record<string, Record<string, { "x-kata-extension"?: boolean }>>;
  components: { schemas: Record<string, object> };
};
type AddFormats = (ajv: Ajv2020) => Ajv2020;
const addFormats = ((addFormatsModule as unknown as { default?: AddFormats }).default ??
  addFormatsModule) as unknown as AddFormats;
const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);
const conforms = (schema: string, body: unknown) => {
  const fn = ajv.compile(doc.components.schemas[schema]!);
  return fn(body) ? [] : fn.errors;
};

const PORT = 21812;
const BASE = `http://127.0.0.1:${PORT}`;
type Server = Awaited<ReturnType<typeof createServer>>;
let server: Server;

interface Res {
  status: number;
  headers: Headers;
  body: Record<string, unknown>;
}
async function call(method: string, path: string, body?: unknown, bearer?: string): Promise<Res> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["content-type"] = "application/json";
  if (bearer) headers.authorization = `Bearer ${bearer}`;
  const res = await fetch(BASE + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return {
    status: res.status,
    headers: res.headers,
    body: text ? (JSON.parse(text) as Record<string, unknown>) : {},
  };
}
async function ok(method: string, path: string, body?: unknown, bearer?: string) {
  const r = await call(method, path, body, bearer);
  if (r.status >= 300)
    throw new Error(`${method} ${path} -> ${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
}
async function token(role: string, handle: string) {
  const b = await ok("POST", "/api/v1/auth/demo-token", { role, handle });
  return b.accessToken as string;
}
const eventual = (r: Res) => {
  expect(r.headers.get("x-consistency")).toBe("eventual");
  expect(r.headers.get("x-projection-position")).toMatch(/^\d+$/);
};

let org: string;
let ana: string;
let jamId: string;
let foxSub: string;

beforeAll(async () => {
  server = await createServer({ testMode: true, store: "memory" });
  await server.listen(PORT);
  await call("POST", "/__test__/reset");
  org = await token("organizer", "ext-olga");
  ana = await token("participant", "ext-ana");
  const cris = await token("participant", "ext-cris");
  const jude = await token("judge", "ext-jude");
  const jam = await ok(
    "POST",
    "/api/v1/jams",
    {
      slug: "ext-jam",
      title: "Extensions",
      theme: "Echoes",
      timeZone: "UTC",
      aiPolicy: "allowed",
      criteria: [
        { key: "fun", name: "Fun", weight: 2 },
        { key: "art", name: "Art", weight: 1 },
      ],
      schedule: {
        startsAt: "2027-03-02T12:00:00Z",
        submissionDeadline: "2027-03-04T12:00:00Z",
        judgingEndsAt: "2027-03-08T12:00:00Z",
      },
    },
    org,
  );
  jamId = jam.id as string;
  await ok("POST", "/api/v1/jams/ext-jam/phase-transitions", { to: "registration" }, org);
  const team = await ok("POST", "/api/v1/jams/ext-jam/teams", { name: "Pixel Foxes" }, ana);
  await ok("POST", "/__test__/clock", { now: "2027-03-03T09:00:00Z" });
  const sub = await ok(
    "PUT",
    `/api/v1/jams/ext-jam/teams/${team.id as string}/submission`,
    {
      title: "Fox Trot",
      buildUrl: "https://builds.example.test/fox",
      sourceUrl: "https://code.example.test/fox",
    },
    ana,
  );
  foxSub = sub.id as string;
  await ok("POST", "/__test__/clock", { now: "2027-03-05T00:00:00Z" });
  await ok("POST", "/api/v1/jams/ext-jam/phase-transitions", { to: "judging" }, org);
  await ok("PUT", `/api/v1/submissions/${foxSub}/ratings/me`, { scores: { fun: 5, art: 4 } }, jude);
  await ok("POST", "/__test__/clock", { now: "2027-03-06T00:00:00Z" });
  await ok("PUT", `/api/v1/submissions/${foxSub}/ratings/me`, { scores: { fun: 3, art: 3 } }, cris);
}, 60_000);
afterAll(async () => {
  await server?.close();
});

describe("contract", () => {
  it("marks the three operations as kata extensions", () => {
    expect(doc.paths["/api/v1/jams/{slug}/leaderboard"]!.get!["x-kata-extension"]).toBe(true);
    expect(doc.paths["/api/v1/streams/{streamId}"]!.get!["x-kata-extension"]).toBe(true);
    expect(doc.paths["/api/v1/projections"]!.get!["x-kata-extension"]).toBe(true);
  });
});

describe("GET /api/v1/jams/{slug}/leaderboard?asOf", () => {
  it("replays the log up to asOf: one rating then, two now", async () => {
    const then = await call("GET", "/api/v1/jams/ext-jam/leaderboard?asOf=2027-03-05T12:00:00Z");
    expect(then.status).toBe(200);
    eventual(then);
    expect(conforms("LeaderboardAsOf", then.body)).toEqual([]);
    expect(then.body.asOf).toBe("2027-03-05T12:00:00Z");
    expect(then.body.status).toBe("provisional");
    const thenEntries = then.body.entries as { submissionId: string; ratingsCount: number }[];
    expect(thenEntries[0]).toMatchObject({ submissionId: foxSub, ratingsCount: 1 });

    const now = await call("GET", "/api/v1/jams/ext-jam/leaderboard");
    expect(now.status).toBe(200);
    expect(now.body.asOf).toBeUndefined();
    const nowEntries = now.body.entries as { submissionId: string; ratingsCount: number }[];
    expect(nowEntries[0]).toMatchObject({ submissionId: foxSub, ratingsCount: 2 });
  });

  it("is 404 before the jam existed", async () => {
    const r = await call("GET", "/api/v1/jams/ext-jam/leaderboard?asOf=2027-01-01T00:00:00Z");
    expect(r.status).toBe(404);
    expect(r.headers.get("content-type")).toMatch(/problem\+json/);
    expect(r.body.type).toMatch(/not-found$/);
  });

  it("is 400 validation-failed for an instant that is not ISO-8601", async () => {
    const r = await call("GET", "/api/v1/jams/ext-jam/leaderboard?asOf=yesterday");
    expect(r.status).toBe(400);
    expect(r.headers.get("content-type")).toMatch(/problem\+json/);
    expect(r.body.type).toMatch(/validation-failed$/);
  });
});

describe("GET /api/v1/streams/{streamId}", () => {
  it("returns the jam stream to an organizer, in version order", async () => {
    const r = await call("GET", `/api/v1/streams/jam-${jamId}`, undefined, org);
    expect(r.status).toBe(200);
    eventual(r);
    expect(conforms("Stream", r.body)).toEqual([]);
    expect(r.body.streamId).toBe(`jam-${jamId}`);
    const events = r.body.events as { version: number; type: string; recordedAt: string }[];
    expect(events.map((e) => e.version)).toEqual(events.map((_, i) => i + 1));
    expect(r.body.version).toBe(events.length);
    expect(events[0]!.type).toBe("JamScheduled");
    expect(events[0]!.recordedAt).toBe("2027-03-01T12:00:00.000Z");
  });

  it("is 403 for a participant", async () => {
    const r = await call("GET", `/api/v1/streams/jam-${jamId}`, undefined, ana);
    expect(r.status).toBe(403);
    expect(r.body.type).toMatch(/forbidden$/);
  });

  it("is 401 without a token", async () => {
    const r = await call("GET", `/api/v1/streams/jam-${jamId}`);
    expect(r.status).toBe(401);
  });

  it("is 404 for an unknown stream", async () => {
    const r = await call("GET", "/api/v1/streams/jam-nope", undefined, org);
    expect(r.status).toBe(404);
    expect(r.body.type).toMatch(/not-found$/);
  });
});

describe("GET /api/v1/projections", () => {
  it("lists every projection with its checkpoint and lag behind the head", async () => {
    const r = await call("GET", "/api/v1/projections");
    expect(r.status).toBe(200);
    eventual(r);
    expect(conforms("Projections", r.body)).toEqual([]);
    const head = r.body.head as number;
    const projections = r.body.projections as { name: string; checkpoint: number; lag: number }[];
    expect(projections.map((p) => p.name).sort()).toEqual([
      "audit_timeline",
      "jam_view",
      "leaderboard_final",
      "leaderboard_live",
      "submission_list",
      "team_view",
    ]);
    expect(head).toBeGreaterThan(0);
    for (const p of projections) {
      expect(p.lag).toBe(head - p.checkpoint);
      expect(p.lag).toBeGreaterThanOrEqual(0);
    }
  });
});
