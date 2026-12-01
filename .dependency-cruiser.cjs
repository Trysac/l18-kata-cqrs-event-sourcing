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
      comment: "Projections are pure folds over domain events; they also run in the browser.",
      severity: "error",
      from: { path: "^packages/projections/src/" },
      to: { pathNot: "^packages/(projections|domain)/src/" },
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
      name: "adapters-do-not-know-each-other",
      severity: "error",
      from: { path: "^adapters/([^/]+)/" },
      to: { path: "^adapters/", pathNot: "^adapters/$1/" },
    },
    {
      name: "core-does-not-know-the-apps",
      severity: "error",
      from: { path: "^(packages|adapters)/" },
      to: { path: "^(apps|cli)/" },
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
