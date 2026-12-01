// Replay viewer core (SPEC §2, ADR-0018): the KataJam seed NDJSON runs through the same use cases,
// deciders, write index and projections as the server, over an in-memory event store, with the
// clock set from every record and seeded ids. No DOM and no Node: the browser and vitest share it.
import { MemoryEventStore } from "#eventstore/memory-event-store.ts";
import { createUseCases, type User } from "#application/usecases.ts";
import type { CreateJamInput } from "#domain/jam.ts";
import type { JudgeType, Phase, Role } from "#domain/events.ts";
import type { PutSubmissionInput } from "#domain/submission.ts";

interface Rec {
  kind: string;
  ref?: string;
  at?: string;
  expect?: "accepted" | "rejected";
  [k: string]: unknown;
}

export interface Replay {
  jams: { slug: string; title: string }[];
  /** First and last instant of the seed clock: the time slider's range. */
  from: string;
  to: string;
  /** Events in the log after the replay. */
  events: number;
  /** Records the seed marks as rejected, in seed order, with the code the deciders gave. */
  rejections: { ref: string; code: string }[];
  fingerprint(): Promise<unknown>;
  leaderboard(slug: string): ReturnType<UseCases["leaderboard"]>;
  leaderboardAt(slug: string, asOf: string): ReturnType<UseCases["leaderboardAsOf"]>;
}

type UseCases = ReturnType<typeof createUseCases>;

/** Fixed clock moved by the replay, never by the system clock. */
class ReplayClock {
  private at = Temporal.Instant.from("1970-01-01T00:00:00Z");
  set(iso: string): void {
    this.at = Temporal.Instant.from(iso);
  }
  now(): Temporal.Instant {
    return this.at;
  }
}

const codeOf = (e: unknown): string =>
  typeof e === "object" && e !== null && typeof (e as { code?: unknown }).code === "string"
    ? (e as { code: string }).code
    : "";

export async function replaySeed(ndjson: string): Promise<Replay> {
  const records = ndjson
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l) as Rec);
  const meta = records[0] as Rec & { finalClock: string };
  const clock = new ReplayClock();
  const counters = new Map<string, number>();
  const store = new MemoryEventStore();
  const uc = createUseCases({
    store,
    clock,
    ids: {
      next: (prefix) => {
        const n = (counters.get(prefix) ?? 0) + 1;
        counters.set(prefix, n);
        return `${prefix}_${String(n).padStart(6, "0")}`;
      },
    },
    secrets: { generate: () => "0".repeat(64) },
    cover: () => null,
  });
  await uc.start();

  const ctx = {};
  const users = new Map<string, User>();
  const jams = new Map<string, { slug: string; title: string; organizer: string }>();
  const teams = new Map<string, string>();
  const subs = new Map<string, string>();
  const rejections: { ref: string; code: string }[] = [];
  const user = (ref: unknown) => users.get(ref as string)!;
  let from = "";

  for (const r of records.slice(1)) {
    if (typeof r.at === "string") {
      clock.set(r.at);
      from ||= r.at;
    }
    const run = async (): Promise<string | undefined> => {
      switch (r.kind) {
        case "user": {
          const u = await uc.demoUser(
            ctx,
            r.role as Role,
            r.handle as string,
            r.judgeType as JudgeType | undefined,
          );
          users.set(r.ref!, u);
          return;
        }
        case "jam": {
          const body = r.body as CreateJamInput & { slug: string; title: string };
          await uc.createJam(ctx, user(r.organizer), body);
          jams.set(r.ref!, {
            slug: body.slug,
            title: body.title,
            organizer: r.organizer as string,
          });
          return;
        }
        case "transition": {
          const jam = jams.get(r.jam as string)!;
          await uc.transition(ctx, user(jam.organizer), jam.slug, r.to as Phase);
          return;
        }
        case "team": {
          const team = await uc.formTeam(
            ctx,
            user(r.captain),
            jams.get(r.jam as string)!.slug,
            r.name as string,
          );
          teams.set(r.ref!, team.id);
          for (const m of r.members as string[])
            await uc.addMember(ctx, user(m), team.id, user(m).id);
          return;
        }
        case "submission": {
          const { submission } = await uc.putSubmission(
            ctx,
            user(r.by),
            jams.get(r.jam as string)!.slug,
            teams.get(r.team as string)!,
            r.body as PutSubmissionInput,
          );
          return submission.id;
        }
        case "rating": {
          const { scores } = r as unknown as { scores: Record<string, number> };
          await uc.castRating(ctx, user(r.rater), subs.get(r.submission as string)!, scores);
          return;
        }
        default:
          return;
      }
    };
    if (r.expect === "rejected") {
      try {
        await run();
      } catch (e) {
        rejections.push({ ref: r.ref!, code: codeOf(e) });
        continue;
      }
      throw new Error(`seed record ${r.ref} was expected to be rejected, but it was accepted`);
    }
    const id = await run();
    if (r.kind === "submission" && id) subs.set(r.ref!, id);
  }

  // the server reads every leaderboard before the fingerprint (seed/load-via-api.ts)
  for (const { slug } of jams.values()) await uc.leaderboard(ctx, slug);
  const events = await store.headPosition();

  return {
    jams: [...jams.values()].map(({ slug, title }) => ({ slug, title })),
    from,
    to: meta.finalClock,
    events,
    rejections,
    fingerprint: () => uc.fingerprint(),
    leaderboard: (slug) => uc.leaderboard(ctx, slug),
    leaderboardAt: (slug, asOf) => uc.leaderboardAsOf(ctx, slug, asOf),
  };
}
