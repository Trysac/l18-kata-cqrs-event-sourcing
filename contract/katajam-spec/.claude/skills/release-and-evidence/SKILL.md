---
name: release-and-evidence
description: Prepares and cuts a project release - CHANGELOG generated from Conventional Commits, dated CI evidence collected into evidence/ (eval summary, load report, Lighthouse, CycloneDX SBOM), README key metrics and portfolio.yaml evidence and proofs regenerated from that evidence (never hand-typed numbers), manifest validated with the portfolio-hub validator, and the tag created through the release workflow. Use when asked to release, tag, publish a version, ship 1.0, refresh the published metrics, or update portfolio.yaml from new evidence.
license: Apache-2.0
metadata:
  author: portfolio-platform
  version: "1.0.0"
---

# Release and evidence

## Activation Contract

Load for "release", "cut/tag vX.Y.Z", "ship", "update the CHANGELOG for the release", "publish
the metrics", "refresh portfolio.yaml from evidence". Not for ordinary commits or eval tuning.

## Hard Rules

- Every number in README, `portfolio.yaml` and `docs/pitch.md` comes from a file in `evidence/`
  written by CI, through `manifest_from_evidence.py`. Never type a figure.
- Evidence enters `evidence/` only through `collect_evidence.py`; offline (replayed) evals are
  never published as measurements.
- Plan-validate-execute: every script runs first without `--write`; the tag and the GitHub
  release are created only by the release workflow, and only after the human says "release it".
- Pushing, tagging and dispatching workflows are publishing actions: ask first, every time.
- `portfolio.yaml` must validate (`make validate-manifest`) before the release is dispatched.

## Decision Gates

| Situation | Action |
|---|---|
| CI evidence not downloaded yet | `gh run download <run-id> -D evidence/local/ci-<run-id>` (eval, security artifacts) |
| eval summary is an offline replay | stop: run the online eval workflow first, or release without metrics claims |
| `make validate-manifest` fails | fix the field it names, re-validate; no release with an invalid manifest |
| version not given | let the workflow compute it from Conventional Commits; show the computed bump first |

## Execution Steps

1. Check: clean tree on `main`, CI green, `git log <last-tag>..HEAD` uses Conventional Commits.
2. CHANGELOG preview: `uvx git-cliff==2.14.2 --unreleased --tag v<X.Y.Z>`; after review, write it
   into `CHANGELOG.md` under `## [X.Y.Z] - <date>` (Keep a Changelog), keeping `[Unreleased]` empty.
3. Evidence: download CI artifacts (gate above), then
   `python3 .claude/skills/release-and-evidence/scripts/collect_evidence.py --from evidence/local/ci-<run-id>`
   (plan), then the same with `--write`. It checks schema version, kind, project, commit = HEAD,
   date, and CycloneDX for the SBOM.
4. Published figures: `python3 .claude/skills/release-and-evidence/scripts/manifest_from_evidence.py`
   (plan: diff of the README metrics block and `portfolio.yaml` `evidence`/`commercial.proofs`),
   then `--write`.
5. Validate-fix-repeat: `make validate-manifest` and `make lint` until both pass.
6. Commit `chore(release): vX.Y.Z` (ask), push (ask), then dispatch:
   `gh workflow run release.yml -f version=X.Y.Z` (ask). Confirm with `gh release view vX.Y.Z`
   that the evidence files and `sbom.cdx.json` are attached.

## Output Contract

Return the version, the CHANGELOG section, the evidence files with commit and date, the diff of
published figures, the validator result, and the release URL (or the step waiting for approval).

## References

- [references/release-checklist.md](references/release-checklist.md): Definition of Done items checked at release.
- `evidence/README.md` and `.github/workflows/release.yml` of the project.
