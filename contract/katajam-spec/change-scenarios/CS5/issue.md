# CS5 — Participant deletion (I9)

**As** a participant, **I want** to delete my profile, **so that** my personal data is gone
(GDPR-style erasure) while the jam results stay trustworthy.

## Behaviour

- `DELETE /api/v1/participants/{id}`: only the user themself (`403 forbidden` otherwise);
  organizers cannot delete their profile (they own jams) → 403. → `204`.
- The profile is **pseudonymized**: `handle` becomes `deleted-<first 8 hex of SHA-256(id)>`,
  `deleted: true`. The original handle is freed and may be registered again as a new user.
- Tokens of the deleted user stop working (`401`).
- Memberships in jams still in `registration` or `running` are removed (`MemberLeft`); in later
  phases the membership stays and shows the pseudonym.
- Ratings are **kept anonymously**: they still count, and reads show `raterId: null`.
- Published results are **never recalculated** (I8, I9): the final leaderboard is byte-for-byte
  the same before and after the deletion.
- `dev.katajam.teams.ParticipantDeleted.v1` is published; every projection (read models,
  search indexes, caches) must pseudonymize the participant within the 2 s consistency window.

## Acceptance criteria

- [ ] AC1 Self-deletion, pseudonym, freed handle, token revoked (`cs5-01`).
- [ ] AC2 Ratings survive the deletion and keep counting; team shows the pseudonym (`cs5-02`).
- [ ] AC3 The final leaderboard is unchanged after deleting a rater; deleting someone else or an
      organizer is 403 (`cs5-03`).
