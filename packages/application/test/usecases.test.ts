// Command side (ADR-0009, ADR-0010): handlers fold streams, ask the pure deciders and append one
// atomic batch; the published language is translated from store events, never the reverse.
import { describe, expect, it, vi } from "vitest";
import { DomainError } from "#domain/errors.ts";
import { MemoryEventStore } from "#eventstore/memory-event-store.ts";
import { toIntegration } from "#application/integration.ts";
import { createUseCases, type User } from "#application/usecases.ts";
import { TestableClock } from "#shared/time.ts";

const SCHEDULE = {
  startsAt: "2027-03-01T10:00:00Z",
  submissionDeadline: "2027-03-03T10:00:00Z",
  judgingEndsAt: "2027-03-05T10:00:00Z",
};
const JAM = {
  slug: "spring-jam",
  title: "Spring Jam",
  theme: "Echoes",
  timeZone: "Europe/Madrid",
  criteria: [{ key: "fun", name: "Fun", weight: 1 }],
  schedule: SCHEDULE,
};
const TP = "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01";

function setup() {
  const store = new MemoryEventStore();
  const clock = new TestableClock("2027-02-20T09:00:00.250Z");
  let n = 0;
  const uc = createUseCases({
    store,
    clock,
    ids: { next: (prefix) => `${prefix}_${String(++n).padStart(4, "0")}` },
    secrets: { generate: () => "s".repeat(64) },
    cover: () => null,
  });
  return { store, clock, uc };
}

async function rejection(p: Promise<unknown>): Promise<DomainError> {
  const e = await p.then(
    () => null,
    (err: unknown) => err,
  );
  expect(e).toBeInstanceOf(DomainError);
  return e as DomainError;
}

describe("demo identities and jams", () => {
  it("registers a participant once and creates a jam with command metadata", async () => {
    const { store, uc } = setup();
    const org: User = await uc.demoUser({}, "organizer", "olga");
    expect(org).toEqual({ id: "usr_0001", handle: "olga", role: "organizer", judgeType: null });
    expect(await uc.demoUser({}, "organizer", "olga")).toEqual(org);
    const jam = await uc.createJam({ traceparent: TP }, org, JAM);
    expect(jam).toMatchObject({
      slug: "spring-jam",
      phase: "draft",
      theme: "Echoes",
      ownerId: org.id,
    });
    const [, scheduled] = await store.readAll();
    expect(scheduled).toMatchObject({
      streamId: `jam-${jam.id}`,
      type: "JamScheduled",
      recordedAt: "2027-02-20T09:00:00.250Z",
      metadata: { actor: org.id, traceparent: TP },
    });
    expect(typeof scheduled!.metadata.commandId).toBe("string");
  });

  it("authorizes before deciding, with the L13 detail", async () => {
    const { uc } = setup();
    const ann = await uc.demoUser({}, "participant", "ann");
    const e = await rejection(uc.createJam({}, ann, JAM));
    expect([e.code, e.message]).toEqual(["forbidden", "a participant may not jam create"]);
  });

  it("authorizes a rating withdrawal before looking the rating up (code review C3)", async () => {
    const { uc } = setup();
    const org = await uc.demoUser({}, "organizer", "olga");
    const e = await rejection(uc.withdrawRating({}, org, "sub_missing"));
    expect([e.code, e.message]).toEqual(["forbidden", "a organizer may not rating withdraw"]);
  });

  it("finds active users only", async () => {
    const { uc } = setup();
    const ann = await uc.demoUser({}, "participant", "ann");
    expect(await uc.findUser(ann.id)).toEqual(ann);
    expect(await uc.findUser("usr_none")).toBeNull();
  });
});

describe("webhooks (CS3)", () => {
  it("validates the URL, the event types and the secret in order", async () => {
    const { store, uc } = setup();
    const org = await uc.demoUser({}, "organizer", "olga");
    await uc.createJam({}, org, JAM);
    const sub = (input: { url: string; eventTypes: string[]; secret?: string }) =>
      rejection(uc.subscribeWebhook({}, org, "spring-jam", input));
    const ok = "https://hooks.example.test/kj";
    const type = "dev.katajam.jams.JamPhaseChanged.v1";
    expect((await sub({ url: "http://x.test", eventTypes: [] })).pointer).toBe("/url");
    expect((await sub({ url: ok, eventTypes: [] })).pointer).toBe("/eventTypes");
    expect((await sub({ url: ok, eventTypes: [type, "jams.Bad"] })).message).toBe(
      "unknown event type format jams.Bad",
    );
    expect((await sub({ url: ok, eventTypes: [type], secret: "short" })).pointer).toBe("/secret");
    const hook = await uc.subscribeWebhook({}, org, "spring-jam", { url: ok, eventTypes: [type] });
    expect(hook).toEqual({
      id: expect.stringMatching(/^whk_/),
      jamSlug: "spring-jam",
      url: ok,
      eventTypes: [type],
      secret: "s".repeat(64),
      createdAt: "2027-02-20T09:00:00Z",
    });
    expect(await uc.webhookTargets({ type, data: { slug: "spring-jam" } })).toEqual([
      { webhookId: hook.id, url: ok, secret: "s".repeat(64) },
    ]);
    expect(
      await uc.webhookTargets({ type: "dev.katajam.x.Y.v1", data: { slug: "spring-jam" } }),
    ).toEqual([]);
    // E127: the dispatcher asks once per published event; that must not reach the store
    const heads = vi.spyOn(store, "headPosition");
    for (let i = 0; i < 50; i++) await uc.webhookTargets({ type, data: { slug: "spring-jam" } });
    expect(heads).not.toHaveBeenCalled();
  });
});

describe("integration events", () => {
  it("translates a published store event into a CloudEvent with only the schema fields", async () => {
    const { store, uc } = setup();
    const org = await uc.demoUser({}, "organizer", "olga");
    await uc.createJam({ traceparent: TP }, org, JAM);
    const [registered, scheduled] = await store.readAll();
    expect(toIntegration(registered!, "evt_000001")).toBeNull();
    expect(toIntegration(scheduled!, "evt_000001")).toEqual({
      specversion: "1.0",
      id: "evt_000001",
      source: "/katajam/jams",
      type: "dev.katajam.jams.JamScheduled.v1",
      subject: scheduled!.data.jamId,
      time: "2027-02-20T09:00:00Z",
      datacontenttype: "application/json",
      traceparent: TP,
      data: {
        jamId: scheduled!.data.jamId,
        slug: "spring-jam",
        title: "Spring Jam",
        timeZone: "Europe/Madrid",
        schedule: SCHEDULE,
      },
    });
  });

  it("uses the context and subject of each published event", () => {
    const base = {
      globalPosition: 1,
      streamVersion: 1,
      schemaVersion: 1,
      metadata: {},
      recordedAt: "x",
    };
    const at = "2027-02-20T09:00:00.9Z";
    const rating = toIntegration(
      {
        ...base,
        streamId: "ballot-usr_a-sub_1",
        type: "RatingWithdrawn",
        data: { submissionId: "sub_1", jamSlug: "j", raterId: "usr_a", reason: "withdrawn", at },
      },
      "evt_000002",
    );
    expect(rating).toMatchObject({
      source: "/katajam/evaluation",
      subject: "sub_1",
      time: "2027-02-20T09:00:00Z",
    });
    expect(rating).not.toHaveProperty("traceparent");
    const deleted = toIntegration(
      {
        ...base,
        streamId: "participant-usr_a",
        type: "ParticipantDeleted",
        data: { participantId: "usr_a", pseudonym: "deleted-00000000", at },
      },
      "evt_000003",
    );
    expect(deleted).toMatchObject({
      type: "dev.katajam.teams.ParticipantDeleted.v1",
      subject: "usr_a",
    });
    expect(deleted!.data).toEqual({ participantId: "usr_a", pseudonym: "deleted-00000000" });
  });
});
