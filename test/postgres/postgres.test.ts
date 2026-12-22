// Docker phase D1 (ADR-0001): the event table on a real PostgreSQL 17 is insert-only twice: the
// app role has no UPDATE/DELETE/TRUNCATE grant, and the owner still hits the trigger. The server
// on STORE=postgres keeps its log across a restart. Skipped unless KATA_PG_TEST_URL is set
// (`make docker-phase` starts the database and sets it).
import { sql } from "kysely";
import { afterAll, describe, expect, it } from "vitest";
import { openPostgresEventStore, POSTGRES_TEST_RESET, postgresDb } from "#adapters/pg/postgres.ts";
import { createUseCases } from "#application/usecases.ts";
import { TestableClock } from "#shared/time.ts";
import { createServer } from "../../apps/server/main.ts";
import { judgingJam } from "../../packages/application/test/judging-fixture.ts";
import { postgresTestConfig, resetPostgres } from "../support/postgres.ts";

const ON = postgresTestConfig() !== null;
const closers: (() => Promise<unknown>)[] = [];
afterAll(async () => {
  for (const c of closers.reverse()) await c();
});

const code = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: { code?: string }) => e.code ?? "no-code",
  );

// one database for every PostgreSQL suite: run them with --no-file-parallelism (make docker-phase does)
describe.skipIf(!ON)("PostgreSQL 17 event store (D1)", { timeout: 30_000 }, () => {
  it("the app role may read and insert events, never update, delete or truncate them", async () => {
    const { owner, app } = await resetPostgres();
    closers.push(() => owner.destroy());
    const s = openPostgresEventStore(app);
    closers.push(s.close);
    await s.store.append("jam-1", 0, [{ type: "A", data: { n: 1 } }]);
    expect((await s.store.readAll()).length).toBe(1);
    // 42501 = insufficient_privilege: the grant stops it before the trigger
    expect(await code(s.raw("update events set type = 'Z'"))).toBe("42501");
    expect(await code(s.raw("delete from events"))).toBe("42501");
    expect(await code(s.raw("truncate table events"))).toBe("42501");
    // the owner has the grants, the trigger still refuses (P0001 = raise_exception)
    expect(await code(sql.raw("update events set type = 'Z'").execute(owner))).toBe("P0001");
    expect(await code(sql.raw("delete from events").execute(owner))).toBe("P0001");
    // snapshots are disposable: the app role may replace and delete them
    await s.store.saveSnapshot({
      streamId: "jam-1",
      streamVersion: 1,
      snapshotVersion: 1,
      state: {},
    });
    await s.store.deleteSnapshots();
  });

  it("test-mode stacks get TRUNCATE for /__test__/reset, production ones do not", async () => {
    const { owner, app } = await resetPostgres({ allowTruncate: true });
    closers.push(() => owner.destroy());
    const s = openPostgresEventStore(app);
    closers.push(s.close);
    await s.store.append("jam-1", 0, [{ type: "A", data: {} }]);
    expect(await code(s.raw(POSTGRES_TEST_RESET))).toBe("ok");
    const [e] = await s.store.append("jam-2", 0, [{ type: "B", data: {} }]);
    expect(e!.globalPosition).toBe(1);
    expect(await code(s.raw("delete from events"))).toBe("42501");
  });

  it("the server keeps its log across a restart on STORE=postgres", async () => {
    const { owner, app } = await resetPostgres();
    closers.push(() => owner.destroy());
    const open = () => createServer({ testMode: false, store: "postgres", postgres: app });
    const first = await open();
    const tok = await first.app.inject({
      method: "POST",
      url: "/api/v1/auth/demo-token",
      headers: { host: "127.0.0.1:21800", "content-type": "application/json" },
      payload: JSON.stringify({ role: "organizer", handle: "pg-olga" }),
    });
    expect(tok.statusCode).toBe(200);
    const head = await first.eventStore().headPosition();
    expect(head).toBeGreaterThan(0);
    await first.close();
    const second = await open();
    closers.push(second.close);
    expect(await second.eventStore().headPosition()).toBe(head);
    const reader = postgresDb({ ...app, max: 1 });
    closers.push(() => reader.destroy());
    const rows = await sql<{ n: string }>`select count(*) as n from events`.execute(reader);
    expect(Number(rows.rows[0]!.n)).toBe(head);
  });
});

describe.skipIf(!ON)(
  "racing multi-stream batches on PostgreSQL 17 (review C2)",
  { timeout: 60_000 },
  () => {
    it("a lost race is reported against the contended stream, never the first of the batch", async () => {
      const { owner, app } = await resetPostgres();
      closers.push(() => owner.destroy());
      const s = openPostgresEventStore(app);
      closers.push(s.close);
      const ev = [{ type: "X", data: {} }];
      const lost: string[] = [];
      for (let round = 0; round < 40; round++) {
        // two writers, each with its own uncontended first stream, race for the same version of `shared`
        const results = await Promise.allSettled(
          ["a", "b"].map((w) =>
            s.store.appendBatch([
              { streamId: `own-${w}-${round}`, expectedVersion: 0, events: ev },
              { streamId: `shared-${round}`, expectedVersion: 0, events: ev },
            ]),
          ),
        );
        expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
        for (const r of results)
          if (r.status === "rejected") lost.push((r.reason as { streamId: string }).streamId);
      }
      expect(lost).toHaveLength(40);
      expect(lost.every((id) => id.startsWith("shared-"))).toBe(true);
    });
  },
);

describe.skipIf(!ON)("ballot commands on PostgreSQL 17 (ADR-0023)", { timeout: 60_000 }, () => {
  it("concurrent votes, repeats included, all answered; the log and the feed stay in order", async () => {
    const { owner, app } = await resetPostgres();
    closers.push(() => owner.destroy());
    const s = openPostgresEventStore(app);
    closers.push(s.close);
    const { uc, subs, voters } = await judgingJam(s.store, 8);
    // 8 raters x 2 submissions x 3 votes each: the repeats of a pair race on one ballot stream
    const votes = voters.flatMap((v, i) =>
      [0, 1, 2].flatMap((k) =>
        subs.map((sub) => uc.castRating({}, v, sub, { fun: 1 + ((i + k) % 5) })),
      ),
    );
    const done = await Promise.all(votes);
    expect(done.filter((r) => r.created)).toHaveLength(16);
    const log = await s.store.readAll(0);
    // one writer: no sequence value burned, positions contiguous
    expect(log.map((e) => e.globalPosition)).toEqual(log.map((_, i) => i + 1));
    const ballots = log.filter((e) => e.type === "RatingCast");
    expect(ballots).toHaveLength(48);
    const feed = await uc.events(0);
    expect(feed.map((f) => f.seq)).toEqual(feed.map((_, i) => i + 1));
    const replay = createUseCases({
      store: s.store,
      clock: new TestableClock("2027-03-04T10:00:00Z"),
      ids: { next: (p) => p },
      secrets: { generate: () => "s" },
      cover: () => null,
    });
    await replay.start();
    expect(await replay.events(0)).toEqual(feed);
    expect(await replay.fingerprint()).toEqual(await uc.fingerprint());
    replay.close();
    uc.close();
  });
});
