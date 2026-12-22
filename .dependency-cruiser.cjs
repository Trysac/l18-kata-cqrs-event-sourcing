// Dependency rules of the event-sourced kata (SPEC.md, ADR-0002). `make ci` runs them over
// packages, adapters, apps and cli; a violation fails the gate.
/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: "deciders-are-pure",
      comment:
        "The deciders run unchanged in the browser replay viewer: no Node modules, npm packages or other layers.",
      severity: "error",
      from: { path: "^packages/domain/src/" },
      to: { pathNot: "^packages/domain/src/" },
    },
    {
      name: "projections-only-domain",
      comment:
        "Projections are pure folds over domain events; they also run in the browser. The only other import allowed is the event-store envelope, type-only (review A10).",
      severity: "error",
      from: { path: "^packages/projections/src/" },
      to: { pathNot: "^packages/(projections|domain|eventstore)/src/" },
    },
    {
      name: "projections-see-the-store-as-types",
      comment:
        "Type-only imports of the event-store envelope are erased before they reach the browser; a value import is not (review A10).",
      severity: "error",
      from: { path: "^packages/projections/src/" },
      to: { path: "^packages/eventstore/src/", dependencyTypesNot: ["type-only"] },
    },
    {
      name: "eventstore-is-generic",
      comment: "The event store knows streams and envelopes, never the KataJam domain.",
      severity: "error",
      from: { path: "^packages/eventstore/src/" },
      to: { path: "^(packages/(domain|projections|application)|adapters|apps|cli)/" },
    },
    {
      name: "application-through-ports",
      comment: "Command and query handlers reach adapters only through ports.",
      severity: "error",
      from: { path: "^packages/application/src/" },
      to: { path: "^(adapters|apps|cli|packages/shared)/" },
    },
    {
      name: "core-is-node-free",
      comment:
        "Domain, event store, projections and application also run in the browser replay viewer (ADR-0018): no Node core modules.",
      severity: "error",
      from: { path: "^packages/(domain|eventstore|projections|application)/src/" },
      to: { dependencyTypes: ["core"] },
    },
    {
      name: "viewer-runs-the-core-only",
      comment:
        "The replay viewer bundles the same deciders, store and projections as the server, nothing else (ADR-0018).",
      severity: "error",
      from: { path: "^apps/replay-viewer/src/" },
      to: {
        pathNot:
          "^(apps/replay-viewer/src|packages/(domain|eventstore|projections|application)/src|contract/katajam-spec/seed/snapshot)/",
      },
    },
    {
      name: "adapters-do-not-know-each-other",
      severity: "error",
      from: { path: "^adapters/([^/]+)/" },
      to: { path: "^adapters/", pathNot: "^adapters/$1/" },
    },
    {
      name: "core-does-not-know-the-apps",
      comment:
        "Contract tests of an adapter may boot the composition root; production code may not.",
      severity: "error",
      from: { path: "^(packages|adapters)/", pathNot: "/test/" },
      to: { path: "^(apps|cli)/" },
    },
    {
      name: "cli-composes-pg-and-the-server",
      comment:
        "The CLI is the second composition root (ADR-0013): of the adapters and apps it uses only the PostgreSQL store and the server's composition (review A10).",
      severity: "error",
      from: { path: "^cli/", pathNot: "/test/" },
      to: { path: "^(adapters|apps)/", pathNot: "^(adapters/pg|apps/server)/" },
    },
    {
      name: "apps-do-not-know-the-cli",
      severity: "error",
      from: { path: "^apps/" },
      to: { path: "^cli/" },
    },
    {
      name: "shared-is-technical",
      severity: "error",
      from: { path: "^packages/shared/" },
      to: { path: "^(packages/(domain|eventstore|projections|application)|adapters|apps|cli)/" },
    },
    { name: "no-circular", severity: "error", from: {}, to: { circular: true } },
    { name: "not-to-unresolvable", severity: "error", from: {}, to: { couldNotResolve: true } },
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    exclude: { path: "(^|/)(contract|reports|coverage|dist)/" },
    tsPreCompilationDeps: true,
    enhancedResolveOptions: {
      extensions: [".ts", ".js", ".json"],
      exportsFields: ["exports"],
      conditionNames: ["import", "require", "node", "default"],
    },
  },
};
