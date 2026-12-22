// Read side (SPEC §6): projections fold store events in global order into query views and
// keep one checkpoint each; they never decide and never touch the write side.
import { describe, expect, it } from "vitest";
import type { DomainEvent } from "#domain/events.ts";
import { MemoryEventStore } from "#eventstore/memory-event-store.ts";
import { PROJECTIONS, createReadModel } from "#projections/read-model.ts";
import { Projector } from "#projections/projector.ts";

const AT = "2027-02-20T09:00:00.500Z";
const SCHEDULE = {
  startsAt: "2027-03-01T10:00:00Z",
  submissionDeadline: "2027-03-03T10:00:00Z",
  judgingEndsAt: "2027-03-05T10:00:00Z",
};

const jamScheduled = (jamId: string, slug: string): DomainEvent => ({
  type: "JamScheduled",
  data: {
    jamId,
    slug,
    title: `Jam ${slug}`,
    ownerId: "usr_org",
    theme: "Echoes",
    timeZone: "Europe/Madrid",
    maxTeamSize: 4,
    aiPolicy: "allowed",
    graceMinutes: 0,
    minRatings: 1,
    judgeWeight: 2,
    judgeWeights: { staff: 2, guest: 3 },
    criteria: [{ key: "fun", name: "Fun", weight: 1 }],
    aiUsageCriterion: null,
    schedule: SCHEDULE,
    at: AT,
  },
});

const registered = (id: string, handle: string): DomainEvent => ({
  type: "ParticipantRegistered",
  data: { participantId: id, handle, role: "participant", judgeType: null, at: AT },
});

const team = { teamId: "team_1", jamId: "jam_1", jamSlug: "spring", at: AT };
const content = {
  title: "Echo Run",
  description: "",
  buildUrl: "https://build.example.test/echo",
  sourceUrl: "https://src.example.test/echo",
  aiDeclaration: { used: false, tools: [] },
};
const subChanged = (version: number) => ({
  ...content,
  submissionId: "sub_1",
  jamId: "jam_1",
  jamSlug: "spring",
  teamId: "team_1",
  version,
  late: false,
  at: AT,
});

/** The store events of a small jam, in the order handlers would append them. */
const HISTORY: [string, DomainEvent][] = [
  ["participant-usr_ann", registered("usr_ann", "ann")],
  ["participant-usr_bob", registered("usr_bob", "bob")],
  ["jam-jam_1", jamScheduled("jam_1", "spring")],
  ["jam-jam_2", jamScheduled("jam_2", "autumn")],
  [
    "jam-jam_1",
    {
      type: "JamPhaseChanged",
      data: {
        jamId: "jam_1",
        slug: "spring",
        from: "draft",
        to: "registration",
        trigger: "manual",
        at: AT,
      },
    },
  ],
  ["team-team_1", { type: "TeamFormed", data: { ...team, name: "Rockets", captainId: "usr_ann" } }],
  ["team-team_1", { type: "MemberJoined", data: { ...team, participantId: "usr_bob" } }],
  ["submission-sub_1", { type: "SubmissionCreated", data: subChanged(1) }],
  [
    "submission-sub_1",
    { type: "SubmissionRevised", data: { ...subChanged(2), title: "Echo Run 2" } },
  ],
  [
    "ballot-usr_cid-sub_1",
    {
      type: "RatingCast",
      data: {
        submissionId: "sub_1",
        jamSlug: "spring",
        raterId: "usr_cid",
        raterRole: "participant",
        weight: 1,
        scores: { fun: 4 },
        replaced: false,
        at: AT,
      },
    },
  ],
  [
    "ballot-usr_dan-sub_1",
    {
      type: "RatingCast",
      data: {
        submissionId: "sub_1",
        jamSlug: "spring",
        raterId: "usr_dan",
        raterRole: "participant",
        weight: 1,
        scores: { fun: 2 },
        replaced: false,
        at: AT,
      },
    },
  ],
  [
    "ballot-usr_dan-sub_1",
    {
      type: "RatingWithdrawn",
      data: {
        submissionId: "sub_1",
        jamSlug: "spring",
        raterId: "usr_dan",
        reason: "withdrawn",
        at: AT,
      },
    },
  ],
  [
    "participant-usr_bob",
    {
      type: "ParticipantDeleted",
      data: { participantId: "usr_bob", pseudonym: "deleted-0a1b2c3d", at: AT },
    },
  ],
];

async function given(history = HISTORY): Promise<MemoryEventStore> {
  const store = new MemoryEventStore();
  for (const [streamId, e] of history)
    await store.append(
      streamId,
      await store.streamVersion(streamId),
      [{ type: e.type, data: e.data }],
      {
        recordedAt: AT,
      },
    );
  return store;
}

async function projected() {
  const store = await given();
  const rm = createReadModel();
  rm.apply(await store.readAll());
  return rm;
}

describe("read model", () => {
  it("declares the six projections of SPEC §6 and checkpoints each one", async () => {
    expect([...PROJECTIONS].sort()).toEqual(
      [
        "audit_timeline",
        "jam_view",
        "leaderboard_final",
        "leaderboard_live",
        "submission_list",
        "team_view",
      ].sort(),
    );
    const rm = await projected();
    expect(rm.position).toBe(HISTORY.length);
    for (const p of PROJECTIONS) expect(rm.checkpoints()[p]).toBe(HISTORY.length);
  });

  it("jam_view keeps each jam by slug and lists the newest first", async () => {
    const rm = await projected();
    expect(rm.jam("spring")).toMatchObject({ id: "jam_1", phase: "registration", theme: "Echoes" });
    expect(rm.jam("nope")).toBeUndefined();
    expect(rm.jams().map((j) => j.slug)).toEqual(["autumn", "spring"]);
  });

  it("team_view resolves member handles and pseudonymizes deleted participants (CS5)", async () => {
    const rm = await projected();
    expect(rm.team("team_1")).toEqual({
      id: "team_1",
      jamSlug: "spring",
      name: "Rockets",
      captainId: "usr_ann",
      members: [
        { participantId: "usr_ann", handle: "ann", joinedAt: "2027-02-20T09:00:00Z" },
        { participantId: "usr_bob", handle: "deleted-0a1b2c3d", joinedAt: "2027-02-20T09:00:00Z" },
      ],
      createdAt: "2027-02-20T09:00:00Z",
    });
  });

  it("submission_list keeps the latest version, oldest submission first", async () => {
    const rm = await projected();
    const subs = rm.submissionsOf("spring");
    expect(subs.map((s) => [s.id, s.version, s.title])).toEqual([["sub_1", 2, "Echo Run 2"]]);
    expect(rm.submission("sub_1")?.teamId).toBe("team_1");
    expect(rm.submissionsOf("autumn")).toEqual([]);
  });

  it("leaderboard_live counts active ratings and ballots answer rating reads", async () => {
    const rm = await projected();
    expect(rm.leaderboardLive("spring")).toEqual([
      { submissionId: "sub_1", teamId: "team_1", teamName: "Rockets", ratingsCount: 1 },
    ]);
    expect(rm.rating("sub_1", "usr_cid")).toMatchObject({ scores: { fun: 4 }, weight: 1 });
    expect(rm.rating("sub_1", "usr_dan")).toBeNull();
  });

  it("audit_timeline records every fact of a jam with its position", async () => {
    const rm = await projected();
    const audit = rm.audit("spring");
    expect(audit[0]).toEqual({ position: 3, type: "JamScheduled", streamId: "jam-jam_1", at: AT });
    expect(audit.map((a) => a.type)).toContain("RatingWithdrawn");
    expect(audit.every((a, i) => i === 0 || a.position > audit[i - 1]!.position)).toBe(true);
  });

  it("leaderboard_final keeps the published sheet", async () => {
    const store = await given([
      ...HISTORY,
      [
        "results-jam_1",
        {
          type: "ResultsPublished",
          data: {
            jamId: "jam_1",
            slug: "spring",
            publishedAt: "2027-03-05T10:00:00Z",
            rankedCount: 0,
            unrankedCount: 0,
            winnerSubmissionId: null,
            entries: [],
            at: AT,
          },
        },
      ],
    ]);
    const rm = createReadModel();
    expect(rm.results("spring")).toBeNull();
    rm.apply(await store.readAll());
    expect(rm.results("spring")).toEqual({ publishedAt: "2027-03-05T10:00:00Z", entries: [] });
  });

  it("ratingsOf keeps one submission's ballots in first-vote order, withdrawn ones out (E123)", async () => {
    const cast = (submissionId: string, raterId: string, fun: number): [string, DomainEvent] => [
      `ballot-${raterId}-${submissionId}`,
      {
        type: "RatingCast",
        data: {
          submissionId,
          jamSlug: "spring",
          raterId,
          raterRole: "participant",
          weight: 1,
          scores: { fun },
          replaced: false,
          at: AT,
        },
      },
    ];
    const store = await given([
      ...HISTORY,
      cast("sub_10", "usr_eve", 3),
      cast("sub_1", "usr_fay", 1),
      cast("sub_1", "usr_cid", 5),
    ]);
    const rm = createReadModel();
    rm.apply(await store.readAll());
    expect(rm.ratingsOf("sub_1").map((r) => [r.raterId, r.scores.fun])).toEqual([
      ["usr_cid", 5],
      ["usr_fay", 1],
    ]);
    expect(rm.ratingsOf("sub_10").map((r) => r.raterId)).toEqual(["usr_eve"]);
    expect(rm.ratingsOf("sub_none")).toEqual([]);
  });

  it("ignores events it has already applied (idempotent catch-up)", async () => {
    const store = await given();
    const rm = createReadModel();
    const all = await store.readAll();
    rm.apply(all);
    rm.apply(all);
    expect(rm.leaderboardLive("spring")[0]!.ratingsCount).toBe(1);
    expect(rm.jams()).toHaveLength(2);
  });
});

describe("Projector", () => {
  it("catches up on start, follows new appends and waits for a position", async () => {
    const store = await given(HISTORY.slice(0, 3));
    const rm = createReadModel();
    const projector = new Projector(store, rm);
    await projector.start();
    expect(rm.position).toBe(3);
    await store.append("jam-jam_2", 0, [
      { type: "JamScheduled", data: jamScheduled("jam_2", "autumn").data },
    ]);
    expect(await projector.waitFor(4, 2000)).toBe(true);
    expect(rm.jam("autumn")).toBeDefined();
    expect(await projector.waitFor(99, 50)).toBe(false);
    projector.stop();
  });

  it("rebuilds from zero", async () => {
    const store = await given();
    const projector = new Projector(store, createReadModel());
    await projector.start();
    const fresh = await projector.rebuild();
    expect(fresh.position).toBe(HISTORY.length);
    expect(fresh.team("team_1")?.members).toHaveLength(2);
    projector.stop();
  });
  it("audit_timeline keeps every row through column growth (D3 amendment 2)", () => {
    const rm = createReadModel();
    const rows = Array.from({ length: 700 }, (_, i) => ({
      streamId: `team-t${i}`,
      streamVersion: 1,
      globalPosition: i + 1,
      type: "TeamFormed",
      schemaVersion: 1,
      data: {
        teamId: `t${i}`,
        jamSlug: i % 2 ? "odd" : "even",
        name: `T${i}`,
        captainId: "u",
        at: AT,
      },
      metadata: {},
      recordedAt: AT,
    }));
    rm.apply(rows);
    const odd = rm.audit("odd");
    expect(odd).toHaveLength(350);
    expect(odd[349]).toEqual({ position: 700, type: "TeamFormed", streamId: "team-t699", at: AT });
    expect(rm.audit("even")[0]).toEqual({
      position: 1,
      type: "TeamFormed",
      streamId: "team-t0",
      at: AT,
    });
    odd.pop(); // a copy: the timeline itself is not changed by its reader
    expect(rm.audit("odd")).toHaveLength(350);
  });
});
