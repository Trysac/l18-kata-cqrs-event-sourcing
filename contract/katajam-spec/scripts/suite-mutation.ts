// Mutation testing of the acceptance suite: starts the reference oracle once per seeded fault
// (reference/src/server.ts KNOWN_FAULTS) and checks that the Hurl suite fails for every one.
// A fault the suite does not detect ("survived") fails this script.
//   node scripts/suite-mutation.ts [--out reports/suite-mutation.json]
import { spawn } from "node:child_process";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { parseArgs } from "node:util";
import { createOracle, KNOWN_FAULTS, listen } from "../reference/src/server.ts";
import { hurlBinary, repoRoot } from "./lib/tools.ts";

const { values } = parseArgs({
  options: { out: { type: "string", default: "reports/suite-mutation.json" } },
});

const files = [
  ...readdirSync(join(repoRoot, "conformance", "hurl"))
    .filter((f) => f.endsWith(".hurl"))
    .map((f) => join(repoRoot, "conformance", "hurl", f)),
  ...readdirSync(join(repoRoot, "change-scenarios"))
    .filter((d) => /^CS\d$/.test(d))
    .flatMap((d) =>
      readdirSync(join(repoRoot, "change-scenarios", d))
        .filter((f) => f.endsWith(".hurl"))
        .map((f) => join(repoRoot, "change-scenarios", d, f)),
    ),
].sort();

function runHurl(baseUrl: string): Promise<{ failed: string[] }> {
  return new Promise((resolve) => {
    let out = "";
    const child = spawn(
      hurlBinary(),
      [
        "--test",
        "--jobs",
        "1",
        "--no-color",
        "--variable",
        `base_url=${baseUrl}`,
        ...files.map((f) => relative(repoRoot, f)),
      ],
      { cwd: repoRoot, stdio: ["ignore", "pipe", "pipe"] },
    );
    child.stdout.on("data", (d: Buffer) => (out += d.toString()));
    child.stderr.on("data", (d: Buffer) => (out += d.toString()));
    child.on("error", (e) => {
      console.error(`could not run hurl: ${e.message}`);
      process.exit(2);
    });
    child.on("exit", () => {
      const failed = [...out.matchAll(/^Failure (\S+\.hurl)/gm)].map((m) =>
        m[1]!.replace(/\\/g, "/"),
      );
      resolve({ failed: [...new Set(failed)] });
    });
  });
}

const results: { fault: string; detected: boolean; failingScenarios: string[] }[] = [];
for (const fault of KNOWN_FAULTS) {
  const oracle = createOracle({ testMode: true, faults: [fault] });
  await listen(oracle, 29203);
  const { failed } = await runHurl("http://127.0.0.1:29203");
  oracle.server.closeAllConnections();
  await new Promise<void>((r) => oracle.server.close(() => r()));
  results.push({
    fault,
    detected: failed.length > 0,
    failingScenarios: failed.map((f) => f.split("/").pop()!),
  });
  console.log(
    `${failed.length > 0 ? "killed  " : "SURVIVED"} ${fault.padEnd(20)} ${failed.length} scenario(s)`,
  );
}

const killed = results.filter((r) => r.detected).length;
const report = {
  schema: "katajam-suite-mutation.v1",
  scenarios: files.length,
  faults: results.length,
  killed,
  score: Math.round((killed / results.length) * 1000) / 10,
  results,
};
mkdirSync(dirname(join(repoRoot, values.out!)), { recursive: true });
writeFileSync(join(repoRoot, values.out!), JSON.stringify(report, null, 2) + "\n");
console.log(
  `suite mutation score: ${report.score} % (${killed}/${results.length} seeded faults detected)`,
);
process.exit(killed === results.length ? 0 : 1);
