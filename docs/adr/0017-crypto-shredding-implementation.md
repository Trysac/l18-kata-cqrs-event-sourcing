# ADR-0017: Crypto-shredding at the store boundary

- Status: accepted · revisable-por-miguel · confirmed (revisado por agente por delegación de Miguel 2026-12-01)
- Date: 2026-12-01
- Feature: F008 (SPEC §7, CS5, ADR-0006)

## Context
ADR-0006 chose crypto-shredding for CS5: the log is immutable, so personal fields are stored
encrypted and erasure deletes the key. This ADR fixes where the encryption runs, the key table,
the audit event and what readers see after erasure.

## Decision
- `KeyVault` (`adapters/crypto/key-vault.ts`) implements the `PersonalDataVault` port: one random
  AES-256 data key per participant, kept only wrapped (AES-256-GCM, AAD = kid) by a 32-byte master
  key generated at boot. Envelope `{ enc: "v1", kid, iv(12 B), ct, tag(16 B) }`, a fresh iv per
  seal. `rows()` is the `participant_keys` table: `kid`, `participantId`, `wrapped`,
  `erasedAt`; never the master or a data key.
- `personalDataStore(inner, vault)` (application) decorates the EventStore port, under the
  upcaster: fields listed in `PERSONAL_FIELDS` (today `ParticipantRegistered.handle`) are sealed
  on append/appendBatch and opened on every read, append result and subscriber delivery. The raw
  log only holds envelopes; the write index and projector see plaintext, or `[erased]` once the
  key is gone.
- Stream inspection (`GET /streams/{id}`, SPEC §10) reads the sealed log, never opens envelopes:
  a live key is served as its envelope, an erased one as `[erased]` (`redactPersonal`, port
  `isErased`), as ADR-0014 foresaw. Amended after F008 merged, which had served opened values
  (E109).
- Erasure (`DELETE /participants/:id`): one batch with the team leaves, `ParticipantDeleted` and
  the audit event `PersonalDataErased { participantId, erasedBy, fields, at }` (metadata actor);
  then the vault drops the wrapped key (`wrapped = null`, `erasedAt` kept) and the projector
  rebuilds. The pure `eraseParticipantData` emits the audit event, so the pinned
  `deleteParticipant` output is unchanged. No u163 audit schema exists in the repo; this shape is
  an assumption.
- A tampered envelope throws (GCM tag); an unknown kid opens to `[erased]`.

## Consequences
- The master key lives only in process memory: a restart over a persisted (pglite) log reads every
  sealed field as `[erased]`. Persisting the master key (KMS, file outside the repo) is a follow-up.
- The CLI rebuild runs out of process without the master key and sees envelopes (follow-up).
- Alternative rejected: encrypt inside the deciders. It would leak a crypto port into the pure
  domain and make the decider tests key-dependent.

## Review (2026-12-01)
Verdict: **confirm**, revisado por agente por delegación de Miguel 2026-12-01. A fresh-context reviewer read only SPEC, the ADRs and the code.
Notes:
- SPEC §7 names email, handle and display name; the domain only carries `handle`, the one field sealed today.
- `apps/server/main.ts` allocates a `KeyVault` that `build()` replaces right after: dead allocation, follow-up.
