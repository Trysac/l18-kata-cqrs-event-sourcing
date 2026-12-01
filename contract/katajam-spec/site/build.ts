// Static site of the spec (make site -> site/dist): navigable spec, API and event catalogs,
// problem catalog, scenarios, change scenarios, comparison panel and methodology.
// No framework, no network: pages are rendered from the repository files at build time.
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, join } from "node:path";
import { marked } from "marked";
import { parse } from "yaml";
import { createAjv, validate } from "../scripts/lib/schemas.ts";

const root = join(import.meta.dirname, "..");
const dist = join(root, "site", "dist");
const read = (...p: string[]) => readFileSync(join(root, ...p), "utf8").replace(/\r\n/g, "\n");
const esc = (s: unknown) =>
  String(s).replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!,
  );

// Same keys and labels as METRICS in site/assets/site.js (pre-rendered to avoid layout shift).
const METRIC_OPTIONS: [string, string][] = [
  ["runtime.p95Ms", "p95 latency, judging-rush (ms, lower is better)"],
  ["r2.load.rps", "Throughput, judging-rush (requests/s, higher is better)"],
  ["code.loc", "Lines of code"],
  ["r2.structure.dependencyRuleViolations", "Dependency-rule violations"],
  ["r2.quality.mutationScoreCorePct", "Mutation score of the core (%)"],
  ["change.filesTouched", "Files touched by CS1-CS5 (sum)"],
  ["change.linesChanged", "Lines added + deleted by CS1-CS5 (sum)"],
  ["factory.costUsd", "Factory cost to build (USD, API-equivalent)"],
  ["r2.cost.usdPerMonthAt50Rps", "Estimated monthly cost at 50 rps (USD)"],
];

const NAV: [string, string][] = [
  ["index.html", "Overview"],
  ["spec.html", "Domain rules"],
  ["api.html", "REST API"],
  ["events.html", "Events"],
  ["problems.html", "Problems"],
  ["scenarios.html", "Acceptance suite"],
  ["change-scenarios.html", "Change scenarios"],
  ["panel.html", "Comparison panel"],
  ["methodology.html", "Methodology"],
];

function page(file: string, title: string, content: string, description: string): void {
  let body = content;
  // Accessibility (axe, WCAG 2.2 AA): scrollable regions must be focusable, and the checkboxes of
  // Markdown task lists are rendered as text because they are not controls.
  body = body
    .replace(
      /<div class="table-scroll">/g,
      '<div class="table-scroll" tabindex="0" role="region" aria-label="Scrollable table">',
    )
    .replace(/<pre>/g, '<pre tabindex="0">')
    .replace(
      /<input (?:checked="" )?disabled="" type="checkbox">\s?/g,
      '<span aria-hidden="true">☐</span> ',
    );
  const nav = NAV.map(
    ([href, label]) =>
      `<li><a href="${href}"${href === file ? ' aria-current="page"' : ""}>${label}</a></li>`,
  ).join("");
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · KataJam spec</title>
<meta name="description" content="${esc(description)}">
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; base-uri 'none'; form-action 'none'">
<link rel="stylesheet" href="assets/tokens.css">
<link rel="stylesheet" href="assets/site.css">
<link rel="icon" href="data:,">
</head>
<body>
<a class="skip" href="#content">Skip to content</a>
<header class="top"><div class="wrap">
<a class="brand" href="index.html">Kata<span>Jam</span> spec</a>
<nav class="main" aria-label="Main"><ul>${nav}</ul></nav>
<button class="theme" type="button" data-theme-toggle>Toggle theme</button>
</div></header>
<main id="content"><div class="wrap">
${body}
</div></main>
<footer><div class="wrap">KataJam spec v${esc(SPEC_VERSION)} · MIT · synthetic data only ·
<a href="https://github.com/Trysac/r2-katajam-spec">source</a></div></footer>
<script src="assets/site.js" defer></script>
</body>
</html>
`;
  writeFileSync(join(dist, file), html);
}

marked.use({ renderer: { html: ({ text }: { text: string }) => esc(text) } });
const md = (text: string) => marked.parse(text, { async: false }) as string;
// Links between Markdown files become links between pages or to the raw files.
const fixLinks = (html: string) =>
  html
    .replace(/href="(?:\.\.\/)*docs\/spec\/worked-example\.md"/g, 'href="worked-example.html"')
    .replace(/href="worked-example\.md"/g, 'href="worked-example.html"')
    .replace(/href="(CS\d)\/issue\.md"/g, (_m, cs: string) => `href="${cs.toLowerCase()}.html"`)
    .replace(/<table>/g, '<div class="table-scroll"><table>')
    .replace(/<\/table>/g, "</table></div>");

// ---------------------------------------------------------------- data
const SPEC_VERSION = JSON.parse(read("package.json")).version as string;
const openapi = parse(read("openapi", "katajam.openapi.yaml")) as {
  paths: Record<
    string,
    Record<
      string,
      {
        summary: string;
        tags: string[];
        responses: Record<string, unknown>;
        "x-katajam-change-scenario"?: string;
        security?: unknown[];
      }
    >
  >;
};
const asyncapi = parse(read("asyncapi", "katajam.asyncapi.yaml")) as {
  components: {
    messages: Record<
      string,
      { summary: string; "x-cloudevents-type": string; "x-subject": string }
    >;
  };
};
const problems = (
  parse(read("openapi", "problems.yaml")) as {
    problems: { code: string; status: number; title: string; rule: string }[];
  }
).problems;
const hurlDir = join(root, "conformance", "hurl");
const base = readdirSync(hurlDir)
  .filter((f) => f.endsWith(".hurl"))
  .sort();
const csDirs = readdirSync(join(root, "change-scenarios"))
  .filter((d) => /^CS\d$/.test(d))
  .sort();

// ---------------------------------------------------------------- build
rmSync(dist, { recursive: true, force: true });
mkdirSync(join(dist, "assets"), { recursive: true });
mkdirSync(join(dist, "data"), { recursive: true });
for (const f of ["tokens.css", "site.css", "site.js"])
  cpSync(join(root, "site", "assets", f), join(dist, "assets", f));
cpSync(join(root, "site", "assets", "_headers"), join(dist, "_headers"));
for (const dir of ["openapi", "asyncapi", "graphql", "schemas", "metrics", "impl"]) {
  cpSync(join(root, dir), join(dist, "contract", dir), { recursive: true });
}

const ops = Object.entries(openapi.paths).flatMap(([path, item]) =>
  Object.entries(item)
    .filter(([m]) => ["get", "post", "put", "delete"].includes(m))
    .map(([m, op]) => ({ method: m.toUpperCase(), path, ...op })),
);
const csCount = csDirs.reduce(
  (n, d) =>
    n + readdirSync(join(root, "change-scenarios", d)).filter((f) => f.endsWith(".hurl")).length,
  0,
);
const mutationFile = join(root, "reports", "suite-mutation.json");
const mutation = existsSync(mutationFile)
  ? (JSON.parse(readFileSync(mutationFile, "utf8")) as {
      score: number;
      killed: number;
      faults: number;
    })
  : null;

page(
  "index.html",
  "Same domain, five architectures, measured",
  `<section class="hero">
<h1>Same domain, five architectures, measured.</h1>
<p class="lede">KataJam is a game-jam platform specified once and built five times: a layered control, hexagonal + DDD, CQRS + event sourcing, event-driven microservices and two frontends. This site is the shared contract, the black-box acceptance suite and the panel that compares what each architecture cost.</p>
</section>
<div class="grid">
<div class="card"><span class="stat">${ops.length}</span><p>REST operations in the OpenAPI 3.1 contract</p></div>
<div class="card"><span class="stat">${Object.keys(asyncapi.components.messages).length}</span><p>CloudEvents in the AsyncAPI 3.0 published language</p></div>
<div class="card"><span class="stat">${base.length}</span><p>black-box Hurl scenarios, plus ${csCount} for the change scenarios</p></div>
<div class="card"><span class="stat">${mutation ? `${mutation.score} %` : "pending"}</span><p>of ${mutation?.faults ?? "the"} seeded faults detected by the suite (measured)</p></div>
</div>
<h2>What every kata gets</h2>
<div class="table-scroll"><table class="data">
<thead><tr><th scope="col">Artefact</th><th scope="col">Where</th></tr></thead>
<tbody>
<tr><td>Domain rules and invariants I1-I10</td><td><a href="spec.html">Domain rules</a> · <a href="worked-example.html">worked ranking example</a></td></tr>
<tr><td>REST contract (OpenAPI 3.1, JSON Schema 2020-12)</td><td><a href="api.html">REST API</a> · <a href="contract/openapi/katajam.openapi.yaml">katajam.openapi.yaml</a></td></tr>
<tr><td>Events (AsyncAPI 3.0 over CloudEvents 1.0)</td><td><a href="events.html">Events</a> · <a href="contract/asyncapi/katajam.asyncapi.yaml">katajam.asyncapi.yaml</a></td></tr>
<tr><td>GraphQL read model and voting mutations</td><td><a href="contract/graphql/katajam.graphql">katajam.graphql</a></td></tr>
<tr><td>Acceptance suite and change scenarios</td><td><a href="scenarios.html">Acceptance suite</a> · <a href="change-scenarios.html">CS1-CS5</a></td></tr>
<tr><td>Deterministic seed (seed 2027) and load profile</td><td><a href="methodology.html#seed">Methodology</a></td></tr>
<tr><td>Metrics schema <code>kata-metrics.v1</code></td><td><a href="contract/metrics/kata-metrics.v1.schema.json">schema</a> · <a href="panel.html">panel</a></td></tr>
</tbody></table></div>
<p class="note">The figures are valid for this domain, this volume and this runner; the variance is published next to the median. Nothing on this site is typed by hand: every number comes from a measured file.</p>`,
  "Shared contract, acceptance suite and comparison panel of the KataJam architecture katas.",
);

page(
  "spec.html",
  "Domain rules",
  `<article class="prose">${fixLinks(md(read("docs", "spec", "domain.md")))}</article>`,
  "KataJam domain rules and invariants I1-I10.",
);
page(
  "worked-example.html",
  "Worked ranking example",
  `<article class="prose">${fixLinks(md(read("docs", "spec", "worked-example.md")))}</article>`,
  "Step-by-step computation of the KJ-43 final ranking.",
);

page(
  "api.html",
  "REST API",
  `<h1>REST API</h1>
<p class="lede">OpenAPI 3.1 under <code>/api/v1</code>. Errors are RFC 9457 <code>problem+json</code>; lists use an opaque cursor; every effectful operation accepts <code>Idempotency-Key</code>.</p>
<p><a href="contract/openapi/katajam.openapi.yaml">Download katajam.openapi.yaml</a> (all contract files: <a href="files.html">contract files</a>).</p>
<div class="table-scroll"><table class="data">
<thead><tr><th scope="col">Method</th><th scope="col">Path</th><th scope="col">Summary</th><th scope="col">Auth</th><th scope="col">Responses</th></tr></thead>
<tbody>${ops
    .map(
      (o) =>
        `<tr><td class="method">${o.method}</td><td><code>${esc(o.path)}</code></td><td>${esc(o.summary)}${o["x-katajam-change-scenario"] ? ` <span class="badge cs">${o["x-katajam-change-scenario"]}</span>` : ""}${o.tags.includes("test-mode") ? ' <span class="badge">test mode</span>' : ""}</td><td>${o.security?.length ? "Bearer" : "public"}</td><td>${Object.keys(o.responses).join(" ")}</td></tr>`,
    )
    .join("")}</tbody></table></div>`,
  "Every REST operation of the KataJam contract.",
);

page(
  "events.html",
  "Events",
  `<h1>Events</h1>
<p class="lede">CloudEvents 1.0 in structured mode, <code>type = dev.katajam.&lt;context&gt;.&lt;Event&gt;.v1</code>, <code>subject</code> = aggregate id, <code>traceparent</code> extension, ordered per subject.</p>
<p><a href="contract/asyncapi/katajam.asyncapi.yaml">Download katajam.asyncapi.yaml</a> · envelope and payloads in <a href="contract/schemas/events.schema.json">events.schema.json</a>.</p>
<div class="table-scroll"><table class="data">
<thead><tr><th scope="col">Type</th><th scope="col">Subject</th><th scope="col">Meaning</th></tr></thead>
<tbody>${Object.values(asyncapi.components.messages)
    .map(
      (m) =>
        `<tr><td><code>${esc(m["x-cloudevents-type"])}</code></td><td>${esc(m["x-subject"])}</td><td>${esc(m.summary)}</td></tr>`,
    )
    .join("")}</tbody></table></div>`,
  "CloudEvents published by every KataJam kata.",
);

page(
  "problems.html",
  "Problems",
  `<h1>Problem catalog</h1>
<p class="lede"><code>type</code> is <code>https://katajam.example/problems/&lt;code&gt;</code>: a stable identifier on a reserved domain, not a link (ADR-0004). Clients should match on <code>code</code>.</p>
<div class="table-scroll"><table class="data">
<thead><tr><th scope="col">Status</th><th scope="col">Code</th><th scope="col">Title</th><th scope="col">Rule</th></tr></thead>
<tbody>${problems.map((p) => `<tr><td>${p.status}</td><td><code>${esc(p.code)}</code></td><td>${esc(p.title)}</td><td>${esc(p.rule)}</td></tr>`).join("")}</tbody></table></div>`,
  "RFC 9457 problem types of the KataJam API.",
);

const header = (file: string) =>
  read(file.startsWith(root) ? file.slice(root.length + 1) : file)
    .split("\n")[0]!
    .replace(/^#\s*/, "");
page(
  "scenarios.html",
  "Acceptance suite",
  `<h1>Acceptance suite</h1>
<p class="lede">${base.length} black-box scenarios in Hurl, run with <code>hurl --test --jobs 1</code> against <code>BASE_URL</code>. Each one starts from <code>POST /__test__/reset</code> and drives the clock through <code>/__test__/clock</code>.</p>
<pre><code>make conformance-target BASE_URL=http://127.0.0.1:8080</code></pre>
<div class="table-scroll"><table class="data">
<thead><tr><th scope="col">Id</th><th scope="col">Scenario</th></tr></thead>
<tbody>${base
    .map((f) => {
      const h = header(join("conformance", "hurl", f));
      const [id, ...rest] = h.split(" ");
      return `<tr><td><a href="contract-src/conformance/hurl/${f}">${esc(id)}</a></td><td>${esc(rest.join(" "))}</td></tr>`;
    })
    .join("")}</tbody></table></div>`,
  `The ${base.length} black-box acceptance scenarios of KataJam.`,
);
cpSync(join(root, "conformance"), join(dist, "contract-src", "conformance"), { recursive: true });
cpSync(join(root, "change-scenarios"), join(dist, "contract-src", "change-scenarios"), {
  recursive: true,
});

page(
  "change-scenarios.html",
  "Change scenarios",
  `<article class="prose">${fixLinks(md(read("change-scenarios", "README.md")))}</article>`,
  "The five business changes applied to every kata and how their cost is measured.",
);
for (const cs of csDirs) {
  const files = readdirSync(join(root, "change-scenarios", cs)).filter((f) => f.endsWith(".hurl"));
  page(
    `${cs.toLowerCase()}.html`,
    cs,
    `<article class="prose">${fixLinks(md(read("change-scenarios", cs, "issue.md")))}
<h2>Scenarios</h2><ul>${files.map((f) => `<li><a href="contract-src/change-scenarios/${cs}/${f}">${esc(basename(f))}</a> — ${esc(header(join("change-scenarios", cs, f)))}</li>`).join("")}</ul></article>`,
    `Change scenario ${cs} of the KataJam katas.`,
  );
}

// panel data: roster + every published kata-metrics.json in site/data/katas/
const metricsAjv = createAjv();
const roster = JSON.parse(read("site", "data", "roster.json")) as { katas: { id: string }[] };
const metrics: Record<string, unknown> = {};
for (const f of readdirSync(join(root, "site", "data", "katas")).filter((x) =>
  x.endsWith(".json"),
)) {
  const m = JSON.parse(read("site", "data", "katas", f)) as { kata: { id: string } };
  // published metrics must validate before they reach the page (security review L4)
  const errs = validate(metricsAjv, "kata-metrics.v1.schema.json", m);
  if (errs.length)
    throw new Error(`site/data/katas/${f} is not a valid kata-metrics.v1: ${errs.join("; ")}`);
  metrics[m.kata.id] = m;
}
const oracle = JSON.parse(read("metrics", "examples", "reference-oracle.kata-metrics.json"));
// Initial state rendered at build time, identical to what site.js draws with the default filters,
// so the page does not shift when the script runs (Lighthouse CLS).
type KataRow = { id: string; piece: string; label: string; architecture: string };
type KataMetrics = {
  kata: { specVersion: string };
  runtime?: { p95Ms?: number };
  r2: { conformance: { hurlPassed: number; hurlTotal: number; changeScenariosPassed: string[] } };
};
const initialRows = (roster.katas as KataRow[])
  .map((k) => {
    const m = metrics[k.id] as KataMetrics | undefined;
    const status = m
      ? `<span class="badge ok">released ${esc(m.kata.specVersion)}</span>`
      : '<span class="badge">awaiting first release</span>';
    const conf = m
      ? `${esc(m.r2.conformance.hurlPassed)} / ${esc(m.r2.conformance.hurlTotal)}`
      : "—";
    const cs = m ? m.r2.conformance.changeScenariosPassed.join(", ") || "none" : "—";
    return `<tr><th scope="row">${esc(k.label)}</th><td>${esc(k.piece)}</td><td><code>${esc(k.architecture)}</code></td><td>${status}</td><td>${conf}</td><td>${esc(cs)}</td></tr>`;
  })
  .join("");
const anyP95 = Object.values(metrics).some(
  (m) => typeof (m as KataMetrics).runtime?.p95Ms === "number",
);
const initialChart = `<h2 id="chart-title">p95 latency, judging-rush (ms, lower is better)</h2>${anyP95 ? "" : '<p class="muted">No kata has published this metric yet. Bars appear when a kata releases its <code>kata-metrics.json</code>; nothing is typed by hand.</p>'}`;
writeFileSync(
  join(dist, "data", "katas.json"),
  JSON.stringify({ roster: roster.katas, metrics, calibration: oracle }, null, 2),
);

page(
  "panel.html",
  "Comparison panel",
  `<h1>Comparison panel</h1>
<p class="lede">What each architecture cost in the KataJam domain. A bar appears only when a kata publishes its <code>kata-metrics.json</code> in a release.</p>
<div id="panel">
<div class="filters">
<label for="f-kind">Katas<select id="f-kind"><option value="all">All</option><option value="backend">Backends</option><option value="frontend">Frontends</option></select></label>
<label for="f-metric">Metric<select id="f-metric">${METRIC_OPTIONS.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join("")}</select></label>
</div>
<div class="chart" id="chart" aria-live="polite">${initialChart}</div>
<h2>Katas</h2>
<div class="table-scroll"><table class="data">
<thead><tr><th scope="col">Kata</th><th scope="col">Piece</th><th scope="col">Architecture</th><th scope="col">Status</th><th scope="col">Hurl</th><th scope="col">Change scenarios</th></tr></thead>
<tbody id="kata-rows">${initialRows}</tbody></table></div>
</div>
<h2>Calibration: reference oracle</h2>
<p>The in-memory oracle that proves the suite (ADR-0002). It is not a kata and is never compared; its numbers only show that the harness measures.</p>
<div class="table-scroll"><table class="data"><tbody>
<tr><th scope="row">Hurl files passed</th><td>${esc(oracle.r2.conformance.hurlPassed)} / ${esc(oracle.r2.conformance.hurlTotal)}</td></tr>
<tr><th scope="row">Change scenarios passed</th><td>${esc(oracle.r2.conformance.changeScenariosPassed.join(", "))}</td></tr>
<tr><th scope="row">CloudEvents validated</th><td>${esc(oracle.r2.conformance.eventsChecked)} (${esc(oracle.r2.conformance.eventTypesObserved)} types)</td></tr>
<tr><th scope="row">Schemathesis</th><td>${esc(oracle.r2.conformance.schemathesisCases ?? "—")} cases, ${esc(oracle.conformance.schemathesisFailures)} failures</td></tr>
<tr><th scope="row">Race invariant (50 concurrent votes)</th><td>${oracle.conformance.raceInvariantsExact ? "exact" : "not exact"}</td></tr>
<tr><th scope="row">judging-rush smoke (${esc(oracle.r2.load.vus)} VU, ${esc(oracle.r2.load.duration)})</th><td>${esc(oracle.r2.load.rps ?? "—")} rps, p95 ${esc(oracle.runtime.p95Ms ?? "—")} ms, errors ${esc(oracle.runtime.errorRatePct ?? "—")} %</td></tr>
<tr><th scope="row">Line coverage of the oracle</th><td>${esc(oracle.code.coveragePct ?? "—")} %</td></tr>
<tr><th scope="row">Measured on</th><td>${esc(oracle.kata.runner.cpu)}, ${esc(oracle.kata.runner.vcpu)} vCPU, ${esc(oracle.kata.measuredAt)}</td></tr>
</tbody></table></div>
<noscript><p class="note">The chart needs JavaScript; the raw data is <a href="data/katas.json">data/katas.json</a>.</p></noscript>`,
  "Comparison panel of the KataJam architecture katas.",
);

page(
  "methodology.html",
  "Methodology",
  `<article class="prose">${fixLinks(md(read("docs", "spec", "metrics.md")))}
<h2 id="seed">Seed data</h2>${fixLinks(md(read("seed", "README.md")).replace(/<h1>.*?<\/h1>/, ""))}
<h2>Load profile</h2>${fixLinks(md(read("load", "README.md")).replace(/<h1>.*?<\/h1>/, ""))}
<h2>Limitations</h2>
<ul>
<li>One domain, one data volume, one runner class: the results do not generalise to other domains.</li>
<li>Shared runners are noisy: the median of 5 runs is reported together with its spread.</li>
<li>The factory learns between katas; the build order and prompt versions are recorded so the bias is visible.</li>
<li>Monthly cost is an estimate from measured capacity and a fixed public tariff; nothing paid is deployed.</li>
</ul></article>`,
  "How the KataJam katas are measured and compared, and the limits of the comparison.",
);

// index of every downloadable contract file (static hosts do not list directories)
const listing: string[] = [];
const walk = (dir: string, rel: string) => {
  for (const f of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  )) {
    if (f.isDirectory()) walk(join(dir, f.name), `${rel}/${f.name}`);
    else listing.push(`${rel}/${f.name}`);
  }
};
walk(join(dist, "contract"), "contract");
page(
  "files.html",
  "Contract files",
  `<h1>Contract files</h1>
<p class="lede">Every machine-readable file of spec v${esc(SPEC_VERSION)}. Katas pin a release tarball instead of copying these files by hand.</p>
<ul>${listing.map((f) => `<li><a href="${esc(f)}"><code>${esc(f.replace(/^contract\//, ""))}</code></a></li>`).join("")}</ul>`,
  "Downloadable OpenAPI, AsyncAPI, GraphQL and JSON Schema files of the KataJam spec.",
);

console.log(
  `site built: ${readdirSync(dist).filter((f) => f.endsWith(".html")).length} pages in site/dist`,
);
