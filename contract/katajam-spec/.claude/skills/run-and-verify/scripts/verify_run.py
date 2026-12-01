"""Health and telemetry read-back for a running portfolio project (standard library only).

Checks, each reported as PASS/FAIL with the observed detail:

- `platform-network`: docker network `portfolio-platform-observability_default` exists;
- `compose`: every service of `deploy/docker-compose.yml` is running and, when it defines a
  healthcheck, `healthy`;
- `health:<url>`: each `--health` URL answers 2xx;
- `trace`: Tempo has at least one trace whose resource has `project.id=<slug>` (or
  `service.name=<slug>`) in the last `--window` seconds;
- `spend`: the gateway answers `/key/info` for `LLM_GATEWAY_KEY` and reports its spend; with
  `--spend-baseline` the delta since the snapshot is reported.

`--snapshot FILE` only records the current spend (run it before `make demo`). The key is read
from the environment or, when absent, from `.env` in the project root; it is never printed.
Exit 0 when every check passes, 1 otherwise. The JSON report goes to `--out`.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

NETWORK = "portfolio-platform-observability_default"


def env_value(name: str, root: Path) -> str:
    if os.environ.get(name):
        return os.environ[name]
    env_file = root / ".env"
    if env_file.exists():
        for line in env_file.read_text(encoding="utf-8", errors="replace").splitlines():
            match = re.match(rf"^\s*(?:export\s+)?{re.escape(name)}\s*=\s*(.*)$", line)
            if match:
                return match.group(1).strip().strip("'\"")
    return ""


def project_slug(root: Path) -> str:
    manifest = root / "portfolio.yaml"
    if manifest.exists():
        match = re.search(
            r"^id:\s*['\"]?([a-z0-9-]+)['\"]?\s*$",
            manifest.read_text(encoding="utf-8"),
            re.MULTILINE,
        )
        if match:
            return match.group(1)
    return root.name


def http_json(
    url: str, headers: dict[str, str] | None = None, timeout: float = 10
) -> tuple[int, Any]:
    # Only http(s) endpoints of the local stack: urlopen would also accept file:// and others.
    if urllib.parse.urlsplit(url).scheme not in ("http", "https"):
        return 0, f"refused non-http(s) URL {url!r}"
    request = urllib.request.Request(url, headers=headers or {})
    try:
        # Scheme checked above.
        # nosemgrep: python.lang.security.audit.dynamic-urllib-use-detected.dynamic-urllib-use-detected
        with urllib.request.urlopen(request, timeout=timeout) as response:
            body = response.read().decode("utf-8", errors="replace")
            return response.status, json.loads(body) if body.strip().startswith(
                ("{", "[")
            ) else body
    except urllib.error.HTTPError as exc:
        return exc.code, None
    except (urllib.error.URLError, TimeoutError, OSError, json.JSONDecodeError) as exc:
        return 0, str(exc)


def docker(*argv: str) -> subprocess.CompletedProcess[str] | None:
    try:
        return subprocess.run(
            ["docker", *argv], capture_output=True, text=True, timeout=60, check=False
        )
    except (OSError, subprocess.SubprocessError):
        return None


def check_network() -> tuple[bool, str]:
    result = docker("network", "inspect", NETWORK, "--format", "{{.Name}}")
    if result is None:
        return False, "docker not available"
    return result.returncode == 0, NETWORK + (
        " exists" if result.returncode == 0 else " not found: make platform-up"
    )


def check_compose(compose: Path, root: Path) -> tuple[bool, str]:
    if not compose.exists():
        return False, f"{compose} not found"
    env_file = root / ".env" if (root / ".env").exists() else root / ".env.example"
    result = docker(
        "compose",
        "--env-file",
        str(env_file),
        "-f",
        str(compose),
        "ps",
        "--all",
        "--format",
        "json",
    )
    if result is None or result.returncode != 0:
        return (
            False,
            f"docker compose ps failed: {(result.stderr if result else '').strip()[:200]}",
        )
    rows = []
    for line in result.stdout.strip().splitlines():
        parsed = json.loads(line)
        rows.extend(parsed if isinstance(parsed, list) else [parsed])
    if not rows:
        return False, "no containers: run make up"
    bad = [
        f"{r.get('Service')}={r.get('State')}/{r.get('Health') or '-'}"
        for r in rows
        if r.get("State") != "running"
        or (r.get("Health") and r.get("Health") != "healthy")
    ]
    detail = ", ".join(
        f"{r.get('Service')}={r.get('Health') or r.get('State')}" for r in rows
    )
    return not bad, detail if not bad else "not healthy: " + ", ".join(bad)


def check_health(url: str) -> tuple[bool, str]:
    status, _ = http_json(url)
    return 200 <= status < 300, f"HTTP {status}" if status else "unreachable"


def check_trace(tempo: str, slug: str, window: int) -> tuple[bool, str]:
    now = int(time.time())
    query = f'{{ resource.project.id = "{slug}" || resource.service.name = "{slug}" }}'
    params = urllib.parse.urlencode(
        {"q": query, "start": now - window, "end": now + 60, "limit": 20}
    )
    status, body = http_json(f"{tempo.rstrip('/')}/api/search?{params}")
    if status != 200 or not isinstance(body, dict):
        return False, f"Tempo search failed (HTTP {status}): {str(body)[:160]}"
    traces = body.get("traces") or []
    if not traces:
        return False, f"0 traces for project.id={slug} in the last {window} s"
    names = sorted(
        {
            f"{t.get('rootServiceName', '?')}:{t.get('rootTraceName', '?')}"
            for t in traces
        }
    )
    return (
        True,
        f"{len(traces)} trace(s), e.g. {names[:3]}; first id {traces[0].get('traceID')}",
    )


def key_spend(gateway: str, key: str) -> tuple[float | None, str]:
    if not key:
        return None, "LLM_GATEWAY_KEY not set (environment or .env)"
    status, body = http_json(
        f"{gateway.rstrip('/')}/key/info", {"Authorization": f"Bearer {key}"}
    )
    if status != 200 or not isinstance(body, dict):
        return None, f"/key/info answered HTTP {status}"
    info = body.get("info") or {}
    try:
        return float(info.get("spend") or 0.0), f"max_budget={info.get('max_budget')}"
    except (TypeError, ValueError):
        return None, "spend missing in /key/info"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Verify a running portfolio project: health and telemetry."
    )
    parser.add_argument(
        "--root", type=Path, default=Path.cwd(), help="project root (default: cwd)"
    )
    parser.add_argument("--project", help="project slug (default: portfolio.yaml id)")
    parser.add_argument(
        "--compose", type=Path, default=Path("deploy/docker-compose.yml")
    )
    parser.add_argument(
        "--no-compose", action="store_true", help="skip the compose check"
    )
    parser.add_argument(
        "--health", action="append", default=[], help="app health URL (repeatable)"
    )
    parser.add_argument(
        "--tempo", default=os.environ.get("TEMPO_URL", "http://127.0.0.1:3200")
    )
    parser.add_argument(
        "--gateway",
        default=None,
        help="gateway URL (default: LLM_GATEWAY_URL or :4000)",
    )
    parser.add_argument(
        "--window", type=int, default=900, help="trace search window in seconds"
    )
    parser.add_argument(
        "--snapshot", type=Path, help="only record the current spend to this file"
    )
    parser.add_argument(
        "--spend-baseline", type=Path, help="snapshot taken before the demo"
    )
    parser.add_argument(
        "--out", type=Path, default=Path("evidence/local/run-verify.json")
    )
    args = parser.parse_args(argv)

    root = args.root.resolve()
    slug = args.project or project_slug(root)
    gateway = (
        args.gateway or env_value("LLM_GATEWAY_URL", root) or "http://127.0.0.1:4000"
    )
    if (
        "://litellm" in gateway
    ):  # in-network URL from .env; the host reaches the published port
        gateway = "http://127.0.0.1:4000"
    key = env_value("LLM_GATEWAY_KEY", root)

    if args.snapshot:
        spend, detail = key_spend(gateway, key)
        if spend is None:
            print(f"snapshot FAIL: {detail}")
            return 1
        args.snapshot.parent.mkdir(parents=True, exist_ok=True)
        args.snapshot.write_text(
            json.dumps({"spend": spend, "at": int(time.time())}) + "\n",
            encoding="utf-8",
        )
        print(f"snapshot: spend={spend:.6f} USD -> {args.snapshot}")
        return 0

    checks: list[dict[str, Any]] = []

    def record(name: str, result: tuple[bool, str]) -> None:
        checks.append({"check": name, "pass": result[0], "detail": result[1]})

    record("platform-network", check_network())
    if not args.no_compose:
        compose = args.compose if args.compose.is_absolute() else root / args.compose
        record("compose", check_compose(compose, root))
    for url in args.health:
        record(f"health:{url}", check_health(url))
    record("trace", check_trace(args.tempo, slug, args.window))
    spend, detail = key_spend(gateway, key)
    if spend is None:
        record("spend", (False, detail))
    else:
        text = f"spend={spend:.6f} USD, {detail}"
        if args.spend_baseline and args.spend_baseline.exists():
            before = float(
                json.loads(args.spend_baseline.read_text(encoding="utf-8"))["spend"]
            )
            text += f", delta since snapshot={spend - before:.6f} USD"
        record("spend", (True, text))

    width = max(len(c["check"]) for c in checks)
    for c in checks:
        print(
            f"{c['check']:<{width}}  {'PASS' if c['pass'] else 'FAIL'}  {c['detail']}"
        )
    passed = all(c["pass"] for c in checks)
    print(
        f"run-and-verify: {'PASS' if passed else 'FAIL'} ({sum(c['pass'] for c in checks)}/{len(checks)})"
    )
    out = args.out if args.out.is_absolute() else root / args.out
    out.parent.mkdir(parents=True, exist_ok=True)
    report = {
        "project": slug,
        "generatedAt": int(time.time()),
        "pass": passed,
        "checks": checks,
    }
    out.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    return 0 if passed else 1


if __name__ == "__main__":
    sys.exit(main())
