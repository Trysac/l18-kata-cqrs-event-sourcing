// Test helper for the docker-phase PostgreSQL runs (D1). Inactive unless KATA_PG_TEST_URL points at
// a throwaway PostgreSQL 17 (owner role; password in KATA_PG_TEST_PASSWORD_FILE), as
// `make docker-phase` starts it. Every open() drops and re-creates the schema, then connects as
// the app role, so the contract suite runs under the production grants.
import { randomBytes } from "node:crypto";
import { sql } from "kysely";
import {
  connectionFromEnv,
  migratePostgres,
  openPostgresEventStore,
  postgresDb,
  type PgConnection,
} from "#adapters/pg/postgres.ts";

export const TEST_APP_ROLE = "l18_test_app";

export function postgresTestConfig(): PgConnection | null {
  return connectionFromEnv(process.env, "KATA_PG_TEST");
}

/** Fresh schema; returns the app role's connection and a closer for the owner pool. */
export async function resetPostgres(opts: { allowTruncate?: boolean } = {}) {
  const owner = postgresTestConfig();
  if (!owner) throw new Error("KATA_PG_TEST_URL is not set");
  const db = postgresDb({ ...owner, max: 2 });
  await sql.raw("drop table if exists events, snapshots cascade").execute(db);
  const appPassword = randomBytes(18).toString("base64url");
  await migratePostgres(db, {
    appRole: TEST_APP_ROLE,
    appPassword,
    allowTruncate: opts.allowTruncate ?? false,
  });
  const url = new URL(owner.url);
  url.username = TEST_APP_ROLE;
  url.password = "";
  return { owner: db, app: { url: url.toString(), password: appPassword } satisfies PgConnection };
}

export async function openPostgresTestStore() {
  const { owner, app } = await resetPostgres();
  await owner.destroy();
  return openPostgresEventStore(app);
}
