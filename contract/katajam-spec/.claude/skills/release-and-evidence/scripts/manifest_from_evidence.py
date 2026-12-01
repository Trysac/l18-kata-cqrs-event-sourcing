"""Regenerate the published figures from evidence/ (plan-validate-execute, stdlib only).

    manifest_from_evidence.py            # plan: print the diff, change nothing
    manifest_from_evidence.py --write    # execute

Reads every `evidence/*.json` (evidence schema v1 and `sbom.cdx.json`) and rewrites:

- README.md, the table between `<!-- metrics:start -->` and `<!-- metrics:end -->`: one row per
  metric with value, date and source (`evidence/<file>` @ commit);
- portfolio.yaml, the top-level `evidence:` list (`kind`, `source:
  releases/latest/evidence/<file>`, `date`) and `commercial.proofs` (up to 3, from
  `--proof-metric`, default the primary eval metrics present).

Values are copied from the files; `*_rate` metrics in [0, 1] are shown as percentages (the
only transformation). Offline replays are shown as "offline replay, not a measurement" and never
become proofs. Exit 0 ok (or no change), 1 when evidence or markers are missing.
"""

from __future__ import annotations

import argparse
import difflib
import json
import re
import sys
from pathlib import Path
from typing import Any

START, END = "<!-- metrics:start -->", "<!-- metrics:end -->"
DEFAULT_PROOFS = (
    "task_success_rate",
    "latency_p95_ms",
    "cost_usd_per_task",
    "adversarial_pass_rate",
)
KIND_BY_FILE = {"sbom.cdx.json": "sbom"}


def load_evidence(directory: Path) -> list[tuple[str, dict[str, Any]]]:
    items = []
    for path in sorted(directory.glob("*.json")):
        try:
            doc = json.loads(path.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            continue
        if isinstance(doc, dict) and (
            doc.get("schemaVersion") == 1 or doc.get("bomFormat") == "CycloneDX"
        ):
            items.append((path.name, doc))
    return items


def offline(doc: dict[str, Any]) -> bool:
    return "offline" in f"{doc.get('hardware', '')} {doc.get('model', '')}".lower()


def pretty(name: str) -> str:
    text = name.replace("_", " ")
    for unit in (" ms", " usd"):
        text = text.removesuffix(unit)
    return text[:1].upper() + text[1:]


def value_text(metric: dict[str, Any]) -> str:
    value, unit, name = (
        metric.get("value"),
        metric.get("unit", ""),
        metric.get("name", ""),
    )
    if isinstance(value, int | float) and name.endswith("_rate") and 0 <= value <= 1:
        return f"{value * 100:g} %"
    return f"{value:g} {unit}".strip() if isinstance(value, int | float) else str(value)


def readme_table(items: list[tuple[str, dict[str, Any]]]) -> str:
    rows = ["| Metric | Value | Date | Source |", "|---|---|---|---|"]
    for name, doc in items:
        if doc.get("bomFormat"):
            continue
        day, commit = (
            str(doc.get("generatedAt", ""))[:10],
            str(doc.get("commit", ""))[:7],
        )
        for metric in doc.get("metrics") or []:
            shown = (
                "offline replay, not a measurement"
                if offline(doc)
                else value_text(metric)
            )
            rows.append(
                f"| {pretty(metric['name'])} | {shown} | {day} | `evidence/{name}` @ {commit} |"
            )
    if len(rows) == 2:
        rows.append("| Metrics | pending evidence | - | `evidence/` |")
    return "\n".join(rows)


def yaml_quote(text: str) -> str:
    return "'" + text.replace("'", "''") + "'"


def evidence_block(items: list[tuple[str, dict[str, Any]]]) -> list[str]:
    if not items:
        return ["evidence: []"]
    lines = ["evidence:"]
    for name, doc in items:
        kind = KIND_BY_FILE.get(name, doc.get("kind", "other"))
        day = str(
            doc.get("generatedAt") or (doc.get("metadata") or {}).get("timestamp") or ""
        )[:10]
        date_part = (
            f", date: {yaml_quote(day)}"
            if re.match(r"^\d{4}-\d{2}-\d{2}$", day)
            else ""
        )
        lines.append(
            f"  - {{ kind: {kind}, source: releases/latest/evidence/{name}{date_part} }}"
        )
    return lines


def proofs(items: list[tuple[str, dict[str, Any]]], wanted: list[str]) -> list[str]:
    found: list[str] = []
    for metric_name in wanted:
        for name, doc in items:
            if doc.get("bomFormat") or offline(doc):
                continue
            metric = next(
                (m for m in doc.get("metrics") or [] if m.get("name") == metric_name),
                None,
            )
            if metric:
                cases = (doc.get("dataset") or {}).get("cases")
                scope = f" on {cases} cases" if cases else ""
                text = (
                    f"{pretty(metric_name)} {value_text(metric)}{scope} "
                    f"(evidence/{name}, {str(doc.get('generatedAt', ''))[:10]}, {str(doc.get('commit', ''))[:7]})"
                )
                found.append(text[:200])
                break
        if len(found) == 3:
            break
    return found


def replace_top_level(lines: list[str], key: str, new: list[str]) -> list[str]:
    start = next(
        (i for i, line in enumerate(lines) if re.match(rf"^{key}:", line)), None
    )
    if start is None:
        return lines + new
    end = start + 1
    while end < len(lines) and (
        lines[end].startswith((" ", "\t")) or not lines[end].strip()
    ):
        end += 1
    return lines[:start] + new + lines[end:]


def replace_proofs(lines: list[str], items: list[str]) -> list[str]:
    commercial = next(
        (i for i, line in enumerate(lines) if line.startswith("commercial:")), None
    )
    if commercial is None or not items:
        return lines
    start = next(
        (
            i
            for i in range(commercial + 1, len(lines))
            if re.match(r"^  proofs:", lines[i])
        ),
        None,
    )
    if start is None:
        return lines
    end = start + 1
    while end < len(lines) and re.match(r"^    ", lines[end]):
        end += 1
    return (
        lines[:start]
        + ["  proofs:"]
        + [f"    - {yaml_quote(p)}" for p in items]
        + lines[end:]
    )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Regenerate README metrics and portfolio.yaml from evidence/."
    )
    parser.add_argument("--root", type=Path, default=Path.cwd())
    parser.add_argument(
        "--proof-metric",
        action="append",
        help="metric for commercial.proofs (repeatable, max 3)",
    )
    parser.add_argument("--write", action="store_true")
    args = parser.parse_args(argv)
    root = args.root.resolve()
    items = load_evidence(root / "evidence")
    if not items:
        print(
            "ERROR: no evidence/*.json: collect CI evidence first (collect_evidence.py)",
            file=sys.stderr,
        )
        return 1
    readme, manifest = root / "README.md", root / "portfolio.yaml"
    changes: dict[Path, tuple[str, str]] = {}
    if readme.exists():
        old = readme.read_text(encoding="utf-8")
        if START not in old or END not in old:
            print(f"ERROR: {readme} has no {START} ... {END} block", file=sys.stderr)
            return 1
        block = f"{START}\n{readme_table(items)}\n{END}"
        new = re.sub(
            re.escape(START) + r".*?" + re.escape(END),
            lambda _: block,
            old,
            count=1,
            flags=re.DOTALL,
        )
        changes[readme] = (old, new)
    if manifest.exists():
        old = manifest.read_text(encoding="utf-8")
        lines = replace_top_level(old.splitlines(), "evidence", evidence_block(items))
        lines = replace_proofs(
            lines, proofs(items, args.proof_metric or list(DEFAULT_PROOFS))
        )
        changes[manifest] = (old, "\n".join(lines) + "\n")
    changed = False
    for path, (old, new) in changes.items():
        if old == new:
            print(f"{path.name}: unchanged")
            continue
        changed = True
        sys.stdout.writelines(
            difflib.unified_diff(
                old.splitlines(True),
                new.splitlines(True),
                f"a/{path.name}",
                f"b/{path.name}",
            )
        )
        if args.write:
            with path.open("w", encoding="utf-8", newline="\n") as handle:
                handle.write(new)
            print(f"wrote {path.name}")
    if changed and not args.write:
        print("plan only: re-run with --write, then make validate-manifest")
    return 0


if __name__ == "__main__":
    sys.exit(main())
