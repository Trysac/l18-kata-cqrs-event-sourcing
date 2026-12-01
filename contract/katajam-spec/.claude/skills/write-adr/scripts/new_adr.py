"""Create the next MADR ADR, keep docs/adr/README.md indexed, and check every ADR (stdlib only).

    new_adr.py --title "Use pgvector for retrieval" [--status proposed] [--deciders "owner"]
               [--date YYYY-MM-DD] [--supersedes 3] [--adr-dir docs/adr]
    new_adr.py --check [--adr-dir docs/adr] [--readme README.md]

Creating renders `<adr-dir>/template.md` when present (the MADR template of the repository
template), else a built-in copy; picks max(number) + 1; with `--supersedes N` sets ADR N's
status to `superseded by ADR-M`. The index table between `<!-- adr-index:start -->` and
`<!-- adr-index:end -->` in `<adr-dir>/README.md` is regenerated from the files every run.

`--check` exits 1 listing problems: bad file names, duplicate numbers, missing or invalid
Status/Date, missing MADR sections, template placeholder text left, a stale index, and a
README that does not link `docs/adr/`.
"""

from __future__ import annotations

import argparse
import re
import sys
from datetime import date
from pathlib import Path

FILE_RE = re.compile(r"^(\d{4})-[a-z0-9]+(?:-[a-z0-9]+)*\.md$")
STATUS_RE = re.compile(r"^- Status:\s*(.+?)\s*$", re.MULTILINE)
DATE_RE = re.compile(r"^- Date:\s*(.+?)\s*$", re.MULTILINE)
TITLE_RE = re.compile(r"^# ADR-(\d{4}):\s*(.+?)\s*$", re.MULTILINE)
VALID_STATUS = re.compile(
    r"^(proposed|accepted|deprecated|rejected|superseded by ADR-\d{4})$"
)
REQUIRED_SECTIONS = (
    "Context and problem statement",
    "Considered options",
    "Decision",
    "Consequences",
)
PLACEHOLDERS = (
    "Title as a short decision statement",
    "Option A",
    "driver 1",
    "- Good: ...",
    "YYYY-MM-DD",
)
START, END = "<!-- adr-index:start -->", "<!-- adr-index:end -->"

BUILTIN_TEMPLATE = """# ADR-NNNN: Title as a short decision statement

- Status: proposed | accepted | superseded by ADR-NNNN
- Date: YYYY-MM-DD
- Deciders: names or roles

## Context and problem statement

What forces the decision; the problem in two or three sentences, with numbers if any.

## Decision drivers

- driver 1
- driver 2

## Considered options

1. Option A
2. Option B

## Decision

Chosen option and why, in terms of the drivers.

## Consequences

- Good: ...
- Bad: ...

## Validation

How we will know the decision holds (test, metric, review date).
"""

INDEX_HEADER = """# Architecture decision records

MADR records of this repository, newest last. Create one with the `write-adr` skill.

"""


def slugify(title: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")
    return slug[:60].rstrip("-") or "decision"


def adr_files(adr_dir: Path) -> list[Path]:
    return sorted(
        p for p in adr_dir.glob("*.md") if p.name not in {"README.md", "template.md"}
    )


def write(path: Path, text: str) -> None:
    with path.open("w", encoding="utf-8", newline="\n") as handle:
        handle.write(text)


def render(
    template: str,
    number: int,
    title: str,
    status: str,
    day: str,
    deciders: str,
    supersedes: int | None,
) -> str:
    text = re.sub(
        r"^# ADR-NNNN:.*$",
        f"# ADR-{number:04d}: {title}",
        template,
        count=1,
        flags=re.MULTILINE,
    )
    text = STATUS_RE.sub(f"- Status: {status}", text, count=1)
    text = DATE_RE.sub(f"- Date: {day}", text, count=1)
    text = re.sub(
        r"^- Deciders:.*$", f"- Deciders: {deciders}", text, count=1, flags=re.MULTILINE
    )
    if supersedes:
        text = text.replace(
            "## Context and problem statement\n\n",
            f"## Context and problem statement\n\nSupersedes ADR-{supersedes:04d}.\n\n",
            1,
        )
    return text


def index_table(adr_dir: Path) -> str:
    rows = ["| ADR | Title | Status | Date |", "|---|---|---|---|"]
    for path in adr_files(adr_dir):
        text = path.read_text(encoding="utf-8")
        title = TITLE_RE.search(text)
        status = STATUS_RE.search(text)
        day = DATE_RE.search(text)
        number = path.name[:4]
        rows.append(
            f"| [ADR-{number}]({path.name}) | {title.group(2) if title else path.stem} | "
            f"{status.group(1) if status else '?'} | {day.group(1) if day else '?'} |"
        )
    return "\n".join(rows)


def expected_index(adr_dir: Path) -> str:
    readme = adr_dir / "README.md"
    block = f"{START}\n{index_table(adr_dir)}\n{END}"
    current = (
        readme.read_text(encoding="utf-8")
        if readme.exists()
        else INDEX_HEADER + f"{START}\n{END}\n"
    )
    if START in current and END in current:
        return re.sub(
            re.escape(START) + r".*?" + re.escape(END),
            lambda _: block,
            current,
            count=1,
            flags=re.DOTALL,
        )
    return current.rstrip("\n") + "\n\n" + block + "\n"


def create(args: argparse.Namespace) -> int:
    adr_dir: Path = args.adr_dir
    adr_dir.mkdir(parents=True, exist_ok=True)
    numbers = [int(p.name[:4]) for p in adr_files(adr_dir) if FILE_RE.match(p.name)]
    number = max(numbers, default=0) + 1
    template_path = adr_dir / "template.md"
    template = (
        template_path.read_text(encoding="utf-8")
        if template_path.exists()
        else BUILTIN_TEMPLATE
    )
    if args.supersedes:
        old = [
            p
            for p in adr_files(adr_dir)
            if p.name.startswith(f"{args.supersedes:04d}-")
        ]
        if not old:
            print(
                f"ERROR: ADR-{args.supersedes:04d} not found in {adr_dir}",
                file=sys.stderr,
            )
            return 1
        old_text = old[0].read_text(encoding="utf-8")
        write(
            old[0],
            STATUS_RE.sub(
                f"- Status: superseded by ADR-{number:04d}", old_text, count=1
            ),
        )
    path = adr_dir / f"{number:04d}-{slugify(args.title)}.md"
    write(
        path,
        render(
            template,
            number,
            args.title,
            args.status,
            args.date,
            args.deciders,
            args.supersedes,
        ),
    )
    write(adr_dir / "README.md", expected_index(adr_dir))
    print(path.as_posix())
    return 0


def check(args: argparse.Namespace) -> int:
    adr_dir: Path = args.adr_dir
    problems: list[str] = []
    seen: dict[str, str] = {}
    for path in adr_files(adr_dir):
        name = path.name
        if not FILE_RE.match(name):
            problems.append(f"{name}: file name must be NNNN-kebab-title.md")
            continue
        if name[:4] in seen:
            problems.append(
                f"{name}: number {name[:4]} already used by {seen[name[:4]]}"
            )
        seen[name[:4]] = name
        text = path.read_text(encoding="utf-8")
        title = TITLE_RE.search(text)
        if not title or title.group(1) != name[:4]:
            problems.append(
                f"{name}: first heading must be '# ADR-{name[:4]}: <decision>'"
            )
        status = STATUS_RE.search(text)
        if not status or not VALID_STATUS.match(status.group(1)):
            problems.append(
                f"{name}: Status must be proposed, accepted, deprecated, rejected or superseded by ADR-NNNN"
            )
        day = DATE_RE.search(text)
        if not day or not re.match(r"^\d{4}-\d{2}(-\d{2})?$", day.group(1)):
            problems.append(f"{name}: Date must be YYYY-MM-DD")
        for section in REQUIRED_SECTIONS:
            if not re.search(rf"^## {re.escape(section)}\s*$", text, re.MULTILINE):
                problems.append(f"{name}: missing section '## {section}'")
        for placeholder in PLACEHOLDERS:
            if placeholder in text:
                problems.append(f"{name}: template placeholder left: {placeholder!r}")
    readme_index = adr_dir / "README.md"
    if not readme_index.exists() or readme_index.read_text(
        encoding="utf-8"
    ) != expected_index(adr_dir):
        problems.append(
            f"{readme_index}: index is missing or stale (run new_adr.py --reindex)"
        )
    if args.readme.exists() and "docs/adr" not in args.readme.read_text(
        encoding="utf-8"
    ):
        problems.append(f"{args.readme}: does not link docs/adr/")
    for problem in problems:
        print(f"PROBLEM {problem}")
    print(
        f"write-adr check: {len(adr_files(adr_dir))} ADR(s), {len(problems)} problem(s)"
    )
    return 1 if problems else 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Create or check MADR ADRs in docs/adr/."
    )
    parser.add_argument("--adr-dir", type=Path, default=Path("docs/adr"))
    parser.add_argument("--readme", type=Path, default=Path("README.md"))
    parser.add_argument("--title", help="the decision as a short statement")
    parser.add_argument("--status", default="proposed")
    parser.add_argument("--deciders", default="project owner")
    parser.add_argument("--date", default=date.today().isoformat())
    parser.add_argument("--supersedes", type=int)
    parser.add_argument(
        "--check", action="store_true", help="validate every ADR and the index"
    )
    parser.add_argument(
        "--reindex", action="store_true", help="only regenerate docs/adr/README.md"
    )
    args = parser.parse_args(argv)
    if args.check:
        return check(args)
    if args.reindex:
        args.adr_dir.mkdir(parents=True, exist_ok=True)
        write(args.adr_dir / "README.md", expected_index(args.adr_dir))
        print((args.adr_dir / "README.md").as_posix())
        return 0
    if not args.title:
        parser.error("--title is required unless --check or --reindex")
    if not VALID_STATUS.match(args.status):
        parser.error(
            "--status must be proposed, accepted, deprecated, rejected or 'superseded by ADR-NNNN'"
        )
    return create(args)


if __name__ == "__main__":
    sys.exit(main())
