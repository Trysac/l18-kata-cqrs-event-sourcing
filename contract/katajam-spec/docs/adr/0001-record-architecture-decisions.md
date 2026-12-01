# ADR-0001: Record decisions as MADR files in docs/adr

- Status: accepted
- Date: 2026-11-20
- Deciders: R2-spec principal engineer (agent), revisable by Miguel

## Context and problem statement

The portfolio protocol (§1.2) asks every ambiguity to be resolved autonomously and recorded. The
spec is consumed by five katas built by other conversations; they need the reasons, not only the
result.

## Decision drivers

- Traceability for the katas and for reviewers.
- Same format as the rest of the portfolio (platform template, MADR).

## Considered options

1. MADR files in `docs/adr/NNNN-*.md`.
2. Decisions only in the task log.

## Decision

Option 1. Decisions that change scope or stack carry the mark `revisable-por-miguel`.

## Consequences

- Good: one place to read why the contract looks like it does.
- Bad: ADRs must be kept in sync when a decision is superseded.

## Validation

Every ADR referenced from code or docs exists (checked during the final reviews).
