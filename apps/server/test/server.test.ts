// The composed server (SPEC §6): reads come from projections and say so in their headers.
import { afterEach, describe, expect, it } from "vitest";
import { createServer } from "../main.ts";

let server: Awaited<ReturnType<typeof createServer>> | null = null;
afterEach(async () => {
  await server?.close();
  server = null;
});

const req = (method: string, url: string, body?: unknown, token?: string) =>
  server!.app.inject({
    method: method as "GET",
    url,
    headers: {
      host: "127.0.0.1:21800",
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    ...(body !== undefined ? { payload: JSON.stringify(body) } : {}),
  });

describe("server", () => {
  it("exposes lost webhook deliveries in /metrics (review C1)", async () => {
    server = await createServer({ testMode: true, store: "memory" });
    const res = await req("GET", "/metrics");
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('katajam_webhook_deliveries_lost_total{reason="queue-full"} 0');
    expect(res.body).toContain('katajam_webhook_deliveries_lost_total{reason="gave-up"} 0');
  });

  it("declares eventual consistency in meta", async () => {
    server = await createServer({ testMode: true, store: "memory" });
    const res = await req("GET", "/api/v1/meta");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      architecture: "cqrs-event-sourcing",
      consistency: "eventual",
    });
  });

  it("serves a jam written by a command from the projection, with consistency headers", async () => {
    server = await createServer({ testMode: true, store: "memory" });
    const tok = await req("POST", "/api/v1/auth/demo-token", { role: "organizer", handle: "olga" });
    expect(tok.statusCode).toBe(200);
    const token = (tok.json() as { accessToken: string }).accessToken;
    const created = await req(
      "POST",
      "/api/v1/jams",
      {
        slug: "spring-jam",
        title: "Spring Jam",
        theme: "Echoes",
        timeZone: "Europe/Madrid",
        criteria: [{ key: "fun", name: "Fun", weight: 1 }],
        schedule: {
          startsAt: "2027-03-02T10:00:00Z",
          submissionDeadline: "2027-03-03T10:00:00Z",
          judgingEndsAt: "2027-03-05T10:00:00Z",
        },
      },
      token,
    );
    expect(created.statusCode).toBe(201);
    expect(created.headers.location).toBe("/api/v1/jams/spring-jam");
    const read = await req("GET", "/api/v1/jams/spring-jam");
    expect(read.statusCode).toBe(200);
    expect(read.headers["x-consistency"]).toBe("eventual");
    expect(Number(read.headers["x-projection-position"])).toBeGreaterThanOrEqual(2);
    expect(read.json()).toMatchObject({ slug: "spring-jam", phase: "draft", theme: null });
    const events = await req("GET", "/__test__/events");
    expect(
      (events.json() as { data: { event: { type: string } }[] }).data.map((d) => d.event.type),
    ).toEqual(["dev.katajam.jams.JamScheduled.v1"]);
  });

  it("hides the test endpoints outside test mode", async () => {
    server = await createServer({ testMode: false, store: "memory" });
    expect((await req("GET", "/__test__/events")).statusCode).toBe(404);
  });
});

describe("docker-phase wiring", () => {
  it("binds 0.0.0.0 only with the explicit KATAJAM_BIND_ANY opt-in", async () => {
    const { bindHost } = await import("../main.ts");
    expect(bindHost({})).toBe("127.0.0.1");
    expect(bindHost({ KATAJAM_BIND_ANY: "1" })).toBe("127.0.0.1");
    expect(bindHost({ KATAJAM_BIND_ANY: "true" })).toBe("0.0.0.0");
  });

  it("refuses STORE=postgres without a connection", async () => {
    await expect(createServer({ testMode: true, store: "postgres" })).rejects.toThrow(
      /KATA_PG_URL/,
    );
  });

  it("reads a PostgreSQL connection with its password from a secret file", async () => {
    const { mkdtempSync, writeFileSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const { connectionFromEnv } = await import("#adapters/pg/postgres.ts");
    const dir = mkdtempSync(join(tmpdir(), "l18-pg-"));
    writeFileSync(join(dir, "pw"), "s3cret\n");
    expect(connectionFromEnv({}, "KATA_PG")).toBeNull();
    expect(
      connectionFromEnv(
        { KATA_PG_URL: "postgres://app@db:5432/l18", KATA_PG_PASSWORD_FILE: join(dir, "pw") },
        "KATA_PG",
      ),
    ).toEqual({ url: "postgres://app@db:5432/l18", password: "s3cret" });
  });
});
