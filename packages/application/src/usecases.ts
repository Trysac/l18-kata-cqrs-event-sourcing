// Use cases (ADR-0009, ADR-0012, ADR-0023). Commands: authorize, read the write-side index, ask the
// pure decider, append its events as one atomic batch with command metadata. Commands that create
// or change cross-stream facts run one at a time; ballot commands run together and their appends
// are group-committed (ADR-0023). Queries: wait for the projector to reach the head of the log and
// read the read model (eventual consistency, bounded by the wait). Scheduled transitions are
// decided lazily before every command and query, as in L13.
import { castRating, declareConflict, withdrawRating } from "#domain/ballot.ts";
import { invalid, notFound } from "#domain/errors.ts";
import type { Emitted, ExtendBy, JudgeType, Phase, Role } from "#domain/events.ts";
import {
  createJam,
  extendDeadline,
  refreshDue,
  refreshJam,
  registerWebhook,
  transitionJam,
  type CreateJamInput,
  type Jam,
} from "#domain/jam.ts";
import { deleteParticipant, eraseParticipantData, issueDemoIdentity } from "#domain/participant.ts";
import { putSubmission, type PutSubmissionInput } from "#domain/submission.ts";
import {
  addMember,
  createTeam,
  isMember,
  leaveTeam,
  removeMember,
  type Team,
} from "#domain/team.ts";
import { instant, isoFull, isoSecond } from "#domain/time.ts";
import { encode, upcast } from "#domain/upcasting.ts";
import {
  ConcurrencyError,
  type EventStore,
  type IndependentAppend,
  type NewEvent,
  type StoredEvent,
} from "#eventstore/event-store.ts";
import { upcastingStore } from "#eventstore/upcasting-store.ts";
import { Projector } from "#projections/projector.ts";
import { createReadModel, PROJECTIONS, type ReadModel } from "#projections/read-model.ts";
import { authorize } from "./authorization.ts";
import { Lane } from "./lane.ts";
import { toIntegration } from "./integration.ts";
import { personalDataStore, redactPersonal } from "./personal-data.ts";
import type {
  Clock,
  Hasher,
  IdGenerator,
  Page,
  PersonalDataVault,
  SecretGenerator,
  UnitContext,
} from "./ports.ts";
import { jamView, ratingView, submissionView, type TeamView } from "./views.ts";
import { WriteIndex } from "./write-index.ts";

export type User = { id: string; handle: string; role: Role; judgeType: JudgeType | null };

export interface Dependencies {
  store: EventStore;
  clock: Clock;
  ids: IdGenerator;
  secrets: SecretGenerator;
  hasher?: Hasher;
  /** Presentation helper for the deterministic cover (spec domain §5). */
  cover(title: string): string | null;
  /** Longest wait of a query for the projector (ms). */
  readWaitMs?: number;
  /** CloudEvents kept built for the feed (default FEED_WINDOW; tests use a small one). */
  feedWindow?: number;
  /** Crypto-shredding of personal fields (ADR-0017); without it they are stored in clear. */
  vault?: PersonalDataVault;
}

export interface WebhookInput {
  url: string;
  eventTypes: string[];
  secret?: string;
}

/** Where and how one event must be delivered (CS3); the notifier adapter signs and sends it. */
export interface WebhookTarget {
  webhookId: string;
  url: string;
  secret: string;
}

const EVENT_TYPE = /^dev\.katajam\.[a-z]+\.[A-Za-z]+\.v1$/;
const TEAMS_OPEN: readonly Phase[] = ["registration", "running"];
const MIN_POSITION_WAIT_MS = 2_000;
const PAGE = 1000;
/** Page of the boot read (ADR-0024). */
const BOOT_PAGE = 5000;
/** A ballot command that loses its stream's race is decided again, at most this many times. */
export const BALLOT_ATTEMPTS = 3;
/** Most ballot appends per group commit (one statement). */
const GROUP_MAX = 256;
/** CloudEvents kept built in memory: the dispatcher reads near the head (D3 amendment 2). */
export const FEED_WINDOW = 10_000;
/** The composition root wires the real hasher; the core stays Node-free (ADR-0018). */
const unwiredHasher: Hasher = {
  sha256Hex: () => {
    throw new Error("hasher port not wired");
  },
};

export function createUseCases(d: Dependencies) {
  const { clock, ids } = d;
  // readers only ever see current schemas (ADR-0016)
  const store = upcastingStore(d.vault ? personalDataStore(d.store, d.vault) : d.store, upcast);
  // stream inspection never opens envelopes (SPEC §10)
  const sealedStore = upcastingStore(d.store, upcast);
  const hasher = d.hasher ?? unwiredHasher;
  const waitMs = d.readWaitMs ?? 2000;
  const window = d.feedWindow ?? FEED_WINDOW;
  const index = new WriteIndex();
  // The integration feed (D3 amendment 2): the log position of every published event, by seq, in a
  // typed column, and the CloudEvents of only the last FEED_WINDOW seqs (what the dispatcher reads).
  // Older ones are rebuilt from the log on read. A prebuilt CloudEvent per event made the live heap,
  // and so every full GC, grow with the log: GC went from 2 % to 21 % of the CPU over a 5 min run.
  let feedPositions = new Float64Array(1024);
  let feedLength = 0;
  let recent: Record<string, unknown>[] = [];
  let recentFrom = 1; // seq of recent[0]
  let publishedPosition = 0;
  const feedId = (seq: number) => `evt_${String(seq).padStart(6, "0")}`;

  function publish(position: number, event: Record<string, unknown>): void {
    if (feedLength === feedPositions.length) {
      const grown = new Float64Array(feedLength * 2);
      grown.set(feedPositions);
      feedPositions = grown;
    }
    feedPositions[feedLength++] = position;
    recent.push(event);
    if (recent.length >= 2 * window) {
      recentFrom += recent.length - window;
      recent = recent.slice(-window);
    }
  }

  /** Published events with seq in (after, end], rebuilt from the log below the recent window. */
  async function feed(after: number, end: number) {
    const out: { seq: number; event: Record<string, unknown> }[] = [];
    let seq = after + 1;
    while (seq <= end) {
      if (seq >= recentFrom) {
        out.push({ seq, event: recent[seq - recentFrom]! });
        seq++;
        continue;
      }
      const page = await store.readAll(feedPositions[seq - 1]! - 1, PAGE);
      for (const s of page) {
        if (seq > end || seq >= recentFrom) break;
        if (s.globalPosition !== feedPositions[seq - 1]) continue;
        out.push({ seq, event: toIntegration(s, feedId(seq))! });
        seq++;
      }
      if (page.length === 0) throw new Error(`feed seq ${seq} is not in the log`);
    }
    return out;
  }
  const projector = new Projector(store, createReadModel());
  const lane = new Lane();

  // One reader brings the index to the store head; callers that arrive while it reads get the next
  // run, so each caller sees everything committed before it asked. Safe outside the lane: the log
  // commits in position order (one append in flight per process: an exclusive command, or one
  // group commit), and absorbing an event twice is a no-op (positions only move forward).
  let indexRun: Promise<void> = Promise.resolve();
  let indexPending: Promise<void> | null = null;
  function catchUp(): Promise<void> {
    if (indexPending) return indexPending;
    const run = indexRun.then(async () => {
      indexPending = null;
      for (;;) {
        const batch = await store.readAll(index.position, PAGE);
        absorb(batch);
        if (batch.length < PAGE) return; // a short page was the head when read
      }
    });
    indexPending = run;
    indexRun = run.catch(() => undefined);
    return run;
  }

  // The store head, with concurrent callers collapsed: one query in flight, and callers that
  // arrive meanwhile share the next one, which starts after their call (so it is the head "at
  // call time", ADR-0012). Under load every request asks for it; this keeps it to two queries.
  let headInFlight: Promise<number> | null = null;
  let headQueued: Promise<number> | null = null;
  function storeHead(): Promise<number> {
    if (!headInFlight) {
      headInFlight = store.headPosition().finally(() => (headInFlight = null));
      return headInFlight;
    }
    headQueued ??= headInFlight
      .catch(() => undefined)
      .then(() => {
        headQueued = null;
        return storeHead();
      });
    return headQueued;
  }

  /**
   * Feeds the write-side index and numbers the published events: `seq` counts published events
   * only (1, 2, ...), so the integration feed has no gaps where internal events sit in the log.
   */
  function absorb(batch: readonly StoredEvent[]): void {
    index.apply(batch);
    for (const s of batch) {
      if (s.globalPosition <= publishedPosition) continue;
      publishedPosition = s.globalPosition;
      const event = toIntegration(s, feedId(feedLength + 1));
      if (event) publish(s.globalPosition, event);
    }
  }

  /** Streams in first-appearance order, events in decided order per stream. */
  function encodeEmitted(ctx: UnitContext, actorId: string, emitted: Emitted[]) {
    const byStream = new Map<string, NewEvent[]>();
    const metadata = {
      actor: actorId,
      commandId: globalThis.crypto.randomUUID(),
      ...(ctx.traceparent ? { traceparent: ctx.traceparent } : {}),
    };
    for (const { streamId, event } of emitted) {
      const list = byStream.get(streamId) ?? [];
      // the decider's domain shape is lifted to the schema the store records (ADR-0016)
      list.push({ ...encode(event.type, event.data), metadata });
      byStream.set(streamId, list);
    }
    return [...byStream].map(([streamId, events]) => ({
      streamId,
      expectedVersion: index.version(streamId),
      events,
    }));
  }

  const recordedNow = () => clock.now().toString({ fractionalSecondDigits: 3 });

  type Commit = (ctx: UnitContext, actorId: string, emitted: Emitted[]) => Promise<void>;

  /** One atomic batch, under the exclusive lane. */
  const commit: Commit = async (ctx, actorId, emitted) => {
    if (emitted.length === 0) return;
    const stored = await store.appendBatch(encodeEmitted(ctx, actorId, emitted), {
      recordedAt: recordedNow(),
    });
    absorb(stored);
  };

  // Group commit (ADR-0023): ballot appends decided together are written by one statement at a
  // time, so the log still commits in position order; each append keeps its own outcome.
  let group: {
    append: IndependentAppend;
    done: (r: StoredEvent[] | Error) => void;
  }[] = [];
  let flushing = false;

  async function flush(): Promise<void> {
    flushing = true;
    try {
      while (group.length > 0) {
        const take: typeof group = [];
        const rest: typeof group = [];
        const streams = new Set<string>();
        for (const g of group) {
          // a stream once per statement; a second append to it waits for the next one
          if (take.length < GROUP_MAX && !streams.has(g.append.streamId)) {
            streams.add(g.append.streamId);
            take.push(g);
          } else rest.push(g);
        }
        group = rest;
        let outcomes: (StoredEvent[] | Error)[];
        try {
          outcomes = await store.appendEach(take.map((g) => g.append));
        } catch (e) {
          outcomes = take.map(() => (e instanceof Error ? e : new Error(String(e))));
        }
        absorb(
          outcomes
            .flatMap((o) => (Array.isArray(o) ? o : []))
            .sort((a, b) => a.globalPosition - b.globalPosition),
        );
        take.forEach((g, i) => g.done(outcomes[i]!));
      }
    } finally {
      flushing = false;
    }
  }

  /** A ballot's single-stream append, under the shared lane; resolves once it is absorbed. */
  const groupCommit: Commit = async (ctx, actorId, emitted) => {
    if (emitted.length === 0) return;
    const appends = encodeEmitted(ctx, actorId, emitted);
    if (appends.length !== 1) throw new Error("a ballot command appends to one stream");
    const outcome = await new Promise<StoredEvent[] | Error>((done) => {
      group.push({ append: { ...appends[0]!, recordedAt: recordedNow() }, done });
      if (!flushing) void flush();
    });
    if (outcome instanceof Error) throw outcome;
  };

  /** Scheduled transitions due now and their consequences (I1, I4, I8), decided by the system. */
  async function refreshAll(): Promise<void> {
    await catchUp();
    const now = clock.now();
    for (const jam of [...index.jams.values()]) {
      if (!refreshDue(jam, now)) continue;
      await commit({}, "system", refreshJam(jam, now, index.world(jam)));
    }
  }

  /** A command: fresh index, due transitions applied, then the handler, alone in the lane. */
  const command = <T>(fn: () => Promise<T>): Promise<T> =>
    lane.alone(async () => {
      await refreshAll();
      return fn();
    });

  const DUE = Symbol("transition due");

  /**
   * A ballot command (ADR-0023): shares the lane with other ballots. The facts it reads (phase,
   * teams, submissions, conflicts) only change under the exclusive lane, so they hold while it
   * decides; its own ballot stream is guarded by the expected version, and a lost race is decided
   * again from the caught-up index (at most BALLOT_ATTEMPTS times, then the 409 stands). When a
   * scheduled transition is due it runs as an exclusive command instead (ADR-0010).
   */
  async function ballotCommand<T>(fn: (commit: Commit) => Promise<T>): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      try {
        const r = await lane.together(async () =>
          transitionDue() ? DUE : { value: await fn(groupCommit) },
        );
        return r === DUE ? await command(() => fn(commit)) : r.value;
      } catch (e) {
        if (!(e instanceof ConcurrencyError) || attempt >= BALLOT_ATTEMPTS) throw e;
        await catchUp(); // the winner may be another writer's append
      }
    }
  }

  /**
   * Reads of the write index leave the command lane (ADR-0022): every append of this process is
   * absorbed before the lane is released, so the lane is entered only when the store head is past
   * the index (another writer, or an append whose absorb is still pending). Returns that head.
   */
  async function fresh(): Promise<number> {
    const head = await storeHead();
    if (head > index.position) await catchUp();
    return head;
  }

  const transitionDue = (): boolean => {
    const now = clock.now();
    for (const jam of index.jams.values()) if (refreshDue(jam, now)) return true;
    return false;
  };

  /**
   * A query: due transitions applied (ADR-0010, through the lane only when one is due), then the
   * read model once it reached the store head at call time (ADR-0012).
   */
  async function query() {
    const head = await fresh();
    if (transitionDue()) await lane.alone(refreshAll);
    await projector.waitFor(Math.max(head, index.position), waitMs);
    return projector.readModel;
  }

  const jamOf = (slug: string): Jam => {
    const jam = index.jamBySlug(slug);
    if (!jam) throw notFound("jam");
    return jam;
  };

  const teamView = (t: Team): TeamView => ({
    id: t.id,
    jamSlug: t.jamSlug,
    name: t.name,
    captainId: t.captainId,
    members: t.members.map((m) => ({
      participantId: m.participantId,
      handle: index.participants.get(m.participantId)?.handle ?? "",
      joinedAt: isoSecond(m.joinedAt),
    })),
    createdAt: isoSecond(t.createdAt),
  });

  const userOf = (id: string): User | null => {
    const p = index.participants.get(id);
    return p ? { id: p.id, handle: p.handle, role: p.role, judgeType: p.judgeType } : null;
  };

  function page<T>(
    all: T[],
    key: (t: T) => string,
    afterKey: string | null,
    limit: number,
  ): Page<T> {
    const start = afterKey === null ? 0 : all.findIndex((t) => key(t) === afterKey) + 1;
    const items = all.slice(start, start + limit);
    const more = start + limit < all.length;
    return {
      items,
      lastKey: more && items.length ? key(items[items.length - 1]!) : null,
      keys: items.map(key),
    };
  }

  return {
    /** Starts the projector (subscription + first catch-up). */
    async start(): Promise<void> {
      // one pass over the log feeds the write index and the read model (ADR-0024 option 3);
      // the projector's own catch-up then starts at the head
      // the next page is requested before the current one is folded, so reading the log
      // (PostgreSQL, the driver's row parsing) overlaps folding it (ADR-0024)
      await lane.alone(async () => {
        let next = store.readAll(index.position, BOOT_PAGE);
        for (;;) {
          const batch = await next;
          const more = batch.length === BOOT_PAGE;
          if (more) {
            next = store.readAll(batch[batch.length - 1]!.globalPosition, BOOT_PAGE);
            next.catch(() => undefined); // awaited next turn; not unhandled if a fold throws first
          }
          absorb(batch);
          projector.readModel.apply(batch);
          if (!more) return;
        }
      });
      await projector.start();
    },

    close(): void {
      projector.stop();
    },

    /**
     * `?minPosition=` (SPEC §6, ADR-0004): waits up to 2 s for the read model to reach the
     * position; the caller reads X-Projection-Position to know whether it got there.
     */
    async awaitPosition(raw: string): Promise<void> {
      if (!/^\d+$/.test(raw))
        throw invalid("/minPosition", "minPosition must be a non-negative integer");
      await projector.waitFor(Number(raw), MIN_POSITION_WAIT_MS);
    },

    /** Global position the read model has reached (X-Projection-Position). */
    readPosition(): number {
      return projector.readModel.position;
    },

    /** Replays the log into a fresh read model. */
    async rebuild(): Promise<number> {
      return (await projector.rebuild()).position;
    },

    /** Published events after a feed sequence number, for the test endpoint and the dispatcher. */
    async events(after: number): Promise<{ seq: number; event: Record<string, unknown> }[]> {
      await fresh();
      return feed(Math.max(0, after), feedLength);
    },

    /** Feed length and how many of its CloudEvents are held built (for tests and the profile). */
    feedStats(): { length: number; built: number } {
      return { length: feedLength, built: recent.length };
    },

    /** How many events the integration feed holds (its last seq). */
    async feedLength(): Promise<number> {
      await fresh();
      return feedLength;
    },

    /** Test-mode fingerprint counts (spec seed/README.md), from the write-side index. */
    async fingerprint() {
      await fresh();
      const subs = [...index.submissions.values()];
      const ballots = [...index.ballots.values()];
      const rated = ballots.flatMap((b) => (b.rating ? [b.rating] : []));
      return {
        counts: {
          users: [...index.participants.values()].filter((p) => !p.deleted).length,
          jams: index.jams.size,
          teams: index.teams.size,
          members: [...index.teams.values()].reduce((n, t) => n + t.members.length, 0),
          submissions: subs.length,
          lateSubmissions: subs.filter((s) => s.late).length,
          aiDeclaredSubmissions: subs.filter((s) => s.aiDeclaration.used).length,
          ratings: rated.length,
          conflicts: ballots.filter((b) => b.conflict).length,
        },
        checksums: {
          phases: [...index.jams.values()]
            .map((j) => `${j.slug}:${j.phase}`)
            .sort()
            .join(","),
          ratingScoreSum: String(
            rated.reduce((n, r) => n + Object.values(r.scores).reduce((a, x) => a + x, 0), 0),
          ),
        },
      };
    },

    // ---------------------------------------------------------------- identity
    async demoUser(
      ctx: UnitContext,
      role: Role,
      handle: string,
      judgeType?: JudgeType,
    ): Promise<User> {
      return command(async () => {
        const holderId = index.handles.get(handle);
        const holder = holderId === undefined ? null : (index.participants.get(holderId) ?? null);
        const { participantId, events } = issueDemoIdentity(
          {
            participantId: holder ? holder.id : ids.next("usr"),
            role,
            handle,
            ...(judgeType ? { judgeType } : {}),
            now: clock.now(),
          },
          holder,
        );
        await commit(ctx, participantId, events);
        return userOf(participantId)!;
      });
    },

    /** The user behind a token; a deleted profile no longer authenticates (CS5). */
    async findUser(id: string): Promise<User | null> {
      await fresh();
      const p = index.participants.get(id);
      return p && !p.deleted ? userOf(id) : null;
    },

    async participant(id: string) {
      await fresh();
      const p = index.participants.get(id);
      if (!p) throw notFound("participant");
      return {
        id: p.id,
        handle: p.handle,
        role: p.role,
        judgeType: p.judgeType,
        deleted: p.deleted,
      };
    },

    /** CS5, I9: leave open teams, then pseudonymize, in one batch. */
    async deleteParticipant(ctx: UnitContext, actor: User, id: string): Promise<void> {
      return command(async () => {
        const target = index.participants.get(id) ?? null;
        if (!target || target.deleted) throw notFound("participant");
        authorize(actor, "participant.delete");
        const now = clock.now();
        const leaves: Emitted[] = [];
        for (const team of index.teamsOfParticipant(id)) {
          const jam = index.jams.get(team.jamId);
          if (jam && TEAMS_OPEN.includes(jam.phase) && isMember(team, id)) {
            leaves.push(leaveTeam(team, id, now));
          }
        }
        const pseudonym = `deleted-${hasher.sha256Hex(id).slice(0, 8)}`;
        const deleted = deleteParticipant({ actor, pseudonym, now }, target);
        const erasure = d.vault ? eraseParticipantData({ actor, participantId: id, now }) : [];
        await commit(ctx, actor.id, [...leaves, ...deleted, ...erasure]);
        if (d.vault) {
          // the key goes after the audit is durable; the rebuild then folds `[erased]`
          d.vault.erase(id, isoFull(now));
          await projector.rebuild();
        }
      });
    },

    // ---------------------------------------------------------------- jams
    async createJam(ctx: UnitContext, actor: User, input: CreateJamInput) {
      authorize(actor, "jam.create");
      return command(async () => {
        const jamId = ids.next("jam");
        const events = createJam(
          { jamId, actor, body: input, now: clock.now() },
          index.slugs.has(input.slug),
        );
        await commit(ctx, actor.id, events);
        return jamView(index.jams.get(jamId)!, actor.id);
      });
    },

    async getJam(_ctx: UnitContext, viewer: User | null, slug: string) {
      const jam = (await query()).jam(slug);
      if (!jam) throw notFound("jam");
      return jamView(jam, viewer?.id ?? null);
    },

    async listJams(_ctx: UnitContext, viewer: User | null, afterKey: string | null, limit: number) {
      const p = page((await query()).jams(), (j) => j.id, afterKey, limit);
      return { ...p, items: p.items.map((j) => jamView(j, viewer?.id ?? null)) };
    },

    async transition(ctx: UnitContext, actor: User, slug: string, to: Phase) {
      authorize(actor, "jam.transition");
      return command(async () => {
        const jam = jamOf(slug);
        await commit(
          ctx,
          actor.id,
          transitionJam({ actor, to, now: clock.now() }, jam, index.world(jam)),
        );
        return jamView(index.jams.get(jam.id)!, actor.id);
      });
    },

    /** CS4 */
    async extendDeadline(
      ctx: UnitContext,
      actor: User,
      slug: string,
      extendBy: ExtendBy,
      reason: string,
    ) {
      authorize(actor, "jam.extend");
      return command(async () => {
        const jam = jamOf(slug);
        await commit(
          ctx,
          actor.id,
          extendDeadline({ actor, extendBy, reason, now: clock.now() }, jam),
        );
        return jamView(index.jams.get(jam.id)!, actor.id);
      });
    },

    // ---------------------------------------------------------------- teams (I3)
    async formTeam(ctx: UnitContext, actor: User, slug: string, name: string) {
      authorize(actor, "team.form");
      return command(async () => {
        const jam = jamOf(slug);
        const facts = {
          actorTeamId: index.activeTeamOf(jam.id, actor.id),
          nameTaken: index.teamNameTaken(jam.id, name),
        };
        const teamId = ids.next("team");
        await commit(
          ctx,
          actor.id,
          createTeam({ actor, teamId, name, now: clock.now() }, jam, facts),
        );
        return teamView(index.teams.get(teamId)!);
      });
    },

    async getTeam(_ctx: UnitContext, id: string): Promise<TeamView> {
      const team = (await query()).team(id);
      if (!team) throw notFound("team");
      return team;
    },

    async addMember(ctx: UnitContext, actor: User, teamId: string, participantId: string) {
      authorize(actor, "team.join");
      return command(async () => {
        const team = index.teams.get(teamId) ?? null;
        if (!team) throw notFound("team");
        const jam = index.jams.get(team.jamId)!;
        const p = index.participants.get(participantId);
        const facts = {
          target: p && !p.deleted ? { id: p.id, role: p.role } : null,
          targetTeamId: index.activeTeamOf(jam.id, participantId),
        };
        await commit(
          ctx,
          actor.id,
          addMember({ actor, participantId, now: clock.now() }, team, jam, facts),
        );
        return teamView(index.teams.get(teamId)!);
      });
    },

    async removeMember(
      ctx: UnitContext,
      actor: User,
      teamId: string,
      participantId: string,
    ): Promise<void> {
      authorize(actor, "team.leave");
      return command(async () => {
        const team = index.teams.get(teamId) ?? null;
        if (!team) throw notFound("team");
        const jam = index.jams.get(team.jamId)!;
        await commit(
          ctx,
          actor.id,
          removeMember({ actor, participantId, now: clock.now() }, team, jam),
        );
      });
    },

    // ---------------------------------------------------------------- submissions (I4, I5)
    async putSubmission(
      ctx: UnitContext,
      actor: User,
      slug: string,
      teamId: string,
      input: PutSubmissionInput,
    ) {
      return command(async () => {
        const jam = jamOf(slug);
        const team = index.teams.get(teamId) ?? null;
        const existingId = index.teamSubmission.get(teamId);
        const existing =
          existingId === undefined ? null : (index.submissions.get(existingId) ?? null);
        if (team && team.jamId === jam.id && isMember(team, actor.id)) {
          authorize(actor, "submission.put");
        }
        const submissionId = existing ? existing.id : ids.next("sub");
        const { created, events } = putSubmission(
          { actor, submissionId, body: input, now: clock.now() },
          jam,
          team,
          existing,
        );
        await commit(ctx, actor.id, events);
        const sub = index.submissions.get(submissionId)!;
        const current = index.jams.get(jam.id)!;
        return {
          created,
          submission: submissionView(sub, current, team!.name, d.cover),
        };
      });
    },

    async getSubmission(_ctx: UnitContext, id: string) {
      const rm = await query();
      const sub = rm.submission(id);
      if (!sub) throw notFound("submission");
      const jam = rm.jam(sub.jamSlug)!;
      return submissionView(sub, jam, rm.team(sub.teamId)?.name ?? "", d.cover);
    },

    async listSubmissions(_ctx: UnitContext, slug: string, afterKey: string | null, limit: number) {
      const rm = await query();
      const jam = rm.jam(slug);
      if (!jam) throw notFound("jam");
      const p = page(rm.submissionsOf(slug), (s) => s.id, afterKey, limit);
      return {
        ...p,
        items: p.items.map((s) => submissionView(s, jam, rm.team(s.teamId)?.name ?? "", d.cover)),
      };
    },

    // ---------------------------------------------------------------- evaluation (I6)
    async castRating(
      ctx: UnitContext,
      actor: User,
      submissionId: string,
      scores: Record<string, number>,
    ) {
      return ballotCommand(async (commit) => {
        const sub = index.submissions.get(submissionId) ?? null;
        if (!sub) throw notFound("submission");
        const jam = index.jams.get(sub.jamId)!;
        authorize(actor, "rating.cast");
        const team = index.teams.get(sub.teamId) ?? null;
        const { created, events } = castRating(
          { actor, scores, now: clock.now() },
          sub,
          team,
          jam,
          index.ballot(actor.id, submissionId),
        );
        await commit(ctx, actor.id, events);
        const rating = index.ballot(actor.id, submissionId).rating!;
        return { created, rating: ratingView(submissionId, actor.id, rating) };
      });
    },

    async getRating(_ctx: UnitContext, actor: User, submissionId: string) {
      authorize(actor, "rating.read");
      const rm = await query();
      if (!rm.submission(submissionId)) throw notFound("submission");
      const rating = rm.rating(submissionId, actor.id);
      if (!rating) throw notFound("rating");
      return ratingView(submissionId, actor.id, rating);
    },

    async withdrawRating(ctx: UnitContext, actor: User, submissionId: string): Promise<void> {
      authorize(actor, "rating.withdraw");
      return ballotCommand(async (commit) => {
        const sub = index.submissions.get(submissionId) ?? null;
        if (!sub) throw notFound("submission");
        const jam = index.jams.get(sub.jamId)!;
        const events = withdrawRating(
          { actor, now: clock.now() },
          sub,
          jam,
          index.ballot(actor.id, submissionId),
        );
        await commit(ctx, actor.id, events);
      });
    },

    async declareConflict(
      ctx: UnitContext,
      actor: User,
      submissionId: string,
      reason: string | undefined,
    ) {
      authorize(actor, "conflict.declare");
      return ballotCommand(async (commit) => {
        const sub = index.submissions.get(submissionId) ?? null;
        const jam = sub ? (index.jams.get(sub.jamId) ?? null) : null;
        const { conflict, events } = declareConflict(
          {
            actor,
            conflictId: ids.next("coi"),
            ...(reason !== undefined ? { reason } : {}),
            now: clock.now(),
          },
          sub,
          jam,
          index.ballot(actor.id, submissionId),
        );
        await commit(ctx, actor.id, events);
        return { ...conflict, createdAt: isoSecond(conflict.createdAt) };
      });
    },

    // ---------------------------------------------------------------- notifications (CS3)
    async subscribeWebhook(ctx: UnitContext, actor: User, slug: string, input: WebhookInput) {
      authorize(actor, "webhook.subscribe");
      return command(async () => {
        const jam = jamOf(slug);
        if (!/^https:\/\/[^\s/]+/.test(input.url)) {
          throw invalid("/url", "the webhook URL must be https");
        }
        if (input.eventTypes.length === 0) {
          throw invalid("/eventTypes", "at least one event type is required");
        }
        input.eventTypes.forEach((t, i) => {
          if (!EVENT_TYPE.test(t))
            throw invalid(`/eventTypes/${i}`, `unknown event type format ${t}`);
        });
        if (input.secret !== undefined && (input.secret.length < 32 || input.secret.length > 128)) {
          throw invalid("/secret", "the secret must have 32 to 128 characters");
        }
        const webhookId = ids.next("whk");
        const events = registerWebhook(
          {
            actor,
            webhookId,
            url: input.url,
            eventTypes: [...input.eventTypes],
            secret: input.secret ?? d.secrets.generate(),
            now: clock.now(),
          },
          jam,
        );
        await commit(ctx, actor.id, events);
        const w = index.webhooks.get(webhookId)!;
        // the secret is shown only in this response
        return {
          id: w.webhookId,
          jamSlug: w.jamSlug,
          url: w.url,
          eventTypes: [...w.eventTypes],
          secret: w.secret,
          createdAt: isoSecond(w.at),
        };
      });
    },

    /**
     * The subscriptions that want this published event: same jam, listed type. The event comes
     * from this process's feed, so the index has already folded it and every subscription before
     * it; no head query per event (E127: one per event serialized the dispatcher below the event
     * rate under load).
     */
    async webhookTargets(event: Record<string, unknown>): Promise<WebhookTarget[]> {
      const data = (event.data ?? {}) as Record<string, unknown>;
      const slug = data.slug ?? data.jamSlug;
      if (typeof slug !== "string" || typeof event.type !== "string") return [];
      const type = event.type;
      return [...index.webhooks.values()]
        .filter((w) => w.jamSlug === slug && w.eventTypes.includes(type))
        .map((w) => ({ webhookId: w.webhookId, url: w.url, secret: w.secret }));
    },

    // ---------------------------------------------------------------- results (I7, I8)
    async leaderboard(_ctx: UnitContext, slug: string) {
      return leaderboardOf(await query(), slug);
    },

    /**
     * Extension (ADR-0007): the leaderboard as it stood at `asOf`, from a bounded in-memory replay of
     * the events recorded at or before that instant. The live read model is never touched.
     */
    async leaderboardAsOf(_ctx: UnitContext, slug: string, asOf: string) {
      let at: Temporal.Instant;
      try {
        at = instant(asOf);
      } catch {
        throw invalid("/asOf", "asOf must be an ISO-8601 instant, e.g. 2027-03-05T12:00:00Z");
      }
      await query();
      const rm = createReadModel();
      const PAGE = 1000;
      // the test clock may move backwards, so every page is filtered rather than cut at the first
      // later event; positions keep the fold in log order
      for (let cursor = 0; ;) {
        const page = await store.readAll(cursor, PAGE);
        rm.apply(page.filter((e) => Temporal.Instant.compare(instant(e.recordedAt), at) <= 0));
        if (page.length < PAGE) break;
        cursor = page[page.length - 1]!.globalPosition;
      }
      return { ...leaderboardOf(rm, slug), asOf: isoSecond(at) };
    },

    // ---------------------------------------------------------------- extensions (SPEC §2)
    /** The events of one stream, in version order (organizers only). */
    async stream(actor: User, streamId: string) {
      authorize(actor, "stream.read");
      await fresh();
      const vault = d.vault;
      const events = (await sealedStore.readStream(streamId)).map((e) =>
        vault ? redactPersonal(e, vault) : e,
      );
      if (events.length === 0) throw notFound("stream");
      return {
        streamId,
        version: events[events.length - 1]!.streamVersion,
        events: events.map((e) => ({
          version: e.streamVersion,
          position: e.globalPosition,
          type: e.type,
          schemaVersion: e.schemaVersion,
          recordedAt: e.recordedAt,
          data: e.data,
        })),
      };
    },

    /** Checkpoint of every projection and how far it trails the head of the log. */
    async projections() {
      const head = await storeHead();
      const checkpoints = projector.readModel.checkpoints();
      return {
        head,
        projections: PROJECTIONS.map((name) => ({
          name,
          checkpoint: checkpoints[name],
          lag: Math.max(0, head - checkpoints[name]),
        })),
      };
    },
  };

  function leaderboardOf(rm: ReadModel, slug: string) {
    const jam = rm.jam(slug);
    if (!jam) throw notFound("jam");
    const sheet = rm.results(slug);
    if (sheet) {
      return {
        jamSlug: jam.slug,
        status: "final" as const,
        publishedAt: isoSecond(sheet.publishedAt),
        entries: sheet.entries,
      };
    }
    return {
      jamSlug: jam.slug,
      status: "provisional" as const,
      entries: rm.leaderboardLive(slug),
    };
  }
}

export type UseCases = ReturnType<typeof createUseCases>;
