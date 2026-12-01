"""Validate CI evidence files and copy them into evidence/ (plan-validate-execute, stdlib only).

    collect_evidence.py --from evidence/local/ci-<run-id>            # plan: validate, list
    collect_evidence.py --from evidence/local/ci-<run-id> --write    # execute: copy

`--from` is a directory of downloaded CI artifacts (`gh run download <run-id> -D <dir>`),
searched recursively for `*.json`. A file is accepted when it is:

- an evidence document (portfolio-hub `evidence.schema.json` v1): `schemaVersion` 1, `kind` in
  eval/load/lighthouse, `project` equal to the manifest id, `commit` equal to `--commit`
  (default `git rev-parse HEAD`), `generatedAt` and a non-empty `metrics` list; or
- a CycloneDX SBOM (`bomFormat: CycloneDX`) named `sbom.cdx.json`.

Offline (replayed) eval summaries are accepted only with `--allow-offline` and stay flagged.
The destination name is the source file name (`eval-summary.json`, `load-report.json`, ...).
Exit 0 when every file is valid (and copied with --write), 1 when any file is rejected.
"""

from __future__ import annotations

import argparse
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

KINDS = {"eval", "load", "lighthouse"}


def manifest_id(root: Path) -> str | None:
    manifest = root / "portfolio.yaml"
    if not manifest.exists():
        return None
    match = re.search(
        r"^id:\s*['\"]?([a-z0-9-]+)['\"]?\s*$",
        manifest.read_text(encoding="utf-8"),
        re.MULTILINE,
    )
    return match.group(1) if match else None


def head_commit(root: Path) -> str:
    try:
        out = subprocess.run(
            ["git", "-C", str(root), "rev-parse", "HEAD"],
            capture_output=True,
            text=True,
            check=False,
        )
    except OSError:
        return ""
    return out.stdout.strip()


def validate(
    path: Path, project: str | None, commit: str, allow_offline: bool
) -> tuple[bool, str]:
    try:
        doc = json.loads(path.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, UnicodeDecodeError) as exc:
        return False, f"not JSON ({exc})"
    if not isinstance(doc, dict):
        return False, "not a JSON object"
    if doc.get("bomFormat") == "CycloneDX":
        if path.name != "sbom.cdx.json":
            return False, "CycloneDX SBOM must be named sbom.cdx.json"
        return True, f"SBOM, {len(doc.get('components') or [])} components"
    problems = []
    if doc.get("schemaVersion") != 1:
        problems.append("schemaVersion != 1")
    if doc.get("kind") not in KINDS:
        problems.append(f"kind {doc.get('kind')!r} not in {sorted(KINDS)}")
    if project and doc.get("project") != project:
        problems.append(f"project {doc.get('project')!r} != {project!r}")
    if commit and doc.get("commit") != commit:
        problems.append(f"commit {str(doc.get('commit'))[:12]} != HEAD {commit[:12]}")
    if not doc.get("generatedAt"):
        problems.append("generatedAt missing")
    if not doc.get("metrics"):
        problems.append("metrics empty")
    offline = "offline" in f"{doc.get('hardware', '')} {doc.get('model', '')}".lower()
    if offline and not allow_offline:
        problems.append(
            "offline replay (measures nothing); use --allow-offline only for wiring checks"
        )
    if problems:
        return False, "; ".join(problems)
    flag = " (OFFLINE, not a measurement)" if offline else ""
    return (
        True,
        f"{doc['kind']}, {len(doc['metrics'])} metrics, {doc['generatedAt']}{flag}",
    )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Validate CI evidence and copy it into evidence/."
    )
    parser.add_argument(
        "--from",
        dest="source",
        type=Path,
        required=True,
        help="downloaded CI artifacts",
    )
    parser.add_argument("--root", type=Path, default=Path.cwd())
    parser.add_argument("--commit", help="expected commit (default: HEAD)")
    parser.add_argument(
        "--project", help="expected project id (default: portfolio.yaml id)"
    )
    parser.add_argument("--allow-offline", action="store_true")
    parser.add_argument("--write", action="store_true", help="copy the validated files")
    args = parser.parse_args(argv)
    root = args.root.resolve()
    project = args.project or manifest_id(root)
    commit = args.commit if args.commit is not None else head_commit(root)
    files = sorted(p for p in args.source.rglob("*.json") if p.is_file())
    if not files:
        print(f"ERROR: no JSON files under {args.source}", file=sys.stderr)
        return 1
    names: dict[str, Path] = {}
    ok = True
    for path in files:
        valid, detail = validate(path, project, commit, args.allow_offline)
        if valid and path.name in names:
            valid, detail = False, f"duplicate name, also {names[path.name]}"
        names.setdefault(path.name, path)
        ok &= valid
        print(
            f"{'OK      ' if valid else 'REJECTED'} {path.as_posix()} -> evidence/{path.name}: {detail}"
        )
    if not ok:
        print("nothing copied: fix or drop the rejected files")
        return 1
    if not args.write:
        print("plan only: re-run with --write to copy")
        return 0
    target = root / "evidence"
    target.mkdir(exist_ok=True)
    for name, path in names.items():
        shutil.copyfile(path, target / name)
        print(f"copied evidence/{name}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
