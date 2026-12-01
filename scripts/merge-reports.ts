// Merges the unit and conformance JUnit reports that exist into reports/junit-all.xml
// (per app: the base run, one run per applied change scenario and the prod-mode check).
import { existsSync, readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";

const conformance = (app: string) =>
  existsSync(`reports/${app}`)
    ? readdirSync(`reports/${app}`)
        .filter((f) => /^junit-conformance.*\.xml$/.test(f))
        .sort()
        .map((f) => `reports/${app}/${f}`)
    : [];

const inputs = [...["reports/junit-unit.xml"].filter(existsSync), ...conformance("cqrs-es")];
execFileSync(process.execPath, ["scripts/merge-junit.ts", ...inputs, "reports/junit-all.xml"], {
  stdio: "inherit",
});
