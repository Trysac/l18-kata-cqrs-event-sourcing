// Mutation testing of the deciders (L18 sheet §7: decider mutation score >= 85 %). `make mutation`
// runs it; it is not part of `make ci` because of its run time. The score is read back by
// `node scripts/kata-metrics.ts` from reports/mutation/mutation.json.
/** @type {import('@stryker-mutator/api/core').PartialStrykerOptions} */
export default {
  testRunner: "vitest",
  // pnpm's isolated node_modules hides the runner from Stryker's plugin glob: name it.
  plugins: ["@stryker-mutator/vitest-runner"],
  // only the decider and projection tests: the score is what the pure unit tests kill; adapter and
  // PGlite suites are slow and do not exercise the deciders directly.
  // `make mutation` sets VITEST_SCOPE=core, which vitest.config.ts reads.
  vitest: { configFile: "vitest.config.ts" },
  mutate: ["packages/domain/src/**/*.ts"],
  // build output and run artefacts are not copied into the sandbox (a demo build can rewrite
  // apps/browser-demo/dist while the sandbox is being copied)
  ignorePatterns: ["apps/replay-viewer/dist", "coverage", "reports", "evidence"],
  coverageAnalysis: "perTest",
  concurrency: 2,
  reporters: ["clear-text", "progress", "json", "html"],
  jsonReporter: { fileName: "reports/mutation/mutation.json" },
  htmlReporter: { fileName: "reports/mutation/mutation.html" },
  tempDirName: ".stryker-tmp",
  cleanTempDir: "always",
  thresholds: { high: 90, low: 85, break: 85 },
  timeoutMS: 10000,
};
