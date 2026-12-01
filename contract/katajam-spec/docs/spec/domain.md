# KataJam domain specification (spec v1.0.0)

KataJam is a platform to run **game jams**. This document is the normative text behind the
contract: `openapi/katajam.openapi.yaml`, `asyncapi/katajam.asyncapi.yaml`, `schemas/` and the
Hurl suite. Where this text and a machine-readable file disagree, the machine-readable file is
the bug: open an issue and fix both in the same release.

Keywords MUST, MUST NOT, SHOULD and MAY follow RFC 2119.

## 1. Bounded contexts

| Context | Responsibility | Type | Publishes |
|---|---|---|---|
| Jams | Create jam, hidden theme, time zone, phases and deadlines, weighted criteria, AI policy | Core | `JamScheduled`, `JamPhaseChanged`, `ThemeRevealed` |
| Teams | Participants, teams, membership, captain | Supporting | `TeamFormed`, `MemberJoined`, `MemberLeft` |
| Submissions | One submission per team, versions, build and source links, AI declaration, lateness | Core | `SubmissionCreated`, `SubmissionRevised`, `SubmissionLocked` |
| Evaluation | Ratings per criterion, judges and community, conflicts of interest, vote threshold | Core | `RatingCast`, `RatingWithdrawn` |
| Results | Weighted ranking with Bayesian adjustment, tie-breaks, immutable publication | Core | `ResultsPublished` |
| Notifications | E-mail and webhooks per event | Generic | — |

Relations: Evaluation is a *customer* of Submissions and Teams (it reads membership to detect
self-rating and conflicts); Results is a *conformist* of Evaluation; Notifications consumes every
event through the published language (`asyncapi/katajam.asyncapi.yaml`).

## 2. Actors and authentication

- `POST /api/v1/auth/demo-token` issues a demo access token for a **role**: `organizer`,
  `participant` or `judge`. Body: `{ "role": …, "handle": … }` (`handle`: `^[a-z0-9][a-z0-9-]{2,31}$`).
  The same `(handle, role)` always maps to the same user id; a handle already used with another
  role is `409 handle-taken`. Handles starting with `deleted-` are reserved for pseudonyms (CS5)
  → `400 validation-failed` (pointer `/handle`).
- Tokens are JWT **ES256** with `kid` in the header and claims `iss = "katajam"`, `sub` (user id),
  `role`, `handle`, `iat`, `exp` (`iat + 3600`). The public key is published at
  `/.well-known/jwks.json`. Keys are generated at start-up and never committed.
- `exp` is checked against the **wall clock** of the process, never against the injectable
  domain clock (§9), so moving the domain clock never invalidates a token.
- Reads (`GET`) are public and **optionally authenticated**: a valid token identifies the caller
  (the owner sees the hidden theme, §3.2); a missing, invalid or expired token on a read is
  treated as anonymous, never as `401`. `GET …/ratings/me` is the only read that requires a token.
- Every write needs `Authorization: Bearer <token>`: missing or invalid token →
  `401 unauthorized` with `WWW-Authenticate: Bearer`; a valid token with the wrong role or
  ownership → `403 forbidden` (or the more specific code of the rule).
- A token whose user was deleted (CS5) is `401 unauthorized`.

## 3. Jams

A jam is created by an organizer, who becomes its **owner**. Only the owner changes it.

| Field | Rule |
|---|---|
| `slug` | `^[a-z0-9][a-z0-9-]{2,63}$`, unique (`409 slug-taken`) |
| `title` | 3–120 characters |
| `theme` | 1–80 characters, hidden (§3.2) |
| `timeZone` | IANA zone name (`America/Lima`, `Europe/Madrid`…); unknown → `400 validation-failed` |
| `maxTeamSize` | 1–10, default 4 |
| `aiPolicy` | `allowed` \| `disclosed` \| `forbidden`, default `disclosed` |
| `graceMinutes` | 0–120, default 30 |
| `minRatings` | 1–50, default 3 |
| `judgeWeight` | 1–10, default 2 |
| `criteria` | 1–8 items `{ key, name, weight }`; `key` `^[a-z][a-z0-9-]{1,31}$` unique; `weight` integer 1–10 |
| `schedule` | `{ startsAt, submissionDeadline, judgingEndsAt }`, RFC 3339 instants, `startsAt < submissionDeadline` and `submissionDeadline + graceMinutes < judgingEndsAt` |

Every instant in a response is UTC with the `Z` suffix and second precision
(`2027-03-05T18:00:00Z`). Requests accept any RFC 3339 offset.

### 3.1 Phases (I1)

`draft → registration → running → submissions_closed → judging → results → archived`

- `POST /api/v1/jams/{slug}/phase-transitions` with `{ "to": <phase> }` moves the jam **only to
  the next phase**; any other target is `409 invalid-phase-transition`. Only the owner may do it.
- Scheduled transitions happen on their own, driven by the domain clock:
  - `registration → running` at `startsAt`;
  - `running → submissions_closed` as soon as the clock is **past** `submissionDeadline + graceMinutes`
    (the last instant of the grace period still accepts submissions);
  - `judging → results` at `judgingEndsAt` (results are published at that instant).
  `draft → registration`, `submissions_closed → judging` and `results → archived` are manual only.
  The owner MAY advance a scheduled transition early; the schedule itself does not change.
- Implementations MAY evaluate scheduled transitions lazily (at read or write time) as long as
  every observable read is consistent with the clock.

### 3.2 Hidden theme (I2)

`theme` is `null` in every read **by anyone other than the owner** while the phase is `draft` or
`registration`. From `running` on it is visible to everyone. `ThemeRevealed` is published when the
jam enters `running`.

## 4. Teams (I3)

- `POST /api/v1/jams/{slug}/teams` `{ "name" }` by a participant creates a team; the creator is
  its **captain** and first member. Team names are unique per jam (`409 team-name-taken`).
- `POST /api/v1/teams/{id}/members` `{ "participantId" }` adds a participant. Allowed for the
  participant themself or for the captain. Unknown participant → `404 not-found`.
- `DELETE /api/v1/teams/{id}/members/{participantId}` removes a member (the member themself or
  the captain) → `204`. When the captain leaves, the earliest remaining member becomes captain;
  when the last member leaves, `captainId` is `null` and the team stays.
- A participant belongs to **at most one team per jam** → `409 already-in-team`.
- A team has at most `maxTeamSize` members → `409 team-full`.
- Creating teams and joining or leaving them is allowed only in `registration` or `running` →
  otherwise `409 team-registration-closed`.
- Only users with role `participant` can be members (`403 forbidden` for others).

## 5. Submissions (I4, I5)

- `PUT /api/v1/jams/{slug}/teams/{id}/submission` creates (`201` + `Location`) or revises
  (`200`) **the** submission of a team. Only team members may do it (`403 not-team-member`).
- Body: `title` (3–120), `description` (≤ 2000, optional), `buildUrl` and `sourceUrl` (absolute
  `https` URLs), `aiDeclaration` `{ used: boolean, tools: string[] (≤ 10, 1–40 chars), notes? }`.
- `version` starts at 1 and increases by 1 on every revision.
- Before `running` → `409 submissions-not-open`.
- Up to `submissionDeadline` (inclusive) the submission is on time. After it and up to
  `submissionDeadline + graceMinutes` (inclusive) it is accepted with `late: true`. After that →
  `409 submission-locked` (the jam is then in `submissions_closed` or later).
- `late` reflects the latest accepted version.
- `status` is `open` while the jam is `running`, `locked` afterwards. `SubmissionLocked` is
  published for every submission when the jam leaves `running`.
- AI policy (I5): with `aiPolicy = disclosed`, `aiDeclaration` is required →
  `422 ai-declaration-required`; with `aiPolicy = forbidden`, a declaration with `used: true` or a
  non-empty `tools` → `422 ai-policy-violation`; with `allowed` it is optional. A missing
  declaration is stored as `{ "used": false, "tools": [] }`.
- `coverSvg` (read only) is a deterministic SVG derived from the SHA-256 of the title
  (`reference/src/cover.ts` is the reference algorithm). Implementations MAY omit it (`null`).

## 6. Evaluation (I6)

- `PUT /api/v1/submissions/{id}/ratings/me` `{ "scores": { <criterionKey>: 1..5 } }` casts
  (`201`) or replaces (`200`) the caller's rating. **One rating per (rater, submission).**
- Raters are `participant` (community, weight 1) or `judge` (weight `judgeWeight`). An organizer
  → `403 forbidden`.
- Only while the jam is in `judging` → otherwise `409 rating-closed`.
- Anyone who **is or ever was** a member of the submitting team in that jam (including members
  who left during `registration` or `running`) → `403 self-rating-forbidden`.
- A rater with a declared conflict on that submission → `403 conflict-of-interest`.
- Scores are integers 1–5 (`400 validation-failed`). `scores` MUST contain exactly the jam's
  criteria keys → `422 criteria-mismatch`.
- `DELETE /api/v1/submissions/{id}/ratings/me` withdraws it → `204`. The role and phase rules
  are checked first (`403`, `409 rating-closed`); then a missing rating → `404 not-found`.
- `POST /api/v1/conflicts` `{ "submissionId", "reason"? }` declares a conflict of interest
  (participant or judge, before `results`) → `201`. Declaring it again → `409 conflict-already-declared`.
  If the declarer had already rated that submission, the rating is withdrawn (`RatingWithdrawn`).

## 7. Results (I7, I8)

For a jam with criteria weights `w_c`:

1. Rating value: `value_r = Σ_c w_c · s_rc / Σ_c w_c`.
2. Rater weight `u_r`: `judgeWeight` for judges, `1` for participants.
3. Per submission: `v = Σ u_r` (weighted votes), `R = Σ u_r · value_r / v`,
   `ratingsCount` = number of ratings; per criterion `mean_c = Σ u_r · s_rc / v`.
4. A submission is **ranked** when `ratingsCount ≥ minRatings`, otherwise **unranked**.
5. `C` = arithmetic mean of the **unrounded** `R` over ranked submissions (0 if there are none);
   `m = 5`. Rounding (rule 8) is applied only to the values written in the response.
6. `score = (v · R + m · C) / (v + m)`.
7. Order of ranked entries: `score` desc; ties (|Δ| < 1e-9) by `ratingsCount` desc, then by the
   submission's `createdAt` asc, then by `id` asc. Ranks are 1..n without gaps. Unranked entries
   follow with `rank: null` and `score: null`, ordered by `ratingsCount` desc, `createdAt` asc,
   `id` asc. A submission without ratings has `weightedVotes: 0`, `rawScore: null` and
   `criteria: {}`.
8. Every decimal in a response is rounded to 4 places, half away from zero (`3.14155 → 3.1416`).

`GET /api/v1/jams/{slug}/leaderboard`:
- before `results`: `{ status: "provisional", entries: [{ submissionId, teamId, teamName, ratingsCount }] }`
  ordered by `ratingsCount` desc, then `createdAt` asc, then `id` asc — **no scores**;
- in `results` or `archived`: `{ status: "final", publishedAt, entries: [...] }` with `rank`,
  `ranked`, `ratingsCount`, `weightedVotes` (`v`), `rawScore` (`R`), `score`, `criteria`.

Published results are **immutable** (I8): they are computed once when the jam enters `results`
and never recalculated (not even by CS5). `publishedAt` is the instant of that transition (the
scheduled `judgingEndsAt` when it happened on its own, even if nobody read the jam until later).
Black-box, I8 is verified as observable stability: every read after publication returns the same
`publishedAt` and values, across time, `archived` and participant deletion (ADR-0009).

## 8. Idempotency (I10)

Every `POST`, `PUT` and `DELETE` of `/api/v1` accepts `Idempotency-Key` (1–128 visible ASCII
characters); the test-mode endpoints ignore it. The key is scoped by caller (`sub`, or
anonymous), method and path, and kept for 24 hours of **wall-clock** time (the domain clock does
not expire keys).
- "Same body" means the same **bytes**: the same JSON with different whitespace or key order is
  a different body (`422`).
- Two concurrent requests with the same key: at most one performs the side effect; the other
  either waits and replays it or fails with `409`; it never performs it a second time.
- Same key, same body → the **stored** status, headers that matter (`Location`) and body are
  returned again, with `Idempotency-Replayed: true`, and no side effect happens.
- Same key, different body → `422 idempotency-mismatch`.
- Responses `5xx` are not stored.

## 9. Operations and test mode

- `GET /healthz` → `200 {"status":"ok"}`; `GET /readyz` → `200 {"status":"ready"}` when ready;
  `GET /metrics` → Prometheus text including `katajam_build_info` and
  `http_server_requests_total`; `GET /api/v1/meta` → kata metadata (`kata`, `architecture`,
  `specVersion`, `changeScenarios`, `consistency`).
- Every response carries `X-Request-Id` (the incoming one if valid, else generated); incoming
  `traceparent` (W3C) is propagated.
- Errors are `application/problem+json` (RFC 9457): `type`
  (`https://katajam.example/problems/<code>`), `title`, `status`, `detail`, `instance`, `code`.
  Validation errors add `errors: [{ pointer, detail }]` (JSON Pointer into the body).
  The catalog is `openapi/problems.yaml`.
- Lists use an opaque cursor: `?limit=1..100` (default 20) `&cursor=…` → `{ data, nextCursor }`
  (`nextCursor` is `null` on the last page). A malformed cursor → `400 invalid-cursor`.
- Reads that may be eventually consistent (L15, L18) send `X-Consistency: eventual` and MUST
  converge within **2 seconds**.

With `KATAJAM_TEST_MODE=true` (and only then) these endpoints exist; otherwise they are `404`:

| Endpoint | Effect |
|---|---|
| `POST /__test__/reset` | `204`; empties all state and sets the clock to `KATAJAM_CLOCK_FIXED` or `2027-03-01T12:00:00Z` |
| `GET /__test__/clock` · `POST /__test__/clock` | read or set the domain clock: `{ "now": <instant> }` or `{ "advance": <ISO 8601 duration> }` → `200 { "now" }` |
| `GET /__test__/events?after=<seq>` | CloudEvents emitted so far, in order: `{ data: [{ seq, event }] }` |
| `GET /__test__/fingerprint` | counts and checksums used to verify a seed load (§ seed/README.md) |
| `GET /__test__/webhook-deliveries` | CS3 deliveries captured instead of sent |

Without test mode the clock is the system clock. In test mode the clock may be set **backwards**
(it is a test control, not time travel of the data); every scheduled transition whose instant is
not later than the clock is applied, possibly several in one read (cascade), in phase order.

### 9.1 Event emission

Every effect publishes its events in the order below, in the same request (or the read that
applies a scheduled change). Event `id`s are unique; in the test-mode log `seq` starts at 1 after
a reset and increases by 1 with no gaps; events of the same `subject` never go back in `seq`.
`time` is the domain-clock instant of the effect; for a scheduled transition it is the scheduled
instant, but never earlier than the previous transition of the same jam.

| Trigger | Events, in order (subject) |
|---|---|
| Jam created | `JamScheduled` (jam) |
| Phase change | `JamPhaseChanged` (jam); entering `running`: then `ThemeRevealed` (jam); leaving `running`: then one `SubmissionLocked` per submission (submission, oldest first); entering `results`: then `ResultsPublished` (jam) |
| Team created | `TeamFormed` (team), then `MemberJoined` of the captain (team) |
| Member added / removed | `MemberJoined` / `MemberLeft` (team) |
| Submission created / revised | `SubmissionCreated` / `SubmissionRevised` (submission) |
| Rating cast or replaced | `RatingCast` with `replaced` (submission) |
| Rating withdrawn | `RatingWithdrawn` reason `withdrawn` (submission) |
| Conflict declared over an existing rating | `RatingWithdrawn` reason `conflict-declared` (submission) |
| Deadline extended (CS4) | `DeadlineExtended` (jam) |
| Participant deleted (CS5) | one `MemberLeft` per removed membership (team), then `ParticipantDeleted` (participant) |

### 9.2 Orderings

| List | Order |
|---|---|
| `GET /api/v1/jams` | newest first: `createdAt` desc, then creation order desc |
| `GET /api/v1/jams/{slug}/submissions` | oldest first: `createdAt` asc, then creation order asc |
| Team `members` | `joinedAt` asc, then join order |
| Leaderboards | §7 |

"Creation order" is the order in which the server accepted the creations; with second-precision
timestamps it is the only stable tie-break a black-box client can rely on.

## 10. Change scenarios

CS1–CS5 (`change-scenarios/`) are applied to every kata after the base suite passes. Each one is
**backward compatible**: the 46 base scenarios keep passing after it.

The GraphQL SDL (`graphql/katajam.graphql`) describes the **base** read model and voting
mutations only; the CS fields are REST-only in v1 and no scenario exercises GraphQL (it is an
adapter that L13 may offer).

Pinning: a kata pins the exact spec release it was measured against in `kata.config.json`
(`spec-vX.Y.Z`); `katajam.impl.yaml` `conformsTo` states the compatible range (`1.x`). The panel
reports the exact version from `kata-metrics.json` (`kata.specVersion`).

## 11. Out of scope in v1

Invitations by e-mail (the captain adds members directly), real e-mail delivery, rate limiting
(`429 rate-limited` is reserved in the catalog but not tested), multi-tenancy.
