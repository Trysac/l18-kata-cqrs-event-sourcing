// Redis projection of leaderboard_live (E8, ADR-0021). Folds the published CloudEvents (the same
// feed the webhooks get) into Redis, so a second read path exists beside the in-process read
// model (ADR-0015). Every write is idempotent (HSET, SADD, SREM), and the last applied `seq` is
// stored after the writes: a crash between the two replays at most the last event, in order, and
// the state converges. Events at or below the stored seq are skipped.

/** The Redis commands the projection uses (ioredis implements them; unit tests use a fake). */
export interface KeyValue {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<unknown>;
  hset(key: string, field: string, value: string): Promise<unknown>;
  hget(key: string, field: string): Promise<string | null>;
  hgetall(key: string): Promise<Record<string, string>>;
  sadd(key: string, member: string): Promise<unknown>;
  srem(key: string, member: string): Promise<unknown>;
  scard(key: string): Promise<number>;
}

export interface LiveEntry {
  submissionId: string;
  teamId: string;
  teamName: string;
  ratingsCount: number;
}

type CloudEvent = {
  id: string;
  type: string;
  time: string;
  data: Record<string, string>;
};

const APPLIED = "l18:lb:applied";
const teamsKey = "l18:lb:teams";
const subsKey = (slug: string) => `l18:lb:${slug}:subs`;
const ratersKey = (submissionId: string) => `l18:lb:rater:${submissionId}`;

/** `evt_000123` carries the contiguous published sequence (ADR-0012). */
export function seqOf(event: { id: string }): number {
  return Number(event.id.slice(4));
}

/** Test-mode reset: the published seq restarts at 1, so drop the whole projection. */
export async function resetLeaderboard(redis: {
  keys(pattern: string): Promise<string[]>;
  del(...keys: string[]): Promise<unknown>;
}): Promise<void> {
  const keys = await redis.keys("l18:lb:*");
  if (keys.length > 0) await redis.del(...keys);
}

export class LeaderboardProjection {
  private readonly kv: KeyValue;
  constructor(kv: KeyValue) {
    this.kv = kv;
  }

  /** Last published seq applied (0 when none). */
  async applied(): Promise<number> {
    return Number((await this.kv.get(APPLIED)) ?? 0);
  }

  /** Applies one CloudEvent; returns false when it was already applied. */
  async apply(raw: Record<string, unknown>): Promise<boolean> {
    const e = raw as unknown as CloudEvent;
    const seq = seqOf(e);
    if (seq <= (await this.applied())) return false;
    const d = e.data;
    if (e.type === "dev.katajam.teams.TeamFormed.v1") {
      await this.kv.hset(teamsKey, d.teamId!, d.name!);
    } else if (e.type === "dev.katajam.submissions.SubmissionCreated.v1") {
      await this.kv.hset(
        subsKey(d.jamSlug!),
        d.submissionId!,
        JSON.stringify({ teamId: d.teamId, createdAt: e.time }),
      );
    } else if (e.type === "dev.katajam.evaluation.RatingCast.v1") {
      await this.kv.sadd(ratersKey(d.submissionId!), d.raterId!);
    } else if (e.type === "dev.katajam.evaluation.RatingWithdrawn.v1") {
      await this.kv.srem(ratersKey(d.submissionId!), d.raterId!);
    }
    await this.kv.set(APPLIED, String(seq));
    return true;
  }

  /** Same order as the in-process read model: ratings desc, then creation, then id. */
  async leaderboard(slug: string): Promise<LiveEntry[]> {
    const subs = await this.kv.hgetall(subsKey(slug));
    const rows = await Promise.all(
      Object.entries(subs).map(async ([submissionId, json]) => {
        const s = JSON.parse(json) as { teamId: string; createdAt: string };
        return {
          createdAt: s.createdAt,
          entry: {
            submissionId,
            teamId: s.teamId,
            teamName: (await this.kv.hget(teamsKey, s.teamId)) ?? "",
            ratingsCount: await this.kv.scard(ratersKey(submissionId)),
          },
        };
      }),
    );
    return rows
      .sort(
        (a, b) =>
          b.entry.ratingsCount - a.entry.ratingsCount ||
          a.createdAt.localeCompare(b.createdAt) ||
          a.entry.submissionId.localeCompare(b.entry.submissionId),
      )
      .map((r) => r.entry);
  }
}
