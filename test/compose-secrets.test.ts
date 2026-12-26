// The compose stack mounts deploy/secrets/*.password as files. On Linux the mount keeps the host's
// owner and mode, and PostgreSQL runs as another user (ADR-0025), so each file must be readable by
// "others" while the directory keeps the other host users out.
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { afterAll, describe, expect, it } from "vitest";

const root = mkdtempSync(join(tmpdir(), "l18-secrets-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const script = join(root, "scripts", "compose-secrets.mjs");
mkdirSync(join(root, "scripts"));
copyFileSync(join(import.meta.dirname, "..", "scripts", "compose-secrets.mjs"), script);
const dir = join(root, "deploy", "secrets");
const run = () => spawnSync(process.execPath, [script], { encoding: "utf8" }).status;
const mode = (path: string) => statSync(path).mode & 0o777;

describe.skipIf(process.platform === "win32")("compose secrets on a POSIX host", () => {
  it("are readable by the container user inside a directory closed to other users", () => {
    expect(run()).toBe(0);
    expect(mode(dir)).toBe(0o700);
    expect(readdirSync(dir).map((f) => mode(join(dir, f)))).toEqual([0o644, 0o644]);
  });

  it("repairs the mode of files written by an earlier version", () => {
    for (const f of readdirSync(dir)) chmodSync(join(dir, f), 0o600);
    expect(run()).toBe(0);
    expect(readdirSync(dir).map((f) => mode(join(dir, f)))).toEqual([0o644, 0o644]);
  });
});
