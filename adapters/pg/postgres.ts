// PostgreSQL 17 wiring of the SQL EventStore (docker-phase D1, ADR-0001). The schema is applied by
// the owner role (`migratePostgres`); the server connects as an app role that may only SELECT and
// INSERT events, so the insert-only rule holds twice: grants first, the trigger second.
// One server process is the only writer of a database, with one append in flight at a time (an
// exclusive command or one ballot group commit, ADR-0023), so the global position never commits
// out of order (see docs/docker-phase.md).
import { readFileSync } from "node:fs";
import { Kysely, PostgresDialect, sql } from "kysely";
import pg from "pg";
import { EVENT_SCHEMA, PgEventStore, type Db } from "./pg-event-store.ts";

export interface PgConnection {
  /** postgres://user@host:port/db (no password in the URL). */
  url: string;
  password?: string;
  /** Pool size (default 10). */
  max?: number;
}

const ROLE = /^[a-z_][a-z0-9_]{0,62}$/;

/** Reads the password from `<prefix>_PASSWORD_FILE` (compose secret) next to `<prefix>_URL`. */
export function connectionFromEnv(
  env: Record<string, string | undefined>,
  prefix: string,
): PgConnection | null {
  const url = env[`${prefix}_URL`];
  if (!url) return null;
  const file = env[`${prefix}_PASSWORD_FILE`];
  const password = file ? readFileSync(file, "utf8").trim() : env[`${prefix}_PASSWORD`];
  return { url, ...(password ? { password } : {}) };
}

export function postgresDb(c: PgConnection): Kysely<Db> {
  // pg lets the parsed connection string override a separate `password` option, so the password
  // goes into the URL object here (never logged, never in the environment)
  const url = new URL(c.url);
  if (c.password !== undefined) url.password = encodeURIComponent(c.password);
  const pool = new pg.Pool({ connectionString: url.toString(), max: c.max ?? 10 });
  return new Kysely<Db>({ dialect: new PostgresDialect({ pool }) });
}

export interface MigrateOptions {
  /** Login role the server uses; created when missing. */
  appRole: string;
  appPassword: string;
  /**
   * Test mode only: the `/__test__/reset` endpoint empties the log with TRUNCATE. Production
   * stacks leave it false, so the app role cannot remove events in any way.
   */
  allowTruncate: boolean;
}

/** Applies the event schema and the app role's grants. Run as the database owner. */
export async function migratePostgres(owner: Kysely<Db>, o: MigrateOptions): Promise<void> {
  if (!ROLE.test(o.appRole)) throw new Error(`invalid role name: ${o.appRole}`);
  await owner.transaction().execute(async (trx) => {
    for (const stmt of EVENT_SCHEMA) await sql.raw(stmt).execute(trx);
    // the password travels as a bound parameter, never inside the SQL text
    await sql`select set_config('l18.app_password', ${o.appPassword}, true)`.execute(trx);
    await sql`select set_config('l18.app_role', ${o.appRole}, true)`.execute(trx);
    await sql
      .raw(
        `do $$
         declare r text := current_setting('l18.app_role');
                 p text := current_setting('l18.app_password');
         begin
           if not exists (select from pg_roles where rolname = r) then
             execute format('create role %I login password %L', r, p);
           else
             execute format('alter role %I login password %L', r, p);
           end if;
           execute format('revoke all on events, snapshots from public, %I', r);
           execute format('revoke all on sequence events_global_position_seq from public, %I', r);
           execute format('grant select, insert on events to %I', r);
           execute format('grant usage on sequence events_global_position_seq to %I', r);
           execute format('grant select, insert, update, delete on snapshots to %I', r);
         end $$`,
      )
      .execute(trx);
    if (o.allowTruncate) {
      // TRUNCATE for the log, UPDATE on the sequence for setval (POSTGRES_TEST_RESET)
      await sql
        .raw(
          `do $$ begin
             execute format('grant truncate on events, snapshots to %I', current_setting('l18.app_role'));
             execute format('grant update on sequence events_global_position_seq to %I', current_setting('l18.app_role'));
           end $$`,
        )
        .execute(trx);
    }
  });
}

/**
 * Test-mode reset (`/__test__/reset`): empties the log and restarts the global position. Needs the
 * grants that only `allowTruncate` gives; TRUNCATE ... RESTART IDENTITY would need the owner.
 */
export const POSTGRES_TEST_RESET =
  "truncate table events, snapshots; select setval('events_global_position_seq', 1, false)";

/** The server's store on PostgreSQL, connected as the app role (schema already migrated). */
export function openPostgresEventStore(c: PgConnection) {
  const db = postgresDb(c);
  return {
    store: new PgEventStore(db),
    db,
    raw: (statement: string) => sql.raw(statement).execute(db),
    close: () => db.destroy(),
  };
}
