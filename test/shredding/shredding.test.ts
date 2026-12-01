// Crypto-shredding (SPEC §7, CS5, ADR-0006): personal fields are stored as AES-256-GCM envelopes
// under one data key per participant, wrapped by a master key generated at boot. Erasure deletes
// the wrapped key, rebuilds the projections and records an audit event; an exhaustive search of
// every surface the server keeps or serves then finds no plaintext of the erased participant.
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ERASED, KeyVault, type Envelope } from "#adapters/crypto/key-vault.ts";
import { createServer } from "../../apps/server/main.ts";

const seeded = (seed: number) => {
  let n = seed;
  return (size: number) => Buffer.alloc(size, (n = (n + 1) % 256));
};

describe("KeyVault (AES-256-GCM, one key per participant)", () => {
  it("seals a field into a v1 envelope that opens back to the plaintext", () => {
    const vault = new KeyVault({ masterKey: randomBytes(32) });
    const env = vault.seal("usr_a", "alice-handle");
    expect(Object.keys(env).sort()).toEqual(["ct", "enc", "iv", "kid", "tag"]);
    expect(env.enc).toBe("v1");
    expect(Buffer.from(env.iv, "base64")).toHaveLength(12);
    expect(Buffer.from(env.tag, "base64")).toHaveLength(16);
    expect(JSON.stringify(env)).not.toContain("alice-handle");
    expect(vault.open(env)).toBe("alice-handle");
  });

  it("uses one data key per participant and a fresh nonce per seal", () => {
    const vault = new KeyVault({ masterKey: randomBytes(32) });
    const a1 = vault.seal("usr_a", "same");
    const a2 = vault.seal("usr_a", "same");
    const b = vault.seal("usr_b", "same");
    expect(a1.kid).toBe(a2.kid);
    expect(b.kid).not.toBe(a1.kid);
    expect(a1.iv).not.toBe(a2.iv);
    expect(a1.ct).not.toBe(a2.ct);
  });

  it("stores only wrapped keys in participant_keys, never the master key", () => {
    const master = randomBytes(32);
    const vault = new KeyVault({ masterKey: master, random: seeded(7) });
    vault.seal("usr_a", "x");
    const rows = vault.rows();
    expect(rows).toEqual([
      {
        kid: expect.any(String),
        participantId: "usr_a",
        wrapped: expect.any(String),
        erasedAt: null,
      },
    ]);
    expect(JSON.stringify(rows)).not.toContain(master.toString("base64"));
    expect(JSON.stringify(rows)).not.toContain(master.toString("hex"));
  });

  it("opens to [erased] once the key is deleted, and records when", () => {
    const vault = new KeyVault({ masterKey: randomBytes(32) });
    const env = vault.seal("usr_a", "alice-handle");
    vault.erase("usr_a", "2027-03-05T10:00:00.000Z");
    expect(vault.open(env)).toBe(ERASED);
    expect(ERASED).toBe("[erased]");
    expect(vault.rows()).toEqual([
      { kid: env.kid, participantId: "usr_a", wrapped: null, erasedAt: "2027-03-05T10:00:00.000Z" },
    ]);
    expect(() => vault.seal("usr_a", "again")).toThrow(/erased/);
  });

  it("refuses a tampered ciphertext instead of returning garbage", () => {
    const vault = new KeyVault({ masterKey: randomBytes(32) });
    const env = vault.seal("usr_a", "alice-handle");
    const ct = Buffer.from(env.ct, "base64");
    ct[0] = ct[0]! ^ 1;
    const forged: Envelope = { ...env, ct: ct.toString("base64") };
    expect(() => vault.open(forged)).toThrow();
  });

  it("cannot open another vault's envelopes (different master key)", () => {
    const env = new KeyVault({ masterKey: randomBytes(32) }).seal("usr_a", "alice-handle");
    expect(new KeyVault({ masterKey: randomBytes(32) }).open(env)).toBe(ERASED);
  });
});

describe("erasure through the API", () => {
  const PORT = 21817;
  const BASE = `http://127.0.0.1:${PORT}`;
  const NEEDLE = "shred-sara";
  let server: Awaited<ReturnType<typeof createServer>>;
  let org: string;
  let sara: string;
  let saraId: string;
  let teamId: string;
  let rawBefore: string;
  let beforeView: Record<string, unknown>;

  async function call(method: string, path: string, body?: unknown, bearer?: string) {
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
      text,
      body: (text ? JSON.parse(text) : {}) as Record<string, unknown>,
    };
  }
  async function ok(method: string, path: string, body?: unknown, bearer?: string) {
    const r = await call(method, path, body, bearer);
    if (r.status >= 300) throw new Error(`${method} ${path} -> ${r.status} ${r.text}`);
    return r.body;
  }
  const rawLog = async () => JSON.stringify(await server.eventStore().readAll(0));

  beforeAll(async () => {
    server = await createServer({ testMode: true, store: "memory" });
    await server.listen(PORT);
    await ok("POST", "/__test__/reset");
    org = (await ok("POST", "/api/v1/auth/demo-token", { role: "organizer", handle: "shred-olga" }))
      .accessToken as string;
    const t = await ok("POST", "/api/v1/auth/demo-token", { role: "participant", handle: NEEDLE });
    sara = t.accessToken as string;
    saraId = (t.user as { id: string }).id;
    await ok(
      "POST",
      "/api/v1/jams",
      {
        slug: "shred-jam",
        title: "Shredding",
        theme: "Ashes",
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
    await ok("POST", "/api/v1/jams/shred-jam/phase-transitions", { to: "registration" }, org);
    teamId = (await ok("POST", "/api/v1/jams/shred-jam/teams", { name: "Embers" }, sara))
      .id as string;
    rawBefore = await rawLog();
    beforeView = await ok("GET", `/api/v1/participants/${saraId}`);
    const del = await call("DELETE", `/api/v1/participants/${saraId}`, undefined, sara);
    expect(del.status).toBe(204);
  }, 60_000);
  afterAll(async () => {
    await server?.close();
  });

  it("never writes the plaintext to the log: the handle is an AES-256-GCM envelope", async () => {
    expect(beforeView.handle).toBe(NEEDLE);
    expect(rawBefore).not.toContain(NEEDLE);
    const registered = (await server.eventStore().readStream(`participant-${saraId}`))[0]!;
    expect(registered.type).toBe("ParticipantRegistered");
    expect(registered.data.handle).toMatchObject({ enc: "v1", kid: expect.any(String) });
  });

  it("deletes the participant's key and records erased_at", () => {
    const row = server
      .keyVault()
      .rows()
      .find((r) => r.participantId === saraId)!;
    expect(row.wrapped).toBeNull();
    expect(row.erasedAt).toEqual(expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/));
  });

  it("audits who erased whom and when", async () => {
    const audit = (await server.eventStore().readAll(0)).filter(
      (e) => e.type === "PersonalDataErased",
    );
    expect(audit).toHaveLength(1);
    expect(audit[0]!.streamId).toBe(`participant-${saraId}`);
    expect(audit[0]!.data).toEqual({
      participantId: saraId,
      erasedBy: saraId,
      fields: ["handle"],
      at: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
    });
    expect(audit[0]!.metadata).toMatchObject({ actor: saraId });
  });

  it("reads the erased field as [erased] after the rebuild", async () => {
    const stream = await ok("GET", `/api/v1/streams/participant-${saraId}`, undefined, org);
    const reg = (stream.events as { type: string; data: { handle: unknown } }[]).find(
      (e) => e.type === "ParticipantRegistered",
    )!;
    expect(reg.data.handle).toBe("[erased]");
    const p = await ok("GET", `/api/v1/participants/${saraId}`);
    expect(p).toMatchObject({ id: saraId, deleted: true });
    expect(p.handle).toMatch(/^deleted-[0-9a-f]{8}$/);
  });

  it("leaves no plaintext anywhere (exhaustive search)", async () => {
    const surfaces: Record<string, string> = {
      log: await rawLog(),
      participant_keys: JSON.stringify(server.keyVault().rows()),
      participant: (await call("GET", `/api/v1/participants/${saraId}`)).text,
      stream: (await call("GET", `/api/v1/streams/participant-${saraId}`, undefined, org)).text,
      team: (await call("GET", `/api/v1/teams/${teamId}`)).text,
      jam: (await call("GET", "/api/v1/jams/shred-jam")).text,
      jams: (await call("GET", "/api/v1/jams")).text,
      projections: (await call("GET", "/api/v1/projections")).text,
      integration: (await call("GET", "/__test__/events")).text,
      fingerprint: (await call("GET", "/__test__/fingerprint")).text,
      webhooks: (await call("GET", "/__test__/webhook-deliveries")).text,
    };
    const leaks = Object.entries(surfaces)
      .filter(([, text]) => text.includes(NEEDLE))
      .map(([name]) => name);
    expect(leaks).toEqual([]);
  });
});
