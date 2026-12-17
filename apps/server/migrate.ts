// One-shot schema migration for STORE=postgres (docker-phase D1/D2), run as the database owner:
//   KATA_PG_OWNER_URL=postgres://l18@postgres:5432/l18 KATA_PG_OWNER_PASSWORD_FILE=/run/secrets/pg_owner \
//   KATA_PG_APP_ROLE=l18_app KATA_PG_APP_PASSWORD_FILE=/run/secrets/pg_app node apps/server/migrate.ts
// KATA_PG_ALLOW_TRUNCATE=true (test-mode stacks only) lets the app role empty the log for
// /__test__/reset; production stacks leave it unset, so the app role can only SELECT and INSERT.
import { readFileSync } from "node:fs";
import { connectionFromEnv, migratePostgres, postgresDb } from "#adapters/pg/postgres.ts";

const owner = connectionFromEnv(process.env, "KATA_PG_OWNER");
const passwordFile = process.env.KATA_PG_APP_PASSWORD_FILE;
if (!owner || !passwordFile) {
  console.error("migrate: KATA_PG_OWNER_URL and KATA_PG_APP_PASSWORD_FILE are required");
  process.exit(2);
}
const db = postgresDb({ ...owner, max: 1 });
const allowTruncate = process.env.KATA_PG_ALLOW_TRUNCATE === "true";
await migratePostgres(db, {
  appRole: process.env.KATA_PG_APP_ROLE ?? "l18_app",
  appPassword: readFileSync(passwordFile, "utf8").trim(),
  allowTruncate,
});
await db.destroy();
console.log(`migrate: schema and grants applied (truncate for the app role: ${allowTruncate})`);
