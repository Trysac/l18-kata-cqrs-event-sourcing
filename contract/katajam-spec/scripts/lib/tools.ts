// Resolves project-local tool binaries. Nothing here installs software globally.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..", "..");
export const repoRoot = root;

/** Pinned Hurl release (official GitHub release of Orange-OpenSource/hurl). */
export const HURL_VERSION = "8.1.0";
const HURL_ASSETS: Record<string, { file: string; sha256: string }> = {
  "win32-x64": {
    file: `hurl-${HURL_VERSION}-x86_64-pc-windows-msvc.zip`,
    sha256: "dd4eb70d966f37f872d5df9be3926ea18d97e9a93f216cd0875bf0db447d7798",
  },
};

const hurlDir = join(root, ".tools", "hurl");
const hurlExe = join(hurlDir, process.platform === "win32" ? "hurl.exe" : "hurl");

/**
 * Path to the Hurl binary: `HURL_BIN` if set, else `.tools/hurl/` (installed by `make setup`
 * through `installHurl`), else `hurl` from PATH (Linux containers install it with the OS
 * package manager; see conformance/Dockerfile).
 */
export function hurlBinary(): string {
  if (process.env.HURL_BIN) return process.env.HURL_BIN;
  if (existsSync(hurlExe)) return hurlExe;
  return "hurl";
}

/**
 * Downloads the pinned Hurl release into `.tools/hurl/` and verifies its SHA-256 before
 * unpacking. Replaces the npm package `@orangeopensource/hurl`, whose installer truncates the
 * Windows binary (devlog E001) and depends on a vulnerable `extract-zip` (devlog E005).
 */
export async function installHurl(): Promise<string> {
  if (existsSync(hurlExe)) return hurlExe;
  const asset = HURL_ASSETS[`${process.platform}-${process.arch}`];
  if (!asset) {
    throw new Error(
      `no pinned Hurl asset for ${process.platform}-${process.arch}: install Hurl ${HURL_VERSION} ` +
        "with your package manager or set HURL_BIN",
    );
  }
  const url = `https://github.com/Orange-OpenSource/hurl/releases/download/${HURL_VERSION}/${asset.file}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`download failed: ${res.status} ${url}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  const digest = createHash("sha256").update(bytes).digest("hex");
  if (digest !== asset.sha256) {
    throw new Error(`checksum mismatch for ${asset.file}: expected ${asset.sha256}, got ${digest}`);
  }
  mkdirSync(hurlDir, { recursive: true });
  const archive = join(hurlDir, asset.file);
  writeFileSync(archive, bytes);
  try {
    // Windows ships bsdtar, which reads zip; Git Bash's GNU tar earlier in PATH does not, and it
    // parses "C:" as a remote host (devlog E005). Relative names avoid the colon altogether.
    const tar =
      process.platform === "win32"
        ? join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe")
        : "tar";
    execFileSync(tar, ["-xf", asset.file], { cwd: hurlDir, stdio: "inherit" });
  } finally {
    rmSync(archive);
  }
  if (!existsSync(hurlExe)) throw new Error(`hurl binary not found after unpacking ${asset.file}`);
  return hurlExe;
}

/** Pinned k6 release (official GitHub release of grafana/k6), checksum from its checksums.txt. */
export const K6_VERSION = "2.3.0";
const K6_ASSETS: Record<string, { file: string; dir: string; sha256: string }> = {
  "win32-x64": {
    file: `k6-v${K6_VERSION}-windows-amd64.zip`,
    dir: `k6-v${K6_VERSION}-windows-amd64`,
    sha256: "112276d495e5741c968e2bc09ea6196099c1275bd6db9ee0875d173c7148ce43",
  },
};
const k6Dir = join(root, ".tools", "k6");

export function k6Binary(): string {
  if (process.env.K6_BIN) return process.env.K6_BIN;
  const asset = K6_ASSETS[`${process.platform}-${process.arch}`];
  const local = asset ? join(k6Dir, asset.dir, "k6.exe") : "";
  return local && existsSync(local) ? local : "k6";
}

/** Downloads and verifies the pinned k6 release into `.tools/k6/` (Windows; elsewhere use K6_BIN). */
export async function installK6(): Promise<string> {
  const asset = K6_ASSETS[`${process.platform}-${process.arch}`];
  if (!asset)
    throw new Error(`no pinned k6 asset for ${process.platform}-${process.arch}: set K6_BIN`);
  const exe = join(k6Dir, asset.dir, "k6.exe");
  if (existsSync(exe)) return exe;
  const url = `https://github.com/grafana/k6/releases/download/v${K6_VERSION}/${asset.file}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`download failed: ${res.status} ${url}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  const digest = createHash("sha256").update(bytes).digest("hex");
  if (digest !== asset.sha256) throw new Error(`checksum mismatch for ${asset.file}`);
  mkdirSync(k6Dir, { recursive: true });
  writeFileSync(join(k6Dir, asset.file), bytes);
  try {
    const tar = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe");
    execFileSync(tar, ["-xf", asset.file], { cwd: k6Dir, stdio: "inherit" });
  } finally {
    rmSync(join(k6Dir, asset.file));
  }
  return exe;
}

/** Version printed by a Hurl binary, or null when it cannot run. */
export function hurlVersion(bin = hurlBinary()): string | null {
  try {
    return execFileSync(bin, ["--version"], { encoding: "utf8" }).split("\n")[0]!.trim();
  } catch {
    return null;
  }
}

export function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, "utf8")) as T;
}
