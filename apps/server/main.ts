// Composition root of the CQRS + event-sourcing server: picks the event store
// (STORE=pglite|memory|postgres; postgres reads KATA_PG_URL + KATA_PG_PASSWORD_FILE, docker-phase D1),
// builds the use cases (write-side index + projector) and plugs the REST adapter and the
// integration dispatcher. Reads are eventually consistent and say so (ADR-0012).
//   KATAJAM_TEST_MODE=true node apps/server/main.ts      (port KATAJAM_PORT, default 21800)
import { createHash, randomBytes } from "node:crypto";
import { Redis } from "ioredis";
import { createChassis, MemoryIdempotencyStore, type Chassis } from "#shared/chassis.ts";
import { coverSvg } from "#shared/cover.ts";
import { appliedChangeScenarios } from "#shared/kata-config.ts";
import { DEFAULT_TEST_CLOCK, TestableClock } from "#shared/time.ts";
import type { EventStore } from "#eventstore/event-store.ts";
import { MemoryEventStore } from "#eventstore/memory-event-store.ts";
import { createUseCases, type UseCases, type User } from "#application/usecases.ts";
import { KeyVault } from "#adapters/crypto/key-vault.ts";
import { openPgliteEventStore } from "#adapters/pg/pg-event-store.ts";
import {
  connectionFromEnv,
  openPostgresEventStore,
  POSTGRES_TEST_RESET,
  type PgConnection,
} from "#adapters/pg/postgres.ts";
import { SmtpNotifier, smtpFromEnv, type SmtpOptions } from "#adapters/notifications/smtp.ts";
import { otlpFromEnv, registerTracing, type OtlpOptions } from "#adapters/telemetry/otlp.ts";
import { registerRest } from "#adapters/rest/rest.ts";
import {
  LogDispatcher,
  LogNotifier,
  type CursorStore,
} from "#adapters/notifications/dispatcher.ts";
import { connectNotifier } from "#adapters/kafka/connect.ts";
import { resetLeaderboard } from "#adapters/redis/leaderboard-projection.ts";
import { RedisCursor } from "#adapters/redis/durable-cursor.ts";
import type { Notifier } from "#application/ports.ts";
import {
  CapturingTransport,
  FetchTransport,
  WebhookNotifier,
  type WebhookTransport,
} from "#adapters/notifications/webhook.ts";

export interface ServerOptions {
  testMode: boolean;
  store: "pglite" | "memory" | "postgres";
  /** STORE=postgres: the app role's connection (the schema is migrated by apps/server/migrate.ts). */
  postgres?: PgConnection;
  clockFixed?: string | null;
  /** Overrides the webhook transport (tests); default: captured in test mode, fetch otherwise. */
  webhookTransport?: WebhookTransport;
  /** E8 (ADR-0021): publish the integration feed to Kafka/Redpanda (comma-separated brokers). */
  kafkaBrokers?: string;
  /** E8 (ADR-0021): keep the dispatcher cursor in Redis so a restart resumes where it stopped. */
  redisUrl?: string;
  /** Docker phase (D2): e-mail notifications through SMTP (Mailpit in the compose stack). */
  smtp?: SmtpOptions;
  /** Docker phase (D2): request spans exported as OTLP/HTTP JSON (Jaeger in the compose stack). */
  otlp?: OtlpOptions;
}

/** 0.0.0.0 only on explicit opt-in (container behind a 127.0.0.1-only published port). */
export function bindHost(env: Record<string, string | undefined>): string {
  return env.KATAJAM_BIND_ANY === "true" ? "0.0.0.0" : "127.0.0.1";
}

interface StoreHandle {
  store: EventStore;
  /** Test mode only: empties the log (the events table stays insert-only for rows). */
  clear(): Promise<EventStore>;
  close(): Promise<void>;
}

async function openStore(
  kind: ServerOptions["store"],
  postgres: PgConnection | undefined,
): Promise<StoreHandle> {
  if (kind === "postgres") {
    if (!postgres) throw new Error("STORE=postgres needs KATA_PG_URL");
    const pg = openPostgresEventStore(postgres);
    return {
      store: pg.store,
      clear: async () => {
        // needs the test-only TRUNCATE + sequence UPDATE grants (KATA_PG_ALLOW_TRUNCATE);
        // RESTART IDENTITY would need the sequence's owner, so setval restarts it instead
        await pg.raw(POSTGRES_TEST_RESET);
        return pg.store;
      },
      close: () => pg.close(),
    };
  }
  if (kind === "memory") {
    const handle: StoreHandle = {
      store: new MemoryEventStore(),
      clear: async () => (handle.store = new MemoryEventStore()),
      close: async () => undefined,
    };
    return handle;
  }
  const pg = await openPgliteEventStore();
  return {
    store: pg.store,
    clear: async () => {
      await pg.raw("truncate table events, snapshots restart identity");
      return pg.store;
    },
    close: () => pg.close(),
  };
}

export async function createServer(
  opts: ServerOptions,
): Promise<
  Chassis<User> & { eventStore(): EventStore; keyVault(): KeyVault; close(): Promise<void> }
> {
  const clock = new TestableClock(opts.testMode ? (opts.clockFixed ?? DEFAULT_TEST_CLOCK) : null);
  const handle = await openStore(opts.store, opts.postgres);
  // ADR-0017: the master key lives only in this process; participant_keys holds wrapped keys.
  // Assigned by build() below before the server is returned; a test reset replaces it.
  let currentVault!: KeyVault;
  const build = async (store: EventStore) => {
    currentVault = new KeyVault({ masterKey: randomBytes(32) });
    const next = createUseCases({
      store,
      vault: currentVault,
      clock,
      ids: { next: (prefix) => `${prefix}_${randomBytes(6).toString("hex")}` },
      secrets: { generate: () => randomBytes(32).toString("hex") },
      cover: coverSvg,
      hasher: { sha256Hex: (text) => createHash("sha256").update(text).digest("hex") },
    });
    await next.start();
    return next;
  };
  // the test reset swaps in fresh use cases; the adapters reach them through this delegate
  let current = await build(handle.store);
  const uc = new Proxy({} as UseCases, {
    get: (_target, key) => current[key as keyof UseCases],
  });

  const idempotency = new MemoryIdempotencyStore();
  // test mode captures webhook deliveries instead of sending them (CS3)
  const captured = new CapturingTransport();
  const webhooks = new WebhookNotifier(
    (event) => uc.webhookTargets(event),
    opts.webhookTransport ?? (opts.testMode ? captured : new FetchTransport()),
  );
  // CS5 (I9): the idempotency cache is a projection; pseudonymize it on ParticipantDeleted
  const cachePseudonymizer = {
    async notify(event: Record<string, unknown>) {
      if (event.type !== "dev.katajam.teams.ParticipantDeleted.v1") return;
      const data = event.data as { participantId: string; pseudonym: string };
      await idempotency.pseudonymize(data.participantId, data.pseudonym);
    },
  };
  const external: Notifier[] = [];
  const closers: (() => Promise<unknown>)[] = [];
  if (opts.smtp) external.push(new SmtpNotifier(opts.smtp));
  if (opts.kafkaBrokers) {
    const k = await connectNotifier(opts.kafkaBrokers);
    external.push(k.notifier);
    closers.push(k.close);
  }
  let cursorStore: CursorStore | undefined;
  let redisClient: Redis | undefined;
  if (opts.redisUrl) {
    const redis = new Redis(opts.redisUrl);
    redisClient = redis;
    // one cursor per store kind: a memory log and a PGlite log never share a position
    cursorStore = new RedisCursor(redis, `l18:dispatch:cursor:${opts.store}`);
    closers.push(async () => redis.quit());
  }
  // a fresh process starts at the head (past events were delivered by the previous one), unless a
  // durable cursor says where the previous one stopped
  const head = (await uc.events(0)).length;
  // a stored cursor past the log head belongs to another (wiped or replaced) log: cap it
  const stored = await cursorStore?.load();
  const dispatcher = new LogDispatcher(
    uc,
    [cachePseudonymizer, new LogNotifier(), webhooks, ...external],
    stored == null ? head : Math.min(stored, head),
    cursorStore,
  );

  const chassis = createChassis<User>({
    kata: "l18-kata-cqrs-event-sourcing",
    architecture: "cqrs-event-sourcing",
    // review C1: a lost webhook delivery is visible, not silent
    metrics: () => [
      "# HELP katajam_webhook_deliveries_lost_total Webhook deliveries not delivered, by reason.",
      "# TYPE katajam_webhook_deliveries_lost_total counter",
      `katajam_webhook_deliveries_lost_total{reason="queue-full"} ${webhooks.dropped}`,
      `katajam_webhook_deliveries_lost_total{reason="gave-up"} ${webhooks.gaveUp}`,
    ],
    consistency: "eventual",
    testMode: opts.testMode,
    clock,
    changeScenarios: appliedChangeScenarios(),
    findActiveUser: (id) => uc.findUser(id),
    idempotency: () => idempotency,
    reset: async () => {
      await dispatcher.dispatch().catch(() => undefined);
      current.close();
      idempotency.clear();
      captured.clear();
      current = await build(await handle.clear());
      await dispatcher.rewind(0);
      // the published seq restarts at 1: the Redis projection of the old log must not survive
      if (redisClient) await resetLeaderboard(redisClient);
    },
    events: (after) => uc.events(after),
    fingerprint: () => uc.fingerprint(),
  });
  if (opts.otlp) closers.push(registerTracing(chassis.app, opts.otlp));
  registerRest(chassis, uc);
  if (opts.testMode)
    chassis.app.get("/__test__/webhook-deliveries", async () => ({ data: captured.deliveries }));
  chassis.app.addHook("onResponse", async () => {
    // a failed run leaves the cursor before its event; the next dispatch retries it
    await dispatcher.dispatch().catch((e: unknown) => console.error("dispatch failed", e));
  });
  return {
    ...chassis,
    /** The event store currently behind the use cases (a test reset swaps it). */
    eventStore: () => handle.store,
    /** The `participant_keys` table currently behind the use cases (a test reset swaps it). */
    keyVault: () => currentVault,
    close: async () => {
      await chassis.app.close();
      for (const close of closers) await close();
      current.close();
      await handle.close();
    },
  };
}

if (import.meta.main) {
  const port = Number(process.env.KATAJAM_PORT ?? 21800);
  const testMode = process.env.KATAJAM_TEST_MODE === "true";
  const store =
    process.env.STORE === "memory"
      ? "memory"
      : process.env.STORE === "postgres"
        ? "postgres"
        : "pglite";
  const postgres = connectionFromEnv(process.env, "KATA_PG") ?? undefined;
  const smtp = smtpFromEnv(process.env) ?? undefined;
  const otlp = otlpFromEnv(process.env) ?? undefined;
  const server = await createServer({
    testMode,
    store,
    ...(postgres ? { postgres } : {}),
    ...(smtp ? { smtp } : {}),
    ...(otlp ? { otlp } : {}),
    clockFixed: process.env.KATAJAM_CLOCK_FIXED ?? null,
    kafkaBrokers: process.env.KATA_KAFKA_BROKERS,
    redisUrl: process.env.KATA_REDIS_URL,
  });
  const host = bindHost(process.env);
  await server.listen(port, host);
  // As PID 1 in a container Node has no default SIGTERM action: without this, `docker stop`
  // waits its 10 s grace and kills the process mid-request, with the pool still open.
  for (const signal of ["SIGTERM", "SIGINT"] as const) {
    process.once(signal, () => {
      void server.close().then(
        () => process.exit(0),
        () => process.exit(1),
      );
    });
  }
  console.log(
    `l18 cqrs-es server on http://${host}:${port} (store: ${store}, test mode: ${testMode})`,
  );
}
