// Read-your-writes (SPEC §6, ADR-0004): every query accepts `?minPosition=N` and waits up to 2 s for
// the read model to reach N before answering; X-Projection-Position tells the caller where it got.
// A value that is not a non-negative integer is 400 validation-failed at /minPosition.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer } from "../../../apps/server/main.ts";

const PORT = 21813;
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
const position = (r: Res) => Number(r.headers.get("x-projection-position"));

let written: number;

beforeAll(async () => {
  server = await createServer({ testMode: true, store: "memory" });
  await server.listen(PORT);
  await call("POST", "/__test__/reset");
  const t = await call("POST", "/api/v1/auth/demo-token", {
    role: "organizer",
    handle: "ryw-olga",
  });
  const org = t.body.accessToken as string;
  const jam = await call(
    "POST",
    "/api/v1/jams",
    {
      slug: "ryw-jam",
      title: "Read your writes",
      theme: "Mirrors",
      timeZone: "UTC",
      aiPolicy: "allowed",
      criteria: [{ key: "fun", name: "Fun", weight: 1 }],
      schedule: {
        startsAt: "2027-03-02T12:00:00Z",
        submissionDeadline: "2027-03-04T12:00:00Z",
        judgingEndsAt: "2027-03-08T12:00:00Z",
      },
    },
    org,
  );
  expect(jam.status).toBe(201);
  written = (await call("GET", "/api/v1/projections")).body.head as number;
}, 60_000);
afterAll(async () => {
  await server?.close();
});

describe("?minPosition= on queries", () => {
  it("answers once the read model reached the position", async () => {
    const r = await call("GET", `/api/v1/jams/ryw-jam?minPosition=${written}`);
    expect(r.status).toBe(200);
    expect(r.headers.get("x-consistency")).toBe("eventual");
    expect(position(r)).toBeGreaterThanOrEqual(written);
    expect(r.body.slug).toBe("ryw-jam");
  });

  it("waits up to 2 s for a position not reached, then answers with where it got", async () => {
    const started = performance.now();
    const r = await call("GET", `/api/v1/jams/ryw-jam?minPosition=${written + 1000}`);
    const elapsed = performance.now() - started;
    expect(r.status).toBe(200);
    expect(position(r)).toBe(written);
    expect(elapsed).toBeGreaterThanOrEqual(1_900);
    expect(elapsed).toBeLessThan(4_000);
  });

  it.each(["abc", "-1", "1.5", ""])("is 400 validation-failed for minPosition=%j", async (v) => {
    const r = await call("GET", `/api/v1/jams/ryw-jam?minPosition=${encodeURIComponent(v)}`);
    expect(r.status).toBe(400);
    expect(r.headers.get("content-type")).toMatch(/problem\+json/);
    expect(r.body.type).toMatch(/validation-failed$/);
  });
});
