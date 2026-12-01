// Structural checks of the acceptance suite itself: count, naming, traceability to invariants,
// fragments copied verbatim, and every scenario self-contained (starts with a reset).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(import.meta.dirname, "..");
const hurlDir = join(root, "conformance", "hurl");
const base = readdirSync(hurlDir)
  .filter((f) => f.endsWith(".hurl"))
  .sort();
const read = (p: string) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const csFiles = readdirSync(join(root, "change-scenarios"))
  .filter((d) => /^CS\d$/.test(d))
  .flatMap((d) =>
    readdirSync(join(root, "change-scenarios", d))
      .filter((f) => f.endsWith(".hurl"))
      .map((f) => join(root, "change-scenarios", d, f)),
  );

describe("acceptance suite integrity", () => {
  it("has exactly 46 base scenarios numbered 01..46", () => {
    expect(base).toHaveLength(46);
    base.forEach((f, i) => expect(f.startsWith(String(i + 1).padStart(2, "0") + "-")).toBe(true));
  });

  it("every scenario has a KJ id header and starts from a reset", () => {
    for (const f of base) {
      const text = read(join(hurlDir, f));
      expect(text.startsWith(`# KJ-${f.slice(0, 2)} `), f).toBe(true);
      expect(text, f).toContain("POST {{base_url}}/__test__/reset\nHTTP 204");
    }
    for (const f of csFiles)
      expect(read(f), f).toContain("POST {{base_url}}/__test__/reset\nHTTP 204");
  });

  it("every invariant I1-I10 is covered by at least one scenario header", () => {
    const headers = [...base.map((f) => join(hurlDir, f)), ...csFiles]
      .map((f) => read(f).split("\n")[0]!)
      .join("\n");
    for (let i = 1; i <= 10; i++) expect(headers, `I${i}`).toMatch(new RegExp(`\\bI${i}\\b`));
  });

  it("every change scenario has an issue and at least two Hurl files", () => {
    for (let i = 1; i <= 5; i++) {
      const dir = join(root, "change-scenarios", `CS${i}`);
      const names = readdirSync(dir);
      expect(names).toContain("issue.md");
      expect(names.filter((n) => n.endsWith(".hurl")).length).toBeGreaterThanOrEqual(2);
    }
  });

  it("the judging fragment is copied verbatim into the scenarios that use it", () => {
    const frag = read(join(root, "conformance", "fragments", "judging-setup.hurl.txt")).trimEnd();
    const users = [
      ...base
        .filter((f) => /^(3[7-9]|4[0-2]|4[56])-/.test(f))
        .map((f) => [join(hurlDir, f), `kj${f.slice(0, 2)}`] as const),
      [join(root, "change-scenarios", "CS5", "cs5-02-delete-keeps-ratings.hurl"), "cs5x"] as const,
      [join(root, "change-scenarios", "CS5", "cs5-03-delete-after-results.hurl"), "cs5x"] as const,
    ];
    for (const [file, prefix] of users)
      expect(read(file), file).toContain(frag.replaceAll("@P@", prefix));
  });

  it("uses only synthetic hosts and data", () => {
    for (const f of [...base.map((b) => join(hurlDir, b)), ...csFiles]) {
      const urls = [...read(f).matchAll(/https?:\/\/([a-z0-9.-]+)/g)].map((m) => m[1]!);
      for (const host of urls) expect(host, f).toMatch(/\.(example\.test|example)$/);
    }
  });
});
