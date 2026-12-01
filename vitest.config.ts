import { defineConfig } from "vitest/config";

const CORE = ["packages/domain/test/**/*.test.ts", "packages/projections/test/**/*.test.ts"];

export default defineConfig({
  test: {
    // VITEST_SCOPE=core (set by `make mutation`) runs only the deciders' and projections' own tests
    include:
      process.env.VITEST_SCOPE === "core"
        ? CORE
        : [
            "packages/**/test/**/*.test.ts",
            "adapters/**/test/**/*.test.ts",
            "apps/**/test/**/*.test.ts",
            "cli/**/test/**/*.test.ts",
            "test/**/*.test.ts",
          ],
    maxWorkers: 2,
    reporters: ["default", ["junit", { outputFile: "reports/junit-unit.xml" }]],
    coverage: {
      provider: "v8",
      include: ["packages/**/src/**/*.ts", "adapters/**/*.ts", "apps/**/*.ts", "cli/**/*.ts"],
      exclude: ["**/test/**", "apps/replay-viewer/**"],
      reporter: ["text-summary", "json-summary"],
      reportsDirectory: "coverage",
      // protocol §9: domain >= 90 %, total >= 80 %; `make ci` fails below either
      thresholds: {
        lines: 80,
        "packages/{domain,eventstore,projections}/src/**": { lines: 90 },
      },
    },
  },
});
