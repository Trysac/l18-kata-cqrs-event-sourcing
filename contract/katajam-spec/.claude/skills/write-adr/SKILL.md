---
name: write-adr
description: Writes an Architecture Decision Record in MADR format under docs/adr/ with the next free number, a status, context and problem, decision drivers, considered options with their trade-offs, the decision, consequences and validation, and keeps the ADR index linked from the README. Use when a technical decision is made or reversed (a library, a pattern, a data store, a protocol, a trade-off), when the user asks to document or record a decision, or when an ADR must be superseded.
license: Apache-2.0
metadata:
  author: portfolio-platform
  version: "1.0.0"
---

# Write an ADR

## Activation Contract

Load for "write/record/document a decision", "ADR", "why did we choose X", "supersede ADR-N",
or when a change introduces an architectural choice nobody recorded. Not for release notes,
runbooks or user docs.

## Hard Rules

- One decision per ADR; title is the decision as a short statement ("Use pgvector for retrieval").
- At least two real options, each with pros and cons; "do nothing" counts when it is real.
- Numbers in the context or consequences cite a source (`evidence/`, a benchmark, a doc) or are
  labelled as assumptions. Never invent measurements.
- Never renumber or delete an accepted ADR: supersede it.
- Status is `proposed` until the human accepts it; only the human changes it to `accepted`.

## Decision Gates

| Situation | Action |
|---|---|
| new decision | `new_adr.py --title ...` (status `proposed`) |
| reverses an ADR | `new_adr.py --title ... --supersedes N` (marks N `superseded by ADR-M`) |
| drivers or options unclear | ask the human one question before writing |
| decision generalizes something (depersonalization) | context names what was generalized and why |

## Execution Steps

1. Read `docs/adr/` (titles and statuses) and the code or spec the decision touches.
2. Create the file: `python3 .claude/skills/write-adr/scripts/new_adr.py --title "<decision>" [--supersedes N] [--deciders "<role>"]`.
   It picks the next number, renders `docs/adr/template.md` (MADR), and adds the row to
   `docs/adr/README.md` (the index the project README links).
3. Fill every section: context with the forces, drivers, options with trade-offs, decision in
   terms of the drivers, good and bad consequences, validation (test, metric or review date).
4. Validate-fix-repeat: `python3 .claude/skills/write-adr/scripts/new_adr.py --check` until it
   reports no problems (numbering, status, date, sections, placeholder text, index, README link).

## Output Contract

Return the ADR path, its number and status, the options compared in one line each, and the
`--check` result. Remind the human that acceptance is their call.

## References

- [references/madr-guide.md](references/madr-guide.md): section-by-section guidance and an example.
- `docs/adr/template.md` of the project: the MADR template the script renders.
