// Writes random passwords for the docker-phase compose stack into deploy/secrets/ (git-ignored).
// Prints no value. Existing files are kept unless --force.
// The files are 0644 inside a 0700 directory: on Linux the container sees the host mode, and
// PostgreSQL runs as another user than the one who wrote them.
//   node scripts/compose-secrets.mjs [--force]
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";

const dir = join(import.meta.dirname, "..", "deploy", "secrets");
const force = process.argv.includes("--force");
mkdirSync(dir, { recursive: true });
chmodSync(dir, 0o700);
for (const name of ["pg_owner.password", "pg_app.password"]) {
  const file = join(dir, name);
  if (force || !existsSync(file)) writeFileSync(file, randomBytes(36).toString("base64url"));
  chmodSync(file, 0o644);
}
process.stdout.write("compose secrets in deploy/secrets (values not shown)\n");
