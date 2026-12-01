// Merges JUnit XML reports into one <testsuites> document (used by devlog/ci.jsonl test counts).
//   node scripts/merge-junit.ts in1.xml in2.xml ... out.xml
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const args = process.argv.slice(2);
const out = args.pop();
if (!out || args.length === 0) {
  console.error("usage: merge-junit.ts <in.xml>... <out.xml>");
  process.exit(2);
}
const suites: string[] = [];
for (const file of args) {
  if (!existsSync(file)) {
    console.error(`missing report ${file}`);
    process.exit(1);
  }
  const xml = readFileSync(file, "utf8");
  suites.push(...(xml.match(/<testsuite[\s>][\s\S]*?<\/testsuite>/g) ?? []));
}
writeFileSync(
  out,
  `<?xml version="1.0" encoding="UTF-8"?>\n<testsuites>\n${suites.join("\n")}\n</testsuites>\n`,
);
console.log(`merged ${suites.length} test suites into ${out}`);
