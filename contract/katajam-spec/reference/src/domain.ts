// Reference oracle domain: every rule of docs/spec/domain.md (I1-I10) plus CS1-CS5, in memory.
// Deliberately one plain module: the oracle is a test fixture for the contract, not a kata.
import { createHash } from "node:crypto";
import { Clock, iso, isTimeZone, parseInstant } from "./clock.ts";
import { coverSvg } from "./cover.ts";
import { EventLog, generateSecret, type Webhook } from "./events.ts";
import { forbidden, invalid, notFound, Problem } from "./problems.ts";
import { computeResults, type FinalEntry } from "./scoring.ts";

export const PHASES = [
  "draft",
  "registration",
  "running",
  "submissions_closed",
  "judging",
  "results",
  "archived",
] as const;
export type Phase = (typeof PHASES)[number];
export type Role = "organizer" | "participant" | "judge";
export type JudgeType = "staff" | "guest";

export const AI_USAGE_KEY = "ai-usage";
export const GUEST_JUDGE_DEFAULT_WEIGHT = 3;

export interface User {
  id: string;
  handle: string;
  role: Role;
  judgeType: JudgeType | null;
  deleted: boolean;
}

interface Criterion {
  key: string;
  name: string;
  weight: number;
}

interface ExtendBy {
  days?: number;
  hours?: number;
  minutes?: number;
}

interface Jam {
  id: string;
  seq: number;
  slug: string;
  title: string;
  ownerId: string;
  phase: Phase;
  theme: string;
  timeZone: string;
  maxTeamSize: number;
  aiPolicy: "allowed" | "disclosed" | "forbidden";
  graceMinutes: number;
  minRatings: number;
  judgeWeight: number;
  judgeWeights: { staff: number; guest: number };
  criteria: Criterion[];
  aiUsageCriterion: { enabled: boolean; weight: number } | null;
  startsAt: Temporal.Instant;
  submissionDeadline: Temporal.Instant;
  judgingEndsAt: Temporal.Instant;
  extensions: { extendBy: ExtendBy; reason: string; at: string }[];
  createdAt: string;
  results: { publishedAt: string; entries: FinalEntry[] } | null;
  lastTransitionAt: Temporal.Instant | null;
}

interface Member {
  participantId: string;
  joinedAt: string;
}

interface Team {
  id: string;
  jamId: string;
  name: string;
  captainId: string | null;
  members: Member[];
  /** Everyone who was ever a member (I6: former members may not rate the submission either). */
  everMembers: Set<string>;
  createdAt: string;
}

interface AiDeclaration {
  used: boolean;
  tools: string[];
  notes?: string;
}

interface Submission {
  id: string;
  seq: number;
  jamId: string;
  teamId: string;
  title: string;
  description: string;
  buildUrl: string;
  sourceUrl: string;
  aiDeclaration: AiDeclaration;
  version: number;
  late: boolean;
  createdAt: Temporal.Instant;
  updatedAt: string;
}

interface Rating {
  submissionId: string;
  raterId: string;
  raterRole: "participant" | "judge";
  weight: number;
  scores: Record<string, number>;
  createdAt: string;
  updatedAt: string;
}

interface Conflict {
  id: string;
  submissionId: string;
  raterId: string;
  reason?: string;
  createdAt: string;
}

/** Request bodies, already validated against schemas/ by the HTTP adapter. */
export interface CreateJamBody {
  slug: string;
  title: string;
  theme: string;
  timeZone: string;
  maxTeamSize?: number;
  aiPolicy?: Jam["aiPolicy"];
  graceMinutes?: number;
  minRatings?: number;
  judgeWeight?: number;
  judgeWeights?: { staff: number; guest: number };
  aiUsageCriterion?: { enabled: boolean; weight: number };
  criteria: Criterion[];
  schedule: { startsAt: string; submissionDeadline: string; judgingEndsAt: string };
}

export interface PutSubmissionBody {
  title: string;
  description?: string;
  buildUrl: string;
  sourceUrl: string;
  aiDeclaration?: AiDeclaration;
}

export interface Page<T> {
  data: T[];
  nextCursor: string | null;
}

export interface Ctx {
  traceparent?: string;
}

export class KataJam {
  readonly events = new EventLog();
  private counters: Record<string, number> = {};
  private users = new Map<string, User>();
  private handles = new Map<string, string>();
  private jams = new Map<string, Jam>(); // by slug
  private teams = new Map<string, Team>();
  private membership = new Map<string, string>(); // `${jamId}|${participantId}` -> teamId
  private submissions = new Map<string, Submission>();
  private submissionByTeam = new Map<string, string>();
  private ratings = new Map<string, Rating>(); // `${submissionId}|${raterId}`
  private conflicts = new Map<string, Conflict>(); // `${submissionId}|${raterId}`
  private jamSeq = 0;
  private subSeq = 0;

  readonly clock: Clock;

  /** Seeded faults (test mode only) used to prove the acceptance suite catches them. */
  readonly faults: ReadonlySet<string>;

  constructor(clock: Clock, faults: ReadonlySet<string> = new Set()) {
    this.clock = clock;
    this.faults = faults;
  }

  private nextId(prefix: string): string {
    const n = (this.counters[prefix] = (this.counters[prefix] ?? 0) + 1);
    return `${prefix}_${n.toString(36).padStart(6, "0")}`;
  }

  private now(): string {
    return iso(this.clock.now());
  }

  // ---------------------------------------------------------------- users and tokens

  demoUser(role: Role, handle: string, judgeType?: JudgeType): User {
    if (handle.startsWith("deleted-")) {
      throw invalid("/handle", "handles starting with deleted- are reserved for pseudonyms");
    }
    if (judgeType && role !== "judge")
      throw invalid("/judgeType", "judgeType applies only to judges");
    const existing = this.handles.get(handle);
    if (existing) {
      const u = this.users.get(existing)!;
      if (u.role !== role)
        throw new Problem(409, "handle-taken", `handle ${handle} is used by a ${u.role}`);
      if (judgeType && u.judgeType !== judgeType) u.judgeType = judgeType;
      return u;
    }
    const u: User = {
      id: this.nextId("usr"),
      handle,
      role,
      judgeType: role === "judge" ? (judgeType ?? "staff") : null,
      deleted: false,
    };
    this.users.set(u.id, u);
    this.handles.set(handle, u.id);
    return u;
  }

  activeUser(id: string): User | null {
    const u = this.users.get(id);
    return u && !u.deleted ? u : null;
  }

  getParticipant(id: string) {
    const u = this.users.get(id);
    if (!u) throw notFound("participant");
    return this.userView(u);
  }

  private userView(u: User) {
    return { id: u.id, handle: u.handle, role: u.role, judgeType: u.judgeType, deleted: u.deleted };
  }

  userResponse(u: User) {
    return this.userView(u);
  }

  /** CS5, I9: pseudonymize the profile, keep ratings anonymously, never touch published results. */
  deleteParticipant(actor: User, id: string, ctx: Ctx): void {
    const target = this.users.get(id);
    if (!target || target.deleted) throw notFound("participant");
    if (actor.id !== id) throw forbidden("a profile can only be deleted by its owner");
    if (actor.role === "organizer")
      throw forbidden("organizer profiles own jams and cannot be deleted");
    for (const jam of this.jams.values()) {
      this.refresh(jam, ctx);
      const teamId = this.membership.get(`${jam.id}|${id}`);
      if (!teamId) continue;
      if (jam.phase === "registration" || jam.phase === "running") {
        this.leave(jam, this.teams.get(teamId)!, id, ctx);
      }
    }
    const pseudonym = "deleted-" + createHash("sha256").update(id).digest("hex").slice(0, 8);
    this.handles.delete(target.handle);
    if (!this.faults.has("pseudonym-leak")) target.handle = pseudonym;
    target.deleted = true;
    this.events.emit(
      "teams",
      "ParticipantDeleted",
      id,
      { participantId: id, pseudonym },
      this.now(),
      ctx.traceparent,
    );
  }

  // ---------------------------------------------------------------- jams

  createJam(actor: User, body: CreateJamBody, ctx: Ctx) {
    if (actor.role !== "organizer") throw forbidden("only organizers create jams");
    if (this.jams.has(body.slug))
      throw new Problem(409, "slug-taken", `slug ${body.slug} is taken`);
    if (!isTimeZone(body.timeZone))
      throw invalid("/timeZone", `unknown time zone ${body.timeZone}`);
    const keys = new Set<string>();
    (body.criteria as Criterion[]).forEach((c, i) => {
      if (keys.has(c.key)) throw invalid(`/criteria/${i}/key`, `duplicate criterion key ${c.key}`);
      if (c.key === AI_USAGE_KEY) {
        throw new Problem(422, "reserved-criterion-key", "use aiUsageCriterion to add ai-usage");
      }
      keys.add(c.key);
    });
    const instant = (field: keyof CreateJamBody["schedule"]) => {
      const i = parseInstant(body.schedule[field]);
      if (!i) throw invalid(`/schedule/${field}`, "not a representable RFC 3339 instant");
      return i;
    };
    const startsAt = instant("startsAt");
    const deadline = instant("submissionDeadline");
    const judgingEndsAt = instant("judgingEndsAt");
    const grace = body.graceMinutes ?? 30;
    if (Temporal.Instant.compare(startsAt, deadline) >= 0) {
      throw invalid("/schedule/submissionDeadline", "submissionDeadline must be after startsAt");
    }
    if (Temporal.Instant.compare(deadline.add({ minutes: grace }), judgingEndsAt) >= 0) {
      throw invalid(
        "/schedule/judgingEndsAt",
        "judgingEndsAt must be after submissionDeadline + graceMinutes",
      );
    }
    const staff = body.judgeWeights?.staff ?? body.judgeWeight ?? 2;
    const ai = body.aiUsageCriterion?.enabled ? body.aiUsageCriterion : null;
    const criteria: Criterion[] = body.criteria.map((c: Criterion) => ({ ...c }));
    if (ai) criteria.push({ key: AI_USAGE_KEY, name: "AI usage", weight: ai.weight });
    const jam: Jam = {
      id: this.nextId("jam"),
      seq: ++this.jamSeq,
      slug: body.slug,
      title: body.title,
      ownerId: actor.id,
      phase: "draft",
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
      startsAt,
      submissionDeadline: deadline,
      judgingEndsAt,
      extensions: [],
      createdAt: this.now(),
      results: null,
      lastTransitionAt: null,
    };
    this.jams.set(jam.slug, jam);
    this.events.emit(
      "jams",
      "JamScheduled",
      jam.id,
      {
        jamId: jam.id,
        slug: jam.slug,
        title: jam.title,
        timeZone: jam.timeZone,
        schedule: this.schedule(jam),
      },
      this.now(),
      ctx.traceparent,
    );
    return this.jamView(jam, actor);
  }

  private schedule(jam: Jam) {
    return {
      startsAt: iso(jam.startsAt),
      submissionDeadline: iso(jam.submissionDeadline),
      judgingEndsAt: iso(jam.judgingEndsAt),
    };
  }

  private jamView(jam: Jam, viewer: User | null) {
    const hidden =
      !this.faults.has("theme-leak") &&
      (jam.phase === "draft" || jam.phase === "registration") &&
      viewer?.id !== jam.ownerId;
    return {
      id: jam.id,
      slug: jam.slug,
      title: jam.title,
      ownerId: jam.ownerId,
      phase: jam.phase,
      theme: hidden ? null : jam.theme,
      timeZone: jam.timeZone,
      maxTeamSize: jam.maxTeamSize,
      aiPolicy: jam.aiPolicy,
      graceMinutes: jam.graceMinutes,
      minRatings: jam.minRatings,
      judgeWeight: jam.judgeWeight,
      judgeWeights: jam.judgeWeights,
      criteria: jam.criteria,
      ...(jam.aiUsageCriterion ? { aiUsageCriterion: jam.aiUsageCriterion } : {}),
      schedule: this.schedule(jam),
      extensions: jam.extensions,
      createdAt: jam.createdAt,
    };
  }

  private jam(slug: string, ctx: Ctx): Jam {
    const jam = this.jams.get(slug);
    if (!jam) throw notFound("jam");
    this.refresh(jam, ctx);
    return jam;
  }

  getJam(slug: string, viewer: User | null, ctx: Ctx) {
    return this.jamView(this.jam(slug, ctx), viewer);
  }

  listJams(
    viewer: User | null,
    limit: number,
    after: number | null,
    ctx: Ctx,
  ): Page<ReturnType<KataJam["jamView"]>> & { lastKey: number | null } {
    const all = [...this.jams.values()].sort((a, b) => b.seq - a.seq);
    const start = after === null ? 0 : all.findIndex((j) => j.seq < after);
    const slice = start < 0 ? [] : all.slice(start, start + limit);
    for (const j of slice) this.refresh(j, ctx);
    const more = start >= 0 && start + limit < all.length;
    return {
      data: slice.map((j) => this.jamView(j, viewer)),
      nextCursor: null,
      lastKey: more ? slice[slice.length - 1]!.seq : null,
    };
  }

  /** I1: scheduled transitions, evaluated lazily against the domain clock. */
  private refresh(jam: Jam, ctx: Ctx): void {
    const now = this.clock.now();
    for (;;) {
      if (jam.phase === "registration" && Temporal.Instant.compare(now, jam.startsAt) >= 0) {
        this.enter(jam, "running", "schedule", jam.startsAt, ctx);
      } else if (
        jam.phase === "running" &&
        Temporal.Instant.compare(now, jam.submissionDeadline.add({ minutes: jam.graceMinutes })) > 0
      ) {
        this.enter(
          jam,
          "submissions_closed",
          "schedule",
          jam.submissionDeadline.add({ minutes: jam.graceMinutes }),
          ctx,
        );
      } else if (jam.phase === "judging" && Temporal.Instant.compare(now, jam.judgingEndsAt) >= 0) {
        this.enter(jam, "results", "schedule", jam.judgingEndsAt, ctx);
      } else {
        return;
      }
    }
  }

  private enter(
    jam: Jam,
    to: Phase,
    trigger: "manual" | "schedule",
    at: Temporal.Instant,
    ctx: Ctx,
  ): void {
    const from = jam.phase;
    jam.phase = to;
    // a scheduled change that is noticed late is stamped no earlier than the previous change
    const when =
      jam.lastTransitionAt && Temporal.Instant.compare(at, jam.lastTransitionAt) < 0
        ? jam.lastTransitionAt
        : at;
    jam.lastTransitionAt = when;
    const time = iso(when);
    const tp = ctx.traceparent;
    this.events.emit(
      "jams",
      "JamPhaseChanged",
      jam.id,
      { jamId: jam.id, slug: jam.slug, from, to, trigger },
      time,
      tp,
    );
    if (to === "running") {
      this.events.emit(
        "jams",
        "ThemeRevealed",
        jam.id,
        { jamId: jam.id, slug: jam.slug, theme: jam.theme },
        time,
        tp,
      );
    }
    if (from === "running") {
      for (const s of this.jamSubmissions(jam)) {
        this.events.emit(
          "submissions",
          "SubmissionLocked",
          s.id,
          { submissionId: s.id, jamSlug: jam.slug, version: s.version },
          time,
          tp,
        );
      }
    }
    if (to === "results") this.publish(jam, time, ctx);
  }

  transition(actor: User, slug: string, to: Phase, ctx: Ctx) {
    const jam = this.jam(slug, ctx);
    if (actor.id !== jam.ownerId) throw forbidden("only the owner changes the jam");
    const next = PHASES[PHASES.indexOf(jam.phase) + 1];
    const skipAllowed =
      this.faults.has("phase-skip") && PHASES.indexOf(to) > PHASES.indexOf(jam.phase);
    if (to !== next && !skipAllowed) {
      throw new Problem(
        409,
        "invalid-phase-transition",
        `jam is ${jam.phase}; the next phase is ${next ?? "none"}`,
      );
    }
    this.enter(jam, to, "manual", this.clock.now(), ctx);
    this.refresh(jam, ctx);
    return this.jamView(jam, actor);
  }

  /** CS4: extend the deadline; days keep the wall clock of the jam time zone across DST. */
  extendDeadline(actor: User, slug: string, extendBy: ExtendBy, reason: string, ctx: Ctx) {
    const jam = this.jam(slug, ctx);
    if (actor.id !== jam.ownerId) throw forbidden("only the owner changes the jam");
    if (jam.phase !== "registration" && jam.phase !== "running" && jam.phase !== "draft") {
      throw new Problem(409, "extension-not-allowed", `jam is ${jam.phase}`);
    }
    const shift = (i: Temporal.Instant) =>
      i
        .toZonedDateTimeISO(jam.timeZone)
        .add({ days: extendBy.days ?? 0 })
        .add({ hours: extendBy.hours ?? 0, minutes: extendBy.minutes ?? 0 })
        .toInstant();
    jam.submissionDeadline = shift(jam.submissionDeadline);
    jam.judgingEndsAt = shift(jam.judgingEndsAt);
    jam.extensions.push({ extendBy, reason, at: this.now() });
    this.events.emit(
      "jams",
      "DeadlineExtended",
      jam.id,
      { jamId: jam.id, slug: jam.slug, extendBy, reason, schedule: this.schedule(jam) },
      this.now(),
      ctx.traceparent,
    );
    return this.jamView(jam, actor);
  }

  /** CS3 */
  createWebhook(
    actor: User,
    slug: string,
    body: { url: string; eventTypes: string[]; secret?: string },
    ctx: Ctx,
  ) {
    const jam = this.jam(slug, ctx);
    if (actor.id !== jam.ownerId) throw forbidden("only the owner manages webhooks");
    const w: Webhook = {
      id: this.nextId("whk"),
      jamSlug: jam.slug,
      url: body.url,
      eventTypes: body.eventTypes,
      secret: body.secret ?? generateSecret(),
      createdAt: this.now(),
    };
    this.events.webhooks.push(w);
    return w;
  }

  // ---------------------------------------------------------------- teams (I3)

  private teamView(t: Team) {
    const jam = [...this.jams.values()].find((j) => j.id === t.jamId)!;
    return {
      id: t.id,
      jamSlug: jam.slug,
      name: t.name,
      captainId: t.captainId,
      members: t.members.map((m) => ({
        participantId: m.participantId,
        handle: this.users.get(m.participantId)!.handle,
        joinedAt: m.joinedAt,
      })),
      createdAt: t.createdAt,
    };
  }

  private team(id: string): Team {
    const t = this.teams.get(id);
    if (!t) throw notFound("team");
    return t;
  }

  private jamById(id: string, ctx: Ctx): Jam {
    const jam = [...this.jams.values()].find((j) => j.id === id)!;
    this.refresh(jam, ctx);
    return jam;
  }

  private assertTeamsOpen(jam: Jam): void {
    if (jam.phase !== "registration" && jam.phase !== "running") {
      throw new Problem(409, "team-registration-closed", `jam is ${jam.phase}`);
    }
  }

  getTeam(id: string) {
    return this.teamView(this.team(id));
  }

  createTeam(actor: User, slug: string, name: string, ctx: Ctx) {
    const jam = this.jam(slug, ctx);
    if (actor.role !== "participant") throw forbidden("only participants form teams");
    this.assertTeamsOpen(jam);
    if (this.membership.has(`${jam.id}|${actor.id}`)) {
      throw new Problem(
        409,
        "already-in-team",
        "the participant already belongs to a team in this jam",
      );
    }
    if (
      [...this.teams.values()].some(
        (t) => t.jamId === jam.id && t.name.toLowerCase() === name.toLowerCase(),
      )
    ) {
      throw new Problem(409, "team-name-taken", `team name ${name} is taken`);
    }
    const now = this.now();
    const t: Team = {
      id: this.nextId("team"),
      jamId: jam.id,
      name,
      captainId: actor.id,
      members: [],
      everMembers: new Set(),
      createdAt: now,
    };
    this.teams.set(t.id, t);
    this.events.emit(
      "teams",
      "TeamFormed",
      t.id,
      { teamId: t.id, jamSlug: jam.slug, name, captainId: actor.id },
      now,
      ctx.traceparent,
    );
    this.join(jam, t, actor.id, ctx);
    return this.teamView(t);
  }

  private join(jam: Jam, t: Team, participantId: string, ctx: Ctx): void {
    t.members.push({ participantId, joinedAt: this.now() });
    t.everMembers.add(participantId);
    this.membership.set(`${jam.id}|${participantId}`, t.id);
    if (!t.captainId) t.captainId = participantId;
    this.events.emit(
      "teams",
      "MemberJoined",
      t.id,
      { teamId: t.id, jamSlug: jam.slug, participantId },
      this.now(),
      ctx.traceparent,
    );
  }

  private leave(jam: Jam, t: Team, participantId: string, ctx: Ctx): void {
    t.members = t.members.filter((m) => m.participantId !== participantId);
    this.membership.delete(`${jam.id}|${participantId}`);
    if (t.captainId === participantId) t.captainId = t.members[0]?.participantId ?? null;
    this.events.emit(
      "teams",
      "MemberLeft",
      t.id,
      { teamId: t.id, jamSlug: jam.slug, participantId },
      this.now(),
      ctx.traceparent,
    );
  }

  addMember(actor: User, teamId: string, participantId: string, ctx: Ctx) {
    const t = this.team(teamId);
    const jam = this.jamById(t.jamId, ctx);
    if (actor.id !== participantId && actor.id !== t.captainId) {
      throw forbidden("only the participant or the captain may add a member");
    }
    const target = this.activeUser(participantId);
    if (!target) throw notFound("participant");
    if (target.role !== "participant") throw forbidden("only participants can be team members");
    this.assertTeamsOpen(jam);
    if (this.membership.has(`${jam.id}|${participantId}`)) {
      throw new Problem(
        409,
        "already-in-team",
        "the participant already belongs to a team in this jam",
      );
    }
    if (!this.faults.has("no-team-limit") && t.members.length >= jam.maxTeamSize) {
      throw new Problem(409, "team-full", `the team has ${jam.maxTeamSize} members`);
    }
    this.join(jam, t, participantId, ctx);
    return this.teamView(t);
  }

  removeMember(actor: User, teamId: string, participantId: string, ctx: Ctx): void {
    const t = this.team(teamId);
    const jam = this.jamById(t.jamId, ctx);
    if (actor.id !== participantId && actor.id !== t.captainId) {
      throw forbidden("only the member or the captain may remove a member");
    }
    if (!t.members.some((m) => m.participantId === participantId)) throw notFound("member");
    this.assertTeamsOpen(jam);
    this.leave(jam, t, participantId, ctx);
  }

  // ---------------------------------------------------------------- submissions (I4, I5)

  private jamSubmissions(jam: Jam): Submission[] {
    return [...this.submissions.values()]
      .filter((s) => s.jamId === jam.id)
      .sort((a, b) => a.seq - b.seq);
  }

  private submissionView(s: Submission) {
    const jam = [...this.jams.values()].find((j) => j.id === s.jamId)!;
    return {
      id: s.id,
      jamSlug: jam.slug,
      teamId: s.teamId,
      teamName: this.teams.get(s.teamId)!.name,
      title: s.title,
      description: s.description,
      buildUrl: s.buildUrl,
      sourceUrl: s.sourceUrl,
      aiDeclaration: s.aiDeclaration,
      version: s.version,
      late: s.late,
      status: jam.phase === "running" ? "open" : "locked",
      coverSvg: coverSvg(s.title),
      createdAt: iso(s.createdAt),
      updatedAt: s.updatedAt,
    };
  }

  putSubmission(actor: User, slug: string, teamId: string, body: PutSubmissionBody, ctx: Ctx) {
    const jam = this.jam(slug, ctx);
    const t = this.team(teamId);
    if (t.jamId !== jam.id) throw notFound("team");
    if (!t.members.some((m) => m.participantId === actor.id)) {
      throw new Problem(403, "not-team-member", "only team members may change the submission");
    }
    const idx = PHASES.indexOf(jam.phase);
    if (idx < PHASES.indexOf("running"))
      throw new Problem(409, "submissions-not-open", `jam is ${jam.phase}`);
    if (idx > PHASES.indexOf("running")) {
      throw new Problem(409, "submission-locked", "the deadline and the grace period are over");
    }
    const decl = body.aiDeclaration as AiDeclaration | undefined;
    const aiRules = !this.faults.has("ai-policy-ignored");
    if (aiRules && jam.aiPolicy === "disclosed" && !decl) {
      throw new Problem(
        422,
        "ai-declaration-required",
        "this jam requires an AI usage declaration",
      );
    }
    if (aiRules && jam.aiPolicy === "forbidden" && decl && (decl.used || decl.tools.length > 0)) {
      throw new Problem(422, "ai-policy-violation", "this jam forbids the use of AI tools");
    }
    const now = this.clock.now();
    const late = Temporal.Instant.compare(now, jam.submissionDeadline) > 0;
    if (late && this.faults.has("no-grace")) {
      throw new Problem(409, "submission-locked", "the deadline is over");
    }
    const existingId = this.submissionByTeam.get(t.id);
    const fields = {
      title: body.title as string,
      description: (body.description as string | undefined) ?? "",
      buildUrl: body.buildUrl as string,
      sourceUrl: body.sourceUrl as string,
      aiDeclaration: decl ?? { used: false, tools: [] },
      late,
      updatedAt: iso(now),
    };
    let s: Submission;
    let created = false;
    if (existingId) {
      s = this.submissions.get(existingId)!;
      Object.assign(s, fields, { version: s.version + 1 });
    } else {
      s = {
        id: this.nextId("sub"),
        seq: ++this.subSeq,
        jamId: jam.id,
        teamId: t.id,
        version: 1,
        createdAt: now,
        ...fields,
      };
      this.submissions.set(s.id, s);
      this.submissionByTeam.set(t.id, s.id);
      created = true;
    }
    this.events.emit(
      "submissions",
      created ? "SubmissionCreated" : "SubmissionRevised",
      s.id,
      { submissionId: s.id, teamId: t.id, jamSlug: jam.slug, version: s.version, late },
      iso(now),
      ctx.traceparent,
    );
    return { created, submission: this.submissionView(s) };
  }

  private submission(id: string): Submission {
    const s = this.submissions.get(id);
    if (!s) throw notFound("submission");
    return s;
  }

  getSubmission(id: string, ctx: Ctx) {
    const s = this.submission(id);
    this.jamById(s.jamId, ctx);
    return this.submissionView(s);
  }

  listSubmissions(slug: string, limit: number, after: number | null, ctx: Ctx) {
    const jam = this.jam(slug, ctx);
    const all = this.jamSubmissions(jam);
    const start = after === null ? 0 : all.findIndex((s) => s.seq > after);
    const slice = start < 0 ? [] : all.slice(start, start + limit);
    const more = start >= 0 && start + limit < all.length;
    return {
      data: slice.map((s) => this.submissionView(s)),
      lastKey: more ? slice[slice.length - 1]!.seq : null,
    };
  }

  // ---------------------------------------------------------------- evaluation (I6)

  private raterWeight(jam: Jam, u: User): number {
    if (u.role === "participant") return 1;
    if (this.faults.has("judge-weight-flat")) return 1;
    return u.judgeType === "guest" ? jam.judgeWeights.guest : jam.judgeWeights.staff;
  }

  private ratingView(r: Rating) {
    const rater = this.users.get(r.raterId);
    return {
      submissionId: r.submissionId,
      raterId: rater && !rater.deleted ? r.raterId : null,
      raterRole: r.raterRole,
      weight: r.weight,
      scores: r.scores,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    };
  }

  private assertCanRate(actor: User, s: Submission, jam: Jam): void {
    if (actor.role === "organizer") throw forbidden("organizers do not rate");
    if (jam.phase !== "judging") throw new Problem(409, "rating-closed", `jam is ${jam.phase}`);
  }

  putRating(actor: User, submissionId: string, scores: Record<string, number>, ctx: Ctx) {
    const s = this.submission(submissionId);
    const jam = this.jamById(s.jamId, ctx);
    this.assertCanRate(actor, s, jam);
    if (!this.faults.has("self-rating") && this.teams.get(s.teamId)!.everMembers.has(actor.id)) {
      throw new Problem(403, "self-rating-forbidden", "members may not rate their own submission");
    }
    if (!this.faults.has("no-conflict-check") && this.conflicts.has(`${s.id}|${actor.id}`)) {
      throw new Problem(
        403,
        "conflict-of-interest",
        "the rater declared a conflict with this submission",
      );
    }
    const expected = jam.criteria
      .map((c) => c.key)
      .filter((k) => k !== AI_USAGE_KEY || s.aiDeclaration.used)
      .sort();
    const got = Object.keys(scores).sort();
    if (expected.join(",") !== got.join(",")) {
      throw new Problem(422, "criteria-mismatch", `expected scores for: ${expected.join(", ")}`);
    }
    const key = `${s.id}|${actor.id}`;
    const prev = this.ratings.get(key);
    const now = this.now();
    const r: Rating = {
      submissionId: s.id,
      raterId: actor.id,
      raterRole: actor.role as "participant" | "judge",
      weight: this.raterWeight(jam, actor),
      scores,
      createdAt: prev?.createdAt ?? now,
      updatedAt: now,
    };
    this.ratings.set(key, r);
    this.events.emit(
      "evaluation",
      "RatingCast",
      s.id,
      {
        submissionId: s.id,
        jamSlug: jam.slug,
        raterId: actor.id,
        raterRole: r.raterRole,
        weight: r.weight,
        scores,
        replaced: Boolean(prev),
      },
      now,
      ctx.traceparent,
    );
    return { created: !prev, rating: this.ratingView(r) };
  }

  getRating(actor: User, submissionId: string) {
    this.submission(submissionId);
    const r = this.ratings.get(`${submissionId}|${actor.id}`);
    if (!r) throw notFound("rating");
    return this.ratingView(r);
  }

  withdrawRating(actor: User, submissionId: string, ctx: Ctx): void {
    const s = this.submission(submissionId);
    const jam = this.jamById(s.jamId, ctx);
    const key = `${s.id}|${actor.id}`;
    this.assertCanRate(actor, s, jam);
    if (!this.ratings.has(key)) throw notFound("rating");
    this.ratings.delete(key);
    this.events.emit(
      "evaluation",
      "RatingWithdrawn",
      s.id,
      { submissionId: s.id, jamSlug: jam.slug, raterId: actor.id, reason: "withdrawn" },
      this.now(),
      ctx.traceparent,
    );
  }

  declareConflict(actor: User, submissionId: string, reason: string | undefined, ctx: Ctx) {
    if (actor.role === "organizer") throw forbidden("organizers do not rate");
    const s = this.submission(submissionId);
    const jam = this.jamById(s.jamId, ctx);
    if (PHASES.indexOf(jam.phase) >= PHASES.indexOf("results")) {
      throw new Problem(409, "rating-closed", `jam is ${jam.phase}`);
    }
    const key = `${s.id}|${actor.id}`;
    if (this.conflicts.has(key))
      throw new Problem(409, "conflict-already-declared", "already declared");
    const c: Conflict = {
      id: this.nextId("coi"),
      submissionId: s.id,
      raterId: actor.id,
      ...(reason ? { reason } : {}),
      createdAt: this.now(),
    };
    this.conflicts.set(key, c);
    if (this.ratings.delete(key)) {
      this.events.emit(
        "evaluation",
        "RatingWithdrawn",
        s.id,
        { submissionId: s.id, jamSlug: jam.slug, raterId: actor.id, reason: "conflict-declared" },
        this.now(),
        ctx.traceparent,
      );
    }
    return c;
  }

  // ---------------------------------------------------------------- results (I7, I8)

  private publish(jam: Jam, publishedAt: string, ctx: Ctx): void {
    const subs = this.jamSubmissions(jam).map((s) => ({
      id: s.id,
      teamId: s.teamId,
      teamName: this.teams.get(s.teamId)!.name,
      createdAt: s.createdAt.epochMilliseconds,
      ratings: [...this.ratings.values()]
        .filter((r) => r.submissionId === s.id)
        .map((r) => ({ weight: r.weight, scores: r.scores })),
    }));
    const entries = computeResults(
      jam.criteria,
      jam.minRatings,
      subs,
      this.faults.has("no-bayes") ? 0 : undefined,
    );
    jam.results = { publishedAt, entries };
    const ranked = entries.filter((e) => e.ranked);
    this.events.emit(
      "results",
      "ResultsPublished",
      jam.id,
      {
        jamId: jam.id,
        slug: jam.slug,
        publishedAt,
        rankedCount: ranked.length,
        unrankedCount: entries.length - ranked.length,
        winnerSubmissionId: ranked[0]?.submissionId ?? null,
      },
      publishedAt,
      ctx.traceparent,
    );
  }

  leaderboard(slug: string, ctx: Ctx) {
    const jam = this.jam(slug, ctx);
    if (jam.results) {
      return {
        jamSlug: jam.slug,
        status: "final",
        // seeded fault results-on-read: a recompute-on-read implementation stamping the read time
        publishedAt: this.faults.has("results-on-read") ? this.now() : jam.results.publishedAt,
        entries: jam.results.entries,
      };
    }
    const counts = this.jamSubmissions(jam).map((s) => ({
      s,
      n: [...this.ratings.values()].filter((r) => r.submissionId === s.id).length,
    }));
    counts.sort((a, b) => b.n - a.n || a.s.seq - b.s.seq);
    return {
      jamSlug: jam.slug,
      status: "provisional",
      entries: counts.map(({ s, n }) => ({
        submissionId: s.id,
        teamId: s.teamId,
        teamName: this.teams.get(s.teamId)!.name,
        ratingsCount: n,
      })),
    };
  }

  // ---------------------------------------------------------------- test mode

  fingerprint() {
    const subs = [...this.submissions.values()];
    const ratings = [...this.ratings.values()];
    const phases = [...this.jams.values()]
      .map((j) => `${j.slug}:${j.phase}`)
      .sort()
      .join(",");
    return {
      counts: {
        users: [...this.users.values()].filter((u) => !u.deleted).length,
        jams: this.jams.size,
        teams: this.teams.size,
        members: this.membership.size,
        submissions: subs.length,
        lateSubmissions: subs.filter((s) => s.late).length,
        aiDeclaredSubmissions: subs.filter((s) => s.aiDeclaration.used).length,
        ratings: ratings.length,
        conflicts: this.conflicts.size,
      },
      checksums: {
        phases,
        ratingScoreSum: String(
          ratings.reduce((n, r) => n + Object.values(r.scores).reduce((a, b) => a + b, 0), 0),
        ),
      },
    };
  }
}
