# Seed data (`katajam-seed.v1`)

`snapshot/katajam-seed-v1.ndjson` is the single dataset every kata loads, byte for byte. It is
produced by `generate.ts` with `@faker-js/faker` and seed **2027** and committed; `make ci`
regenerates it and fails if a single byte differs.

| Set | Volume | Notes |
|---|---|---|
| Jams | 3 | `winter-echoes-2027` (results, AI allowed), `tiny-worlds-2027` (judging, AI disclosed), `handmade-spring-2027` (running, AI forbidden) |
| Users | 415 | 400 participants (fictional handles, `@example.test` e-mails), 12 judges (4 guest, 8 staff), 3 organizers |
| Teams | 120 | 40 per jam, 40 of 4 members and 80 of 3: every participant is in exactly one team |
| Submissions | 110 records | 101 accepted (12 late, inside the grace period) + 9 attempts declaring AI in the forbidden jam, which must fail with `422 ai-policy-violation` |
| Ratings | 3,000 records | 2,960 valid + 40 self-vote attempts that must fail with `403 self-rating-forbidden` |

Records are in chronological order; each carries `at` (the loader sets the clock to it) and
stable references (`ref`) instead of server ids. The first line is a `meta` record with the
volumes and the **expected fingerprint**.

## Loading

- **Through the API (any kata, black box):** `node seed/load-via-api.ts --target <url>` resets
  the kata, replays every record (≈ 6,700 requests), checks every expected rejection and compares
  `GET /__test__/fingerprint` with `meta.expectedFingerprint`. Against the reference oracle:
  `make seed-check`.
- **Natively:** a kata may load the snapshot with its own tooling (SQL, event store) for speed,
  but it MUST then return the same fingerprint.

## Fingerprint

`GET /__test__/fingerprint` → `{ counts: { users, jams, teams, members, submissions,
lateSubmissions, aiDeclaredSubmissions, ratings, conflicts }, checksums: { phases,
ratingScoreSum } }`. `phases` is `slug:phase` sorted by slug and joined with commas;
`ratingScoreSum` is the sum of every score of every stored rating, as a decimal string.

Covers are not stored: they are SVGs derived from the SHA-256 of the title
(`reference/src/cover.ts`), so the repository has no binary assets.
