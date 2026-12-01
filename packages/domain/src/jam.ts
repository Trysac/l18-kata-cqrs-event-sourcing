// Jam decider: schedule, phases (I1, I2), theme reveal, deadline extension (CS4), webhooks (CS3).
import { forbidden, invalid, rejected } from "./errors.ts";
import {
  AI_USAGE_KEY,
  GUEST_JUDGE_DEFAULT_WEIGHT,
  PHASES,
  streams,
  type Actor,
  type AiPolicy,
  type AiUsageCriterion,
  type Criterion,
  type Emitted,
  type ExtendBy,
  type JamEvent,
  type JamScheduledData,
  type Phase,
  type Schedule,
} from "./events.ts";
import { publishResults, type JamWorld } from "./results.ts";
import {
  after,
  before,
  instant,
  isoFull,
  isoSecond,
  isTimeZone,
  notBefore,
  parseInstant,
} from "./time.ts";

export type JamState =
  | (Omit<JamScheduledData, "at" | "jamId"> & {
      id: string;
      phase: Phase;
      extensions: { extendBy: ExtendBy; reason: string; at: string }[];
      createdAt: string;
      lastTransitionAt: string | null;
    })
  | null;

export type Jam = NonNullable<JamState>;

export const initialJam: JamState = null;

export function evolveJam(s: JamState, e: JamEvent): JamState {
  if (e.type === "JamScheduled") {
    const { at, jamId, ...rest } = e.data;
    return {
      ...rest,
      id: jamId,
      phase: "draft",
      extensions: [],
      createdAt: isoSecond(at),
      lastTransitionAt: null,
    };
  }
  if (!s) return s;
  switch (e.type) {
    case "JamPhaseChanged":
      return { ...s, phase: e.data.to, lastTransitionAt: e.data.at };
    case "ThemeRevealed":
      return s;
    case "DeadlineExtended":
      return {
        ...s,
        schedule: e.data.schedule,
        extensions: [
          ...s.extensions,
          { extendBy: e.data.extendBy, reason: e.data.reason, at: isoSecond(e.data.at) },
        ],
      };
  }
}

export const phaseIndex = (p: Phase) => PHASES.indexOf(p);

/** I2: the theme is secret before `running`, except for the owner. */
export const themeVisible = (jam: Jam, viewerId: string | null) =>
  (jam.phase !== "draft" && jam.phase !== "registration") || viewerId === jam.ownerId;

export type CreateJamInput = {
  slug: string;
  title: string;
  theme: string;
  timeZone: string;
  maxTeamSize?: number;
  aiPolicy?: AiPolicy;
  graceMinutes?: number;
  minRatings?: number;
  judgeWeight?: number;
  judgeWeights?: { staff: number; guest: number };
  aiUsageCriterion?: AiUsageCriterion;
  criteria: Criterion[];
  schedule: Schedule;
};

export type CreateJam = {
  jamId: string;
  actor: Actor;
  body: CreateJamInput;
  now: Temporal.Instant;
};

/** `slugTaken` comes from the write-side slug index (cross-stream uniqueness). */
export function createJam(cmd: CreateJam, slugTaken: boolean): Emitted[] {
  const { body } = cmd;
  if (cmd.actor.role !== "organizer") throw forbidden("only organizers create jams");
  if (slugTaken) throw rejected("slug-taken", `slug ${body.slug} is taken`);
  if (!isTimeZone(body.timeZone)) throw invalid("/timeZone", `unknown time zone ${body.timeZone}`);
  const keys = new Set<string>();
  body.criteria.forEach((c, i) => {
    if (keys.has(c.key)) throw invalid(`/criteria/${i}/key`, `duplicate criterion key ${c.key}`);
    if (c.key === AI_USAGE_KEY) {
      throw rejected("reserved-criterion-key", "use aiUsageCriterion to add ai-usage");
    }
    keys.add(c.key);
  });
  const at = (field: keyof Schedule) => {
    const i = parseInstant(body.schedule[field]);
    if (!i) throw invalid(`/schedule/${field}`, "not a representable RFC 3339 instant");
    return i;
  };
  const startsAt = at("startsAt");
  const deadline = at("submissionDeadline");
  const judgingEndsAt = at("judgingEndsAt");
  const grace = body.graceMinutes ?? 30;
  if (notBefore(startsAt, deadline)) {
    throw invalid("/schedule/submissionDeadline", "submissionDeadline must be after startsAt");
  }
  if (notBefore(deadline.add({ minutes: grace }), judgingEndsAt)) {
    throw invalid(
      "/schedule/judgingEndsAt",
      "judgingEndsAt must be after submissionDeadline + graceMinutes",
    );
  }
  const staff = body.judgeWeights?.staff ?? body.judgeWeight ?? 2;
  const ai = body.aiUsageCriterion?.enabled ? body.aiUsageCriterion : null;
  const criteria = body.criteria.map((c) => ({ key: c.key, name: c.name, weight: c.weight }));
  if (ai) criteria.push({ key: AI_USAGE_KEY, name: "AI usage", weight: ai.weight });
  return [
    {
      streamId: streams.jam(cmd.jamId),
      event: {
        type: "JamScheduled",
        data: {
          jamId: cmd.jamId,
          slug: body.slug,
          title: body.title,
          ownerId: cmd.actor.id,
          theme: body.theme,
          timeZone: body.timeZone,
          maxTeamSize: body.maxTeamSize ?? 4,
          aiPolicy: body.aiPolicy ?? "disclosed",
          graceMinutes: grace,
          minRatings: body.minRatings ?? 3,
          judgeWeight: staff,
          judgeWeights: { staff, guest: body.judgeWeights?.guest ?? GUEST_JUDGE_DEFAULT_WEIGHT },
          criteria,
          aiUsageCriterion: body.aiUsageCriterion ?? null,
          schedule: {
            startsAt: isoFull(startsAt),
            submissionDeadline: isoFull(deadline),
            judgingEndsAt: isoFull(judgingEndsAt),
          },
          at: isoFull(cmd.now),
        },
      },
    },
  ];
}

const closesAt = (jam: Jam) =>
  instant(jam.schedule.submissionDeadline).add({ minutes: jam.graceMinutes });

/** The scheduled transition due at `now`, if any (I1). */
function dueTransition(
  jam: Jam,
  now: Temporal.Instant,
): { to: Phase; at: Temporal.Instant } | null {
  if (jam.phase === "registration" && notBefore(now, instant(jam.schedule.startsAt))) {
    return { to: "running", at: instant(jam.schedule.startsAt) };
  }
  if (jam.phase === "running" && after(now, closesAt(jam))) {
    return { to: "submissions_closed", at: closesAt(jam) };
  }
  if (jam.phase === "judging" && notBefore(now, instant(jam.schedule.judgingEndsAt))) {
    return { to: "results", at: instant(jam.schedule.judgingEndsAt) };
  }
  return null;
}

/** Cheap check so handlers load the world only when a scheduled transition is due. */
export const refreshDue = (jam: JamState, now: Temporal.Instant): boolean =>
  jam !== null && dueTransition(jam, now) !== null;

function enter(
  jam: Jam,
  to: Phase,
  trigger: "manual" | "schedule",
  at: Temporal.Instant,
  world: JamWorld,
): Emitted[] {
  const id = streams.jam(jam.id);
  // a scheduled change noticed late is stamped no earlier than the previous change
  const last = jam.lastTransitionAt ? instant(jam.lastTransitionAt) : null;
  const when = last && before(at, last) ? last : at;
  const time = isoFull(when);
  const out: Emitted[] = [
    {
      streamId: id,
      event: {
        type: "JamPhaseChanged",
        data: { jamId: jam.id, slug: jam.slug, from: jam.phase, to, trigger, at: time },
      },
    },
  ];
  if (to === "running") {
    out.push({
      streamId: id,
      event: {
        type: "ThemeRevealed",
        data: { jamId: jam.id, slug: jam.slug, theme: jam.theme, at: time },
      },
    });
  }
  if (jam.phase === "running") {
    for (const s of world.submissions) {
      out.push({
        streamId: streams.submission(s.id),
        event: {
          type: "SubmissionLocked",
          data: { submissionId: s.id, jamSlug: jam.slug, version: s.version, at: time },
        },
      });
    }
  }
  if (to === "results") out.push(publishResults(jam, isoSecond(when), world));
  return out;
}

const fold = (jam: Jam, emitted: Emitted[]): Jam =>
  emitted
    .filter((x) => x.streamId === streams.jam(jam.id))
    .reduce<Jam>((s, x) => evolveJam(s, x.event as JamEvent)!, jam);

/** I1: applies every scheduled transition due at `now`, in order. */
export function refreshJam(jam: Jam, now: Temporal.Instant, world: JamWorld): Emitted[] {
  const out: Emitted[] = [];
  let s = jam;
  for (let due = dueTransition(s, now); due; due = dueTransition(s, now)) {
    const step = enter(s, due.to, "schedule", due.at, world);
    out.push(...step);
    s = fold(s, step);
  }
  return out;
}

export type TransitionJam = { actor: Actor; to: Phase; now: Temporal.Instant };

/** Manual transition by the owner to the next phase only; scheduled ones may follow at once. */
export function transitionJam(cmd: TransitionJam, jam: Jam, world: JamWorld): Emitted[] {
  if (cmd.actor.id !== jam.ownerId) throw forbidden("only the owner changes the jam");
  const next = PHASES[phaseIndex(jam.phase) + 1];
  if (cmd.to !== next) {
    throw rejected(
      "invalid-phase-transition",
      `jam is ${jam.phase}; the next phase is ${next ?? "none"}`,
    );
  }
  const step = enter(jam, cmd.to, "manual", cmd.now, world);
  return [...step, ...refreshJam(fold(jam, step), cmd.now, world)];
}

export type ExtendDeadline = {
  actor: Actor;
  extendBy: ExtendBy;
  reason: string;
  now: Temporal.Instant;
};

/** CS4: days keep the wall-clock time of the jam time zone across DST; hours and minutes are exact. */
export function extendDeadline(cmd: ExtendDeadline, jam: Jam): Emitted[] {
  if (cmd.actor.id !== jam.ownerId) throw forbidden("only the owner changes the jam");
  if (jam.phase !== "draft" && jam.phase !== "registration" && jam.phase !== "running") {
    throw rejected("extension-not-allowed", `jam is ${jam.phase}`);
  }
  const shift = (s: string) =>
    isoFull(
      instant(s)
        .toZonedDateTimeISO(jam.timeZone)
        .add({ days: cmd.extendBy.days ?? 0 })
        .add({ hours: cmd.extendBy.hours ?? 0, minutes: cmd.extendBy.minutes ?? 0 })
        .toInstant(),
    );
  const schedule = {
    startsAt: jam.schedule.startsAt,
    submissionDeadline: shift(jam.schedule.submissionDeadline),
    judgingEndsAt: shift(jam.schedule.judgingEndsAt),
  };
  return [
    {
      streamId: streams.jam(jam.id),
      event: {
        type: "DeadlineExtended",
        data: {
          jamId: jam.id,
          slug: jam.slug,
          extendBy: cmd.extendBy,
          reason: cmd.reason,
          schedule,
          at: isoFull(cmd.now),
        },
      },
    },
  ];
}

export type RegisterWebhook = {
  actor: Actor;
  webhookId: string;
  url: string;
  eventTypes: string[];
  /** Given by the client or generated by the crypto adapter. */
  secret: string;
  now: Temporal.Instant;
};

/** CS3: only the owner subscribes webhooks for a jam. */
export function registerWebhook(cmd: RegisterWebhook, jam: Jam): Emitted[] {
  if (cmd.actor.id !== jam.ownerId) throw forbidden("only the owner manages webhooks");
  return [
    {
      streamId: streams.webhook(cmd.webhookId),
      event: {
        type: "WebhookRegistered",
        data: {
          webhookId: cmd.webhookId,
          jamId: jam.id,
          jamSlug: jam.slug,
          url: cmd.url,
          eventTypes: cmd.eventTypes,
          secret: cmd.secret,
          at: isoFull(cmd.now),
        },
      },
    },
  ];
}
