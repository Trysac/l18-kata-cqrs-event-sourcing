// Theme toggle (light / dark) and the comparison panel. No dependencies.
(function () {
  "use strict";
  var root = document.documentElement;
  function stored() {
    try {
      return localStorage.getItem("katajam-theme");
    } catch (e) {
      return null;
    }
  }
  function store(v) {
    try {
      localStorage.setItem("katajam-theme", v);
    } catch (e) {
      /* private mode: the choice lasts for this page only */
    }
  }
  var initial = stored();
  if (initial === "light" || initial === "dark") root.setAttribute("data-theme", initial);
  var button = document.querySelector("[data-theme-toggle]");
  function current() {
    var t = root.getAttribute("data-theme");
    if (t) return t;
    return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
  }
  function label() {
    if (button) button.textContent = current() === "dark" ? "Light theme" : "Dark theme";
  }
  if (button) {
    label();
    button.addEventListener("click", function () {
      var next = current() === "dark" ? "light" : "dark";
      root.setAttribute("data-theme", next);
      store(next);
      label();
    });
  }

  // ------------------------------------------------------------ panel
  var panel = document.getElementById("panel");
  if (!panel) return;
  var METRICS = {
    "runtime.p95Ms": { label: "p95 latency, judging-rush (ms, lower is better)", digits: 1 },
    "r2.load.rps": {
      label: "Throughput, judging-rush (requests/s, higher is better)",
      digits: 0,
    },
    "code.loc": { label: "Lines of code", digits: 0 },
    "r2.structure.dependencyRuleViolations": { label: "Dependency-rule violations", digits: 0 },
    "r2.quality.mutationScoreCorePct": { label: "Mutation score of the core (%)", digits: 1 },
    "change.filesTouched": { label: "Files touched by CS1-CS5 (sum)", digits: 0 },
    "change.linesChanged": { label: "Lines added + deleted by CS1-CS5 (sum)", digits: 0 },
    "factory.costUsd": { label: "Factory cost to build (USD, API-equivalent)", digits: 2 },
    "r2.cost.usdPerMonthAt50Rps": { label: "Estimated monthly cost at 50 rps (USD)", digits: 0 },
  };
  function value(m, key) {
    if (!m) return null;
    if (key === "change.filesTouched" || key === "change.linesChanged") {
      if (!m.r2 || !m.r2.change || m.r2.change.length === 0) return null;
      return m.r2.change.reduce(function (n, c) {
        return n + (key === "change.filesTouched" ? c.filesTouched : c.linesAdded + c.linesDeleted);
      }, 0);
    }
    var v = key.split(".").reduce(function (o, k) {
      return o && typeof o === "object" ? o[k] : null;
    }, m);
    return typeof v === "number" ? v : null;
  }
  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }
  fetch("data/katas.json")
    .then(function (r) {
      return r.json();
    })
    .then(function (data) {
      var kindSel = document.getElementById("f-kind");
      var metricSel = document.getElementById("f-metric");
      // options are pre-rendered at build time (site/build.ts); add them only if absent
      if (metricSel.options.length === 0)
        Object.keys(METRICS).forEach(function (k) {
          var o = document.createElement("option");
          o.value = k;
          o.textContent = METRICS[k].label;
          metricSel.appendChild(o);
        });
      function render() {
        var kind = kindSel.value;
        var key = metricSel.value;
        var rows = data.roster.filter(function (k) {
          return kind === "all" || k.kind === kind;
        });
        var withValue = rows
          .map(function (k) {
            return { k: k, v: value(data.metrics[k.id], key) };
          })
          .filter(function (r) {
            return r.v !== null;
          });
        var chart = document.getElementById("chart");
        var title = '<h2 id="chart-title">' + esc(METRICS[key].label) + "</h2>";
        if (withValue.length === 0) {
          chart.innerHTML =
            title +
            '<p class="muted">No kata has published this metric yet. Bars appear when a kata releases its <code>kata-metrics.json</code>; nothing is typed by hand.</p>';
        } else {
          var max =
            Math.max.apply(
              null,
              withValue.map(function (r) {
                return r.v;
              }),
            ) || 1;
          var h = 34;
          var svg =
            '<svg role="img" aria-labelledby="chart-title" viewBox="0 0 640 ' +
            (withValue.length * h + 8) +
            '">';
          withValue.forEach(function (r, i) {
            var w = Math.max(2, (r.v / max) * 380);
            var y = i * h + 4;
            svg +=
              '<text x="0" y="' +
              (y + 20) +
              '" fill="currentColor" font-size="13">' +
              esc(r.k.label) +
              "</text>" +
              '<rect x="220" y="' +
              (y + 6) +
              '" width="' +
              w.toFixed(1) +
              '" height="20" rx="3" fill="var(--marquee)"></rect>' +
              '<text x="' +
              (226 + w).toFixed(1) +
              '" y="' +
              (y + 21) +
              '" fill="currentColor" font-size="13">' +
              r.v.toFixed(METRICS[key].digits) +
              "</text>";
          });
          chart.innerHTML = title + svg + "</svg>";
        }
        var body = document.getElementById("kata-rows");
        body.innerHTML = rows
          .map(function (k) {
            var m = data.metrics[k.id];
            var status = m
              ? '<span class="badge ok">released ' + esc(m.kata.specVersion) + "</span>"
              : '<span class="badge">awaiting first release</span>';
            var conf = m
              ? esc(m.r2.conformance.hurlPassed) + " / " + esc(m.r2.conformance.hurlTotal)
              : "—";
            var cs = m ? m.r2.conformance.changeScenariosPassed.join(", ") || "none" : "—";
            return (
              '<tr><th scope="row">' +
              esc(k.label) +
              "</th><td>" +
              esc(k.piece) +
              "</td><td><code>" +
              esc(k.architecture) +
              "</code></td><td>" +
              status +
              "</td><td>" +
              conf +
              "</td><td>" +
              esc(cs) +
              "</td></tr>"
            );
          })
          .join("");
      }
      kindSel.addEventListener("change", render);
      metricSel.addEventListener("change", render);
      render();
    })
    .catch(function () {
      document.getElementById("chart").innerHTML =
        '<p class="muted">The panel data could not be loaded.</p>';
    });
})();
