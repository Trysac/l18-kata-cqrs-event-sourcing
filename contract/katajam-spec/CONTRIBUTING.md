# Contributing

## Consuming the spec

Katas pin a `spec-vX.Y.Z` tag and download its tarball; see
[`docs/implementing-a-kata.md`](docs/implementing-a-kata.md).

## Changing the spec

1. Open an issue describing the rule and the scenario that shows it.
2. Change the machine-readable contract first (`schemas/`, `openapi/`, `asyncapi/`), then the
   text (`docs/spec/domain.md`), then the Hurl scenario, then the reference oracle.
3. Every new rule gets a seeded fault in the oracle that the suite must detect
   (`KNOWN_FAULTS`, ADR-0008).
4. `make ci` must be green; the pre-push hook enforces it.
5. Version: breaking a kata that passed before is a major; new scenarios or optional fields are
   a minor. Record it in `CHANGELOG.md`.

## Publishing metrics

Copy a kata's released `kata-metrics.json` into `site/data/katas/<kata-id>.json`. The file must
validate against `metrics/kata-metrics.v1.schema.json`; numbers are never edited by hand.

## Conventions

Code, docs and commits in English; Conventional Commits; no AI attribution lines. Files with
backslashes (regexes, JSON patterns) are edited with an editor, never written through shell
heredocs (devlog E002, E007, E010).
