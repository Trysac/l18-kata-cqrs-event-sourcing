import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["reference/test/**/*.test.ts", "test/**/*.test.ts"],
    maxWorkers: 2,
    reporters: ["default", ["junit", { outputFile: "reports/junit-unit.xml" }]],
    coverage: {
      provider: "v8",
      include: ["reference/src/**/*.ts", "scripts/lib/**/*.ts"],
      exclude: ["reference/src/main.ts"],
      reporter: ["text-summary", "json-summary"],
      reportsDirectory: "coverage",
      thresholds: {
        lines: 80,
        "reference/src/{domain,scoring}.ts": { lines: 90 },
      },
    },
  },
});
