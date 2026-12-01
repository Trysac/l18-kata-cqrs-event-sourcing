# Implementing a kata against the KataJam spec (user guide)

Audience: whoever builds one of the R2 katas (L13 and its layered control, L15, L18, L21, L22),
human or agent. Read [`spec/domain.md`](spec/domain.md) first; this guide is the checklist.

## 1. Pin the spec

Every kata pins one spec release in `kata.config.json` and downloads the release tarball in its
own pipeline (no package registry):

```json
{ "spec": "spec-v1.0.0", "tarball": "https://github.com/Trysac/r2-katajam-spec/archive/refs/tags/spec-v1.0.0.tar.gz" }
```

Add `katajam.impl.yaml` at the root of the kata (schema `r2-impl.v1`, example in
[`../impl/examples/katajam.impl.yaml`](../impl/examples/katajam.impl.yaml)).

## 2. Implement the contract

| Must | Where it is defined |
|---|---|
| Every operation of `openapi/katajam.openapi.yaml` without `x-katajam-change-scenario` | OpenAPI |
| Errors as `application/problem+json` with the `type` and `code` of the catalog | `openapi/problems.yaml` |
| Opaque, tamper-proof cursors `{ data, nextCursor }` | domain §9 |
| `Idempotency-Key` on every `POST`/`PUT`/`DELETE` (I10) | domain §8 |
| Demo tokens ES256 + JWKS; `exp` checked against the wall clock | domain §2 |
| `X-Request-Id` on every response; `traceparent` propagated into events | domain §9 |
| Every domain event as a CloudEvent of the AsyncAPI document | `asyncapi/` |
| `GET /api/v1/meta` with your `architecture` and `specVersion` | OpenAPI |
| Test mode (`KATAJAM_TEST_MODE=true`): reset, injectable clock, event log, fingerprint | domain §9 |
| Without test mode every `/__test__/*` route is `404` | `conformance/hurl/prod-mode/` |
| Eventually consistent reads: `X-Consistency: eventual`, converge within 2 s | domain §9 |

The domain clock must be injectable everywhere a rule reads time (phases, late submissions,
results publication). Scheduled phase changes may be lazy (evaluated on read or write) or
driven by a scheduler, as long as every read is consistent with the clock.

## 3. Prove it

```bash
# from the kata, with the kata running on 8080 in test mode
# 8080: the kata in test mode; 8081: the same kata WITHOUT KATAJAM_TEST_MODE (prod-mode check)
node <spec>/scripts/conformance.ts --suite base --target http://127.0.0.1:8080 --prod-target http://127.0.0.1:8081
node <spec>/scripts/conformance.ts --suite cs --target http://127.0.0.1:8080 --skip-prod-mode   # after each CS
node <spec>/scripts/schemathesis.ts --target http://127.0.0.1:8081
node <spec>/seed/load-via-api.ts --target http://127.0.0.1:8080
```

or, once the image is published, `docker run --rm ghcr.io/trysac/katajam-conformance:1 --target http://host.docker.internal:8080`.
Hurl runs one file at a time: scenarios share the clock. After each file the runner validates
every CloudEvent of `GET /__test__/events` (schema, unique ids, per-subject order) and, after
CS3-02, recomputes the HMAC of the webhook deliveries with the published test secret.

Black-box rules that commonly fail first:

1. The theme must be `null` for everyone but the owner before `running` — including in lists.
2. `submissionDeadline + graceMinutes` is still accepted (inclusive); one second later is locked.
3. Results are computed **once** when the jam enters `results` (or at `judgingEndsAt`), with
   `publishedAt` = that instant, even if nobody reads them until days later.
4. Decimals are rounded to 4 places half away from zero; KJ-43 has the exact expected numbers
   ([worked example](spec/worked-example.md)).
5. Idempotent replays return the stored status **and** body, with `Idempotency-Replayed: true`.
6. Former team members (who left before judging) still may not rate their old team (I6).
7. Reads accept an optional token; an invalid token on a read is anonymous, never `401`.
8. Events follow the emission table of domain §9.1 (order, subjects, `time` of scheduled changes).

## 4. Apply the change scenarios

One branch per scenario (`change/cs1` … `change/cs5`), merged after its Hurl files pass and the
46 base scenarios still pass. Fill the measurement block of
[`../change-scenarios/README.md`](../change-scenarios/README.md) in the PR or merge commit.

## 5. Publish metrics

Each release includes a `kata-metrics.json` valid against
[`../metrics/kata-metrics.v1.schema.json`](../metrics/kata-metrics.v1.schema.json), measured as
described in [`spec/metrics.md`](spec/metrics.md). Unmeasured values are `null` and listed in
`pending`; never typed by hand. Copy the file into `site/data/katas/<kata-id>.json` of this
repository (pull request) to make it appear in the panel.

## 6. Reuse what exists

- `reference/src/scoring.ts` is the reference implementation of I7/I8; port its tests.
- `reference/src/cover.ts` is the reference cover algorithm.
- The CS3 HMAC test vector is in [`../change-scenarios/CS3/issue.md`](../change-scenarios/CS3/issue.md).
- The reference oracle is **not** an architecture to copy: it is one module on purpose.
