// Drives the reference oracle through every operation of the OpenAPI document and validates each
// response (status, content type, body schema) against the contract. Fails if an operation of the
// contract was never exercised.
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createOracle } from "../reference/src/server.ts";
import { checkResponse, exercised, operations } from "./lib/openapi.ts";

let base = "";
let close: () => Promise<void>;
let prodBase = "";
let closeProd: () => Promise<void>;

async function start(testMode: boolean) {
  const o = createOracle({ testMode });
  await new Promise<void>((r) => o.server.listen(0, "127.0.0.1", () => r()));
  const url = `http://127.0.0.1:${(o.server.address() as AddressInfo).port}`;
  const stop = () =>
    new Promise<void>((r) => {
      o.server.closeAllConnections();
      o.server.close(() => r());
    });
  return { url, stop };
}

beforeAll(async () => {
  ({ url: base, stop: close } = await start(true));
  ({ url: prodBase, stop: closeProd } = await start(false));
});
afterAll(async () => {
  await close();
  await closeProd();
});

interface Call {
  status: number;
  body: any; // eslint-disable-line @typescript-eslint/no-explicit-any
  headers: Headers;
}

async function call(
  method: string,
  path: string,
  opts: { body?: unknown; token?: string; headers?: Record<string, string>; at?: string } = {},
): Promise<Call> {
  const res = await fetch((opts.at ?? base) + path, {
    method,
    headers: {
      ...(opts.body !== undefined ? { "content-type": "application/json" } : {}),
      ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}),
      ...opts.headers,
    },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  const ct = res.headers.get("content-type") ?? "";
  const text = await res.text();
  const body = ct.includes("json") && text ? JSON.parse(text) : text;
  checkResponse(
    method,
    new URL(path, "http://x").pathname,
    res.status,
    ct,
    text === "" ? undefined : body,
  );
  return { status: res.status, body, headers: res.headers };
}

const token = async (role: string, handle: string, judgeType?: string) =>
  (
    await call("POST", "/api/v1/auth/demo-token", {
      body: { role, handle, ...(judgeType ? { judgeType } : {}) },
    })
  ).body.accessToken as string;
const id = async (role: string, handle: string) =>
  (await call("POST", "/api/v1/auth/demo-token", { body: { role, handle } })).body.user
    .id as string;

const jamBody = (slug: string, extra: Record<string, unknown> = {}) => ({
  slug,
  title: "Contract jam",
  theme: "Echoes",
  timeZone: "UTC",
  aiPolicy: "allowed",
  minRatings: 1,
  aiUsageCriterion: { enabled: true, weight: 2 },
  criteria: [{ key: "fun", name: "Fun", weight: 1 }],
  schedule: {
    startsAt: "2027-03-02T12:00:00Z",
    submissionDeadline: "2027-03-04T12:00:00Z",
    judgingEndsAt: "2027-03-08T12:00:00Z",
  },
  ...extra,
});

describe("HTTP responses conform to the OpenAPI contract", () => {
  it("walks the whole lifecycle of a jam", async () => {
    expect((await call("POST", "/__test__/reset")).status).toBe(204);
    await call("GET", "/healthz");
    await call("GET", "/readyz");
    await call("GET", "/metrics");
    await call("GET", "/.well-known/jwks.json");
    await call("GET", "/api/v1/meta");
    await call("GET", "/__test__/clock");

    const org = await token("organizer", "c-olga");
    const ana = await token("participant", "c-ana");
    const anaId = await id("participant", "c-ana");
    const ben = await token("participant", "c-ben");
    const benId = await id("participant", "c-ben");
    const cris = await token("participant", "c-cris");
    const crisId = await id("participant", "c-cris");
    const judge = await token("judge", "c-jude", "guest");
    expect(
      (
        await call("POST", "/api/v1/auth/demo-token", {
          body: { role: "participant", handle: "c-jude" },
        })
      ).status,
    ).toBe(409);
    expect((await call("POST", "/api/v1/auth/demo-token", { body: { role: "x" } })).status).toBe(
      400,
    );

    expect((await call("POST", "/api/v1/jams", { body: jamBody("c-jam") })).status).toBe(401);
    expect(
      (await call("POST", "/api/v1/jams", { body: jamBody("c-jam"), token: ana })).status,
    ).toBe(403);
    expect((await call("POST", "/api/v1/jams", { body: { slug: "x" }, token: org })).status).toBe(
      400,
    );
    const created = await call("POST", "/api/v1/jams", {
      body: jamBody("c-jam"),
      token: org,
      headers: { "idempotency-key": "k1" },
    });
    expect(created.status).toBe(201);
    expect(
      (
        await call("POST", "/api/v1/jams", {
          body: jamBody("c-jam"),
          token: org,
          headers: { "idempotency-key": "k1" },
        })
      ).headers.get("idempotency-replayed"),
    ).toBe("true");
    expect(
      (
        await call("POST", "/api/v1/jams", {
          body: jamBody("c-jam2"),
          token: org,
          headers: { "idempotency-key": "k1" },
        })
      ).status,
    ).toBe(422);
    expect(
      (await call("POST", "/api/v1/jams", { body: jamBody("c-jam"), token: org })).status,
    ).toBe(409);
    expect((await call("GET", "/api/v1/jams?limit=1")).body.data).toHaveLength(1);
    expect((await call("GET", "/api/v1/jams?cursor=bad")).status).toBe(400);
    expect((await call("GET", "/api/v1/jams/c-missing")).status).toBe(404);
    expect((await call("GET", "/api/v1/jams/c-jam")).body.theme).toBeNull();

    const hook = await call("POST", "/api/v1/jams/c-jam/webhooks", {
      token: org,
      body: {
        url: "https://hooks.example.test/x",
        eventTypes: ["dev.katajam.jams.JamPhaseChanged.v1"],
      },
    });
    expect(hook.status).toBe(201);
    expect(
      (
        await call("POST", "/api/v1/jams/c-jam/phase-transitions", {
          token: org,
          body: { to: "judging" },
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await call("POST", "/api/v1/jams/c-jam/phase-transitions", {
          token: org,
          body: { to: "registration" },
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await call("POST", "/api/v1/jams/c-jam/deadline-extensions", {
          token: org,
          body: { extendBy: { minutes: 30 }, reason: "Contract test" },
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await call("POST", "/api/v1/jams/c-jam/deadline-extensions", {
          token: org,
          body: { extendBy: {}, reason: "None" },
        })
      ).status,
    ).toBe(400);

    const team = await call("POST", "/api/v1/jams/c-jam/teams", {
      token: ana,
      body: { name: "Foxes" },
    });
    expect(team.status).toBe(201);
    const teamId = team.body.id as string;
    expect(
      (await call("POST", "/api/v1/jams/c-jam/teams", { token: ana, body: { name: "Again" } }))
        .status,
    ).toBe(409);
    expect(
      (
        await call("POST", `/api/v1/teams/${teamId}/members`, {
          token: ben,
          body: { participantId: benId },
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await call("POST", `/api/v1/teams/${teamId}/members`, {
          token: cris,
          body: { participantId: anaId },
        })
      ).status,
    ).toBe(403);
    expect(
      (await call("DELETE", `/api/v1/teams/${teamId}/members/${benId}`, { token: ben })).status,
    ).toBe(204);
    expect((await call("GET", `/api/v1/teams/${teamId}`)).body.members).toHaveLength(1);
    expect(
      (
        await call("PUT", `/api/v1/jams/c-jam/teams/${teamId}/submission`, {
          token: ana,
          body: {
            title: "Early",
            buildUrl: "https://b.example.test",
            sourceUrl: "https://s.example.test",
          },
        })
      ).status,
    ).toBe(409);

    await call("POST", "/__test__/clock", { body: { now: "2027-03-03T00:00:00Z" } });
    const put = await call("PUT", `/api/v1/jams/c-jam/teams/${teamId}/submission`, {
      token: ana,
      body: {
        title: "Fox Trot",
        buildUrl: "https://b.example.test",
        sourceUrl: "https://s.example.test",
        aiDeclaration: { used: true, tools: ["assistant"] },
      },
    });
    expect(put.status).toBe(201);
    const subId = put.body.id as string;
    expect(
      (
        await call("PUT", `/api/v1/jams/c-jam/teams/${teamId}/submission`, {
          token: ana,
          body: {
            title: "Fox Trot 2",
            buildUrl: "https://b.example.test",
            sourceUrl: "https://s.example.test",
            aiDeclaration: { used: true, tools: ["assistant"] },
          },
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await call("PUT", `/api/v1/jams/c-jam/teams/${teamId}/submission`, {
          token: cris,
          body: {
            title: "Nope",
            buildUrl: "https://b.example.test",
            sourceUrl: "https://s.example.test",
          },
        })
      ).status,
    ).toBe(403);
    await call("GET", `/api/v1/submissions/${subId}`);
    expect((await call("GET", "/api/v1/jams/c-jam/submissions")).body.data).toHaveLength(1);
    await call("GET", "/api/v1/jams/c-jam/leaderboard");

    await call("POST", "/__test__/clock", { body: { advance: "P3D" } });
    await call("POST", "/api/v1/jams/c-jam/phase-transitions", {
      token: org,
      body: { to: "judging" },
    });
    expect(
      (
        await call("PUT", `/api/v1/submissions/${subId}/ratings/me`, {
          token: ana,
          body: { scores: { fun: 5 } },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await call("PUT", `/api/v1/submissions/${subId}/ratings/me`, {
          token: cris,
          body: { scores: { fun: 9 } },
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await call("PUT", `/api/v1/submissions/${subId}/ratings/me`, {
          token: cris,
          body: { scores: { fun: 4 } },
        })
      ).status,
    ).toBe(422);
    expect(
      (
        await call("PUT", `/api/v1/submissions/${subId}/ratings/me`, {
          token: cris,
          body: { scores: { fun: 4, "ai-usage": 5 } },
        })
      ).status,
    ).toBe(201);
    expect(
      (
        await call("PUT", `/api/v1/submissions/${subId}/ratings/me`, {
          token: cris,
          body: { scores: { fun: 3, "ai-usage": 5 } },
        })
      ).status,
    ).toBe(200);
    expect(
      (await call("GET", `/api/v1/submissions/${subId}/ratings/me`, { token: cris })).body.scores
        .fun,
    ).toBe(3);
    expect(
      (
        await call("PUT", `/api/v1/submissions/${subId}/ratings/me`, {
          token: judge,
          body: { scores: { fun: 5, "ai-usage": 4 } },
        })
      ).body.weight,
    ).toBe(3);
    expect(
      (await call("POST", "/api/v1/conflicts", { token: judge, body: { submissionId: subId } }))
        .status,
    ).toBe(201);
    expect(
      (await call("POST", "/api/v1/conflicts", { token: judge, body: { submissionId: subId } }))
        .status,
    ).toBe(409);
    expect(
      (await call("GET", `/api/v1/submissions/${subId}/ratings/me`, { token: judge })).status,
    ).toBe(404);
    expect(
      (await call("DELETE", `/api/v1/submissions/${subId}/ratings/me`, { token: judge })).status,
    ).toBe(404);
    expect(
      (
        await call("PUT", `/api/v1/submissions/${subId}/ratings/me`, {
          token: judge,
          body: { scores: { fun: 5, "ai-usage": 4 } },
        })
      ).status,
    ).toBe(403);
    await call("GET", "/api/v1/jams/c-jam/leaderboard");

    await call("POST", "/api/v1/jams/c-jam/phase-transitions", {
      token: org,
      body: { to: "results" },
    });
    const final = await call("GET", "/api/v1/jams/c-jam/leaderboard");
    expect(final.body.status).toBe("final");
    expect(
      (await call("DELETE", `/api/v1/submissions/${subId}/ratings/me`, { token: cris })).status,
    ).toBe(409);

    expect((await call("DELETE", `/api/v1/participants/${anaId}`, { token: cris })).status).toBe(
      403,
    );
    expect((await call("DELETE", `/api/v1/participants/${crisId}`, { token: cris })).status).toBe(
      204,
    );
    expect((await call("GET", `/api/v1/participants/${crisId}`)).body.deleted).toBe(true);
    expect((await call("DELETE", `/api/v1/participants/${crisId}`, { token: cris })).status).toBe(
      401,
    );
    expect((await call("GET", "/api/v1/jams/c-jam/leaderboard")).body).toEqual(final.body);

    expect((await call("GET", "/__test__/events")).body.data.length).toBeGreaterThan(10);
    expect((await call("GET", "/__test__/fingerprint")).body.counts.jams).toBe(1);
    expect((await call("GET", "/__test__/webhook-deliveries")).body.data.length).toBeGreaterThan(0);
    expect((await call("POST", "/__test__/clock", { body: { advance: "P1M" } })).status).toBe(400);
  });

  it("hides every test endpoint without test mode", async () => {
    for (const [m, p] of [
      ["POST", "/__test__/reset"],
      ["GET", "/__test__/clock"],
      ["GET", "/__test__/events"],
      ["GET", "/__test__/fingerprint"],
      ["GET", "/__test__/webhook-deliveries"],
    ] as const) {
      expect((await call(m, p, { at: prodBase })).status).toBe(404);
    }
  });

  it("exercised every operation of the contract", () => {
    const all = operations.map((o) => `${o.method} ${o.template}`);
    const missing = all.filter((o) => !exercised.has(o));
    expect(missing).toEqual([]);
  });
});
