// SPEC §10: `GET /streams/{id}` is organizer-only and never returns decrypted personal fields of
// other participants. A live participant's sealed field is served as its envelope; an erased one
// reads `[erased]` (covered by shredding.test.ts).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer } from "../../apps/server/main.ts";

describe("stream inspection of a live participant", () => {
  const PORT = 21818;
  const BASE = `http://127.0.0.1:${PORT}`;
  const NEEDLE = "stream-pia";
  let server: Awaited<ReturnType<typeof createServer>>;
  let org: string;
  let piaId: string;

  async function ok(method: string, path: string, body?: unknown, bearer?: string) {
    const headers: Record<string, string> = {};
    if (body !== undefined) headers["content-type"] = "application/json";
    if (bearer) headers.authorization = `Bearer ${bearer}`;
    const res = await fetch(BASE + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    if (res.status >= 300) throw new Error(`${method} ${path} -> ${res.status} ${text}`);
    return { status: res.status, text, headers: res.headers };
  }

  beforeAll(async () => {
    server = await createServer({ testMode: true, store: "memory" });
    await server.listen(PORT);
    await ok("POST", "/__test__/reset");
    org = (
      JSON.parse(
        (await ok("POST", "/api/v1/auth/demo-token", { role: "organizer", handle: "stream-olga" }))
          .text,
      ) as { accessToken: string }
    ).accessToken;
    const t = JSON.parse(
      (await ok("POST", "/api/v1/auth/demo-token", { role: "participant", handle: NEEDLE })).text,
    ) as { user: { id: string } };
    piaId = t.user.id;
  }, 60_000);
  afterAll(async () => {
    await server?.close();
  });

  it("serves the sealed handle as its AES-256-GCM envelope, never the plaintext", async () => {
    const r = await ok("GET", `/api/v1/streams/participant-${piaId}`, undefined, org);
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toMatch(/application\/json/);
    expect(r.text).not.toContain(NEEDLE);
    const body = JSON.parse(r.text) as { events: { type: string; data: { handle: unknown } }[] };
    const reg = body.events.find((e) => e.type === "ParticipantRegistered")!;
    expect(reg.data.handle).toEqual({
      enc: "v1",
      kid: expect.stringMatching(/^pk_[0-9a-f]{16}$/),
      iv: expect.any(String),
      ct: expect.any(String),
      tag: expect.any(String),
    });
    const raw = (await server.eventStore().readStream(`participant-${piaId}`))[0]!;
    expect(reg.data.handle).toEqual(raw.data.handle);
  });

  it("still serves the participant's own profile in clear", async () => {
    const r = await ok("GET", `/api/v1/participants/${piaId}`);
    expect((JSON.parse(r.text) as { handle: string }).handle).toBe(NEEDLE);
  });
});
