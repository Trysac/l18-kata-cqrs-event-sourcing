import { describe, expect, it } from "vitest";
import { foldEmitted, type JamEvent } from "#domain/events.ts";
import {
  createJam,
  evolveJam,
  extendDeadline,
  refreshDue,
  refreshJam,
  registerWebhook,
  themeVisible,
  transitionJam,
  type Jam,
} from "#domain/jam.ts";
import {
  NOW,
  ann,
  at,
  data,
  expectRejected,
  givenJam,
  jamInput,
  organizer,
  otherOrganizer,
  types,
  world,
} from "./fixtures.ts";

const create = (body = jamInput(), slugTaken = false, actor = organizer) =>
  createJam({ jamId: "jam_1", actor, body, now: NOW }, slugTaken);

const fold = (jam: Jam, emitted: ReturnType<typeof create>) =>
  foldEmitted<Jam | null, JamEvent>(jam, emitted, "jam-jam_1", evolveJam)!;

describe("createJam", () => {
  it("schedules the jam with the documented defaults", () => {
    const out = create();
    expect(out).toHaveLength(1);
    expect(out[0]!.streamId).toBe("jam-jam_1");
    expect(out[0]!.event.type).toBe("JamScheduled");
    expect(data(out[0])).toEqual({
      jamId: "jam_1",
      slug: "spring-jam",
      title: "Spring Jam",
      ownerId: "usr_org",
      theme: "Echoes",
      timeZone: "Europe/Madrid",
      maxTeamSize: 4,
      aiPolicy: "disclosed",
      graceMinutes: 30,
      minRatings: 3,
      judgeWeight: 2,
      judgeWeights: { staff: 2, guest: 3 },
      criteria: [
        { key: "fun", name: "Fun", weight: 2 },
        { key: "art", name: "Art", weight: 1 },
      ],
      aiUsageCriterion: null,
      schedule: {
        startsAt: "2027-03-01T10:00:00Z",
        submissionDeadline: "2027-03-03T10:00:00Z",
        judgingEndsAt: "2027-03-05T10:00:00Z",
      },
      at: "2027-02-20T09:00:00.123Z",
    });
  });

  it("keeps explicit settings and appends the ai-usage criterion when enabled", () => {
    const out = create(
      jamInput({
        maxTeamSize: 2,
        aiPolicy: "forbidden",
        graceMinutes: 0,
        minRatings: 1,
        judgeWeight: 5,
        judgeWeights: { staff: 4, guest: 6 },
        aiUsageCriterion: { enabled: true, weight: 0.5 },
      }),
    );
    const d = data(out[0]);
    expect(d.maxTeamSize).toBe(2);
    expect(d.aiPolicy).toBe("forbidden");
    expect(d.graceMinutes).toBe(0);
    expect(d.minRatings).toBe(1);
    expect(d.judgeWeight).toBe(4);
    expect(d.judgeWeights).toEqual({ staff: 4, guest: 6 });
    expect(d.aiUsageCriterion).toEqual({ enabled: true, weight: 0.5 });
    expect(d.criteria).toEqual([
      { key: "fun", name: "Fun", weight: 2 },
      { key: "art", name: "Art", weight: 1 },
      { key: "ai-usage", name: "AI usage", weight: 0.5 },
    ]);
  });

  it("uses judgeWeight as the staff weight when judgeWeights is absent", () => {
    const d = data(create(jamInput({ judgeWeight: 7 }))[0]);
    expect(d.judgeWeights).toEqual({ staff: 7, guest: 3 });
  });

  it("stores a disabled ai-usage criterion without adding the criterion", () => {
    const d = data(create(jamInput({ aiUsageCriterion: { enabled: false, weight: 1 } }))[0]);
    expect(d.aiUsageCriterion).toEqual({ enabled: false, weight: 1 });
    expect((d.criteria as unknown[]).length).toBe(2);
  });

  it("rejects non-organizers before anything else", () => {
    expectRejected(
      () => create(jamInput({ timeZone: "Nowhere" }), true, ann),
      "forbidden",
      "only organizers create jams",
    );
  });

  it("rejects a taken slug before validating the body", () => {
    expectRejected(
      () => create(jamInput({ timeZone: "Nowhere" }), true),
      "slug-taken",
      "slug spring-jam is taken",
    );
  });

  it("rejects an unknown time zone", () => {
    expectRejected(
      () => create(jamInput({ timeZone: "Mars/Olympus" })),
      "validation-failed",
      undefined,
      "/timeZone",
    );
  });

  it("rejects duplicate and reserved criterion keys in order", () => {
    const dup = [
      { key: "fun", name: "Fun", weight: 1 },
      { key: "fun", name: "Fun 2", weight: 1 },
      { key: "ai-usage", name: "AI", weight: 1 },
    ];
    expectRejected(
      () => create(jamInput({ criteria: dup })),
      "validation-failed",
      "duplicate criterion key fun",
      "/criteria/1/key",
    );
    const reserved = [{ key: "ai-usage", name: "AI", weight: 1 }];
    expectRejected(() => create(jamInput({ criteria: reserved })), "reserved-criterion-key");
  });

  it.each(["startsAt", "submissionDeadline", "judgingEndsAt"] as const)(
    "rejects an unparseable %s with its pointer",
    (field) => {
      const schedule = { ...jamInput().schedule, [field]: "tomorrow" };
      expectRejected(
        () => create(jamInput({ schedule })),
        "validation-failed",
        "not a representable RFC 3339 instant",
        `/schedule/${field}`,
      );
    },
  );

  it("requires the deadline strictly after the start", () => {
    const schedule = { ...jamInput().schedule, submissionDeadline: "2027-03-01T10:00:00Z" };
    expectRejected(
      () => create(jamInput({ schedule })),
      "validation-failed",
      "submissionDeadline must be after startsAt",
      "/schedule/submissionDeadline",
    );
  });

  it("requires judging to end strictly after deadline + grace", () => {
    const schedule = { ...jamInput().schedule, judgingEndsAt: "2027-03-03T10:30:00Z" };
    expectRejected(
      () => create(jamInput({ schedule })),
      "validation-failed",
      "judgingEndsAt must be after submissionDeadline + graceMinutes",
      "/schedule/judgingEndsAt",
    );
    const ok = { ...jamInput().schedule, judgingEndsAt: "2027-03-03T10:30:00.001Z" };
    expect(create(jamInput({ schedule: ok }))).toHaveLength(1);
  });
});

describe("evolveJam", () => {
  it("starts in draft with the creation instant floored to seconds", () => {
    const jam = givenJam();
    expect(jam.id).toBe("jam_1");
    expect(jam.phase).toBe("draft");
    expect(jam.createdAt).toBe("2027-02-20T09:00:00Z");
    expect(jam.lastTransitionAt).toBeNull();
    expect(jam.extensions).toEqual([]);
  });

  it("ignores events before the jam exists", () => {
    const e: JamEvent = {
      type: "ThemeRevealed",
      data: { jamId: "j", slug: "s", theme: "t", at: "x" },
    };
    expect(evolveJam(null, e)).toBeNull();
  });

  it("does not change state on ThemeRevealed", () => {
    const jam = givenJam("running");
    const e: JamEvent = {
      type: "ThemeRevealed",
      data: { jamId: "jam_1", slug: "s", theme: "t", at: "x" },
    };
    expect(evolveJam(jam, e)).toBe(jam);
  });
});

describe("theme visibility (I2)", () => {
  it.each([
    ["draft", false],
    ["registration", false],
    ["running", true],
    ["results", true],
  ] as const)("in %s is %s for others", (phase, visible) => {
    expect(themeVisible(givenJam(phase), "usr_ann")).toBe(visible);
    expect(themeVisible(givenJam(phase), null)).toBe(visible);
    expect(themeVisible(givenJam(phase), "usr_org")).toBe(true);
  });
});

describe("transitionJam", () => {
  it("lets only the owner move the jam", () => {
    expectRejected(
      () =>
        transitionJam({ actor: otherOrganizer, to: "registration", now: NOW }, givenJam(), world()),
      "forbidden",
      "only the owner changes the jam",
    );
  });

  it("allows only the next phase", () => {
    expectRejected(
      () => transitionJam({ actor: organizer, to: "running", now: NOW }, givenJam(), world()),
      "invalid-phase-transition",
      "jam is draft; the next phase is registration",
    );
    expectRejected(
      () =>
        transitionJam({ actor: organizer, to: "draft", now: NOW }, givenJam("archived"), world()),
      "invalid-phase-transition",
      "jam is archived; the next phase is none",
    );
  });

  it("emits a manual phase change at now", () => {
    const out = transitionJam(
      { actor: organizer, to: "registration", now: NOW },
      givenJam(),
      world(),
    );
    expect(types(out)).toEqual(["JamPhaseChanged"]);
    expect(data(out[0])).toEqual({
      jamId: "jam_1",
      slug: "spring-jam",
      from: "draft",
      to: "registration",
      trigger: "manual",
      at: "2027-02-20T09:00:00.123Z",
    });
  });

  it("applies due scheduled transitions right after the manual one", () => {
    const now = at("2027-03-01T10:00:00Z");
    const out = transitionJam({ actor: organizer, to: "registration", now }, givenJam(), world());
    expect(types(out)).toEqual(["JamPhaseChanged", "JamPhaseChanged", "ThemeRevealed"]);
    expect(data(out[1])).toMatchObject({
      from: "registration",
      to: "running",
      trigger: "schedule",
    });
    expect(data(out[2])).toEqual({
      jamId: "jam_1",
      slug: "spring-jam",
      theme: "Echoes",
      at: "2027-03-01T10:00:00Z",
    });
  });

  it("locks every submission when leaving running", () => {
    const w = world([
      { id: "sub_1", teamId: "team_1", version: 2, createdAt: "2027-03-01T11:00:00Z" },
      { id: "sub_2", teamId: "team_2", version: 1, createdAt: "2027-03-01T12:00:00Z" },
    ]);
    const out = transitionJam(
      { actor: organizer, to: "submissions_closed", now: NOW },
      givenJam("running"),
      w,
    );
    expect(types(out)).toEqual(["JamPhaseChanged", "SubmissionLocked", "SubmissionLocked"]);
    expect(out[1]).toEqual({
      streamId: "submission-sub_1",
      event: {
        type: "SubmissionLocked",
        data: {
          submissionId: "sub_1",
          jamSlug: "spring-jam",
          version: 2,
          at: "2027-02-20T09:00:00.123Z",
        },
      },
    });
    expect(out[2]!.streamId).toBe("submission-sub_2");
  });

  it("publishes results when entering results, on the results stream", () => {
    const now = at("2027-03-04T10:00:00.900Z");
    const w = world(
      [{ id: "sub_1", teamId: "team_1", version: 1, createdAt: "2027-03-01T11:00:00Z" }],
      {
        sub_1: [{ weight: 1, scores: { fun: 4, art: 2 } }],
      },
    );
    const out = transitionJam(
      { actor: organizer, to: "results", now },
      givenJam("judging", { minRatings: 1 }),
      w,
    );
    expect(types(out)).toEqual(["JamPhaseChanged", "ResultsPublished"]);
    expect(out[1]!.streamId).toBe("results-jam_1");
    expect(data(out[1])).toMatchObject({
      jamId: "jam_1",
      slug: "spring-jam",
      publishedAt: "2027-03-04T10:00:00Z",
      rankedCount: 1,
      unrankedCount: 0,
      winnerSubmissionId: "sub_1",
      at: "2027-03-04T10:00:00Z",
    });
  });
});

describe("refreshJam (I1)", () => {
  it("is not due before the start or in draft", () => {
    expect(refreshDue(givenJam("registration"), at("2027-03-01T09:59:59.999Z"))).toBe(false);
    expect(refreshDue(givenJam("draft"), at("2027-04-01T00:00:00Z"))).toBe(false);
    expect(refreshDue(null, NOW)).toBe(false);
    expect(refreshJam(givenJam("registration"), at("2027-03-01T09:59:59Z"), world())).toEqual([]);
  });

  it("starts the jam exactly at startsAt, stamped with startsAt", () => {
    const now = at("2027-03-01T10:00:00Z");
    expect(refreshDue(givenJam("registration"), now)).toBe(true);
    const out = refreshJam(givenJam("registration"), now, world());
    expect(types(out)).toEqual(["JamPhaseChanged", "ThemeRevealed"]);
    expect(data(out[0])).toMatchObject({
      from: "registration",
      to: "running",
      trigger: "schedule",
      at: "2027-03-01T10:00:00Z",
    });
  });

  it("closes submissions only strictly after deadline + grace", () => {
    const jam = givenJam("running");
    expect(refreshDue(jam, at("2027-03-03T10:30:00Z"))).toBe(false);
    const out = refreshJam(jam, at("2027-03-03T10:30:00.001Z"), world());
    expect(data(out[0])).toMatchObject({ to: "submissions_closed", at: "2027-03-03T10:30:00Z" });
  });

  it("publishes results at judgingEndsAt", () => {
    const jam = givenJam("judging");
    expect(refreshDue(jam, at("2027-03-05T09:59:59Z"))).toBe(false);
    const out = refreshJam(jam, at("2027-03-05T10:00:00Z"), world());
    expect(types(out)).toEqual(["JamPhaseChanged", "ResultsPublished"]);
    expect(data(out[0])).toMatchObject({ to: "results", at: "2027-03-05T10:00:00Z" });
  });

  it("never moves submissions_closed to judging on its own", () => {
    expect(refreshDue(givenJam("submissions_closed"), at("2028-01-01T00:00:00Z"))).toBe(false);
  });

  it("chains every due transition and stamps late ones no earlier than the previous change", () => {
    const jam = { ...givenJam("registration"), lastTransitionAt: "2027-03-02T00:00:00Z" };
    const out = refreshJam(jam, at("2027-03-04T00:00:00Z"), world());
    expect(types(out)).toEqual(["JamPhaseChanged", "ThemeRevealed", "JamPhaseChanged"]);
    expect(data(out[0])).toMatchObject({ to: "running", at: "2027-03-02T00:00:00Z" });
    expect(data(out[2])).toMatchObject({
      from: "running",
      to: "submissions_closed",
      at: "2027-03-03T10:30:00Z",
    });
    const after = fold(jam, out);
    expect(after.phase).toBe("submissions_closed");
    expect(after.lastTransitionAt).toBe("2027-03-03T10:30:00Z");
  });
});

describe("extendDeadline (CS4)", () => {
  const extend = (jam: Jam, extendBy: object, actor = organizer) =>
    extendDeadline({ actor, extendBy, reason: "server outage", now: NOW }, jam);

  it("lets only the owner extend", () => {
    expectRejected(
      () => extend(givenJam("running"), { hours: 1 }, otherOrganizer),
      "forbidden",
      "only the owner changes the jam",
    );
  });

  it.each(["submissions_closed", "judging", "results", "archived"] as const)(
    "is not allowed in %s",
    (phase) => {
      expectRejected(
        () => extend(givenJam(phase), { hours: 1 }),
        "extension-not-allowed",
        `jam is ${phase}`,
      );
    },
  );

  it.each(["draft", "registration", "running"] as const)(
    "shifts deadline and judging end in %s",
    (phase) => {
      const out = extend(givenJam(phase), { hours: 2, minutes: 15 });
      expect(data(out[0])).toEqual({
        jamId: "jam_1",
        slug: "spring-jam",
        extendBy: { hours: 2, minutes: 15 },
        reason: "server outage",
        schedule: {
          startsAt: "2027-03-01T10:00:00Z",
          submissionDeadline: "2027-03-03T12:15:00Z",
          judgingEndsAt: "2027-03-05T12:15:00Z",
        },
        at: "2027-02-20T09:00:00.123Z",
      });
    },
  );

  it("keeps the local wall-clock time across a DST change when extending by days", () => {
    // Europe/Madrid moves to summer time on 2027-03-28: 10:00 UTC (11:00 local) → 09:00 UTC (11:00 local)
    const jam = givenJam("running", {
      schedule: {
        startsAt: "2027-03-20T10:00:00Z",
        submissionDeadline: "2027-03-27T10:00:00Z",
        judgingEndsAt: "2027-03-27T20:00:00Z",
      },
    });
    const out = extend(jam, { days: 1 });
    expect(data(out[0]).schedule).toEqual({
      startsAt: "2027-03-20T10:00:00Z",
      submissionDeadline: "2027-03-28T09:00:00Z",
      judgingEndsAt: "2027-03-28T19:00:00Z",
    });
  });

  it("records each extension in the state", () => {
    const jam = givenJam("running");
    const after = fold(jam, extend(jam, { days: 1 }));
    expect(after.schedule.submissionDeadline).toBe("2027-03-04T10:00:00Z");
    expect(after.extensions).toEqual([
      { extendBy: { days: 1 }, reason: "server outage", at: "2027-02-20T09:00:00Z" },
    ]);
  });
});

describe("registerWebhook (CS3)", () => {
  const cmd = (actor = organizer) => ({
    actor,
    webhookId: "whk_1",
    url: "https://hooks.example.test/in",
    eventTypes: ["katajam.submission.created"],
    secret: "s3",
    now: NOW,
  });

  it("lets only the owner subscribe", () => {
    expectRejected(
      () => registerWebhook(cmd(otherOrganizer), givenJam()),
      "forbidden",
      "only the owner manages webhooks",
    );
  });

  it("registers the webhook on its own stream", () => {
    const out = registerWebhook(cmd(), givenJam());
    expect(out).toEqual([
      {
        streamId: "webhook-whk_1",
        event: {
          type: "WebhookRegistered",
          data: {
            webhookId: "whk_1",
            jamId: "jam_1",
            jamSlug: "spring-jam",
            url: "https://hooks.example.test/in",
            eventTypes: ["katajam.submission.created"],
            secret: "s3",
            at: "2027-02-20T09:00:00.123Z",
          },
        },
      },
    ]);
  });
});
