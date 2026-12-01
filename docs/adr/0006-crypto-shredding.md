# ADR-0006: Crypto-shredding for participant erasure

- Status: accepted
- Date: 2026-12-01
- Deciders: L18 principal engineer (agent)

## Context
I9 / CS5 require deleting a participant's personal data, but events are immutable.

## Decision
Personal fields in event data (email, handle, display name) are stored as AES-256-GCM envelopes
`{enc: "v1", kid, iv, ct, tag}` with one data key per participant in `participant_keys`, itself
wrapped with a master key generated at server boot (never written to the repo; replaceable by a
KMS `wrap/unwrap` port). Erasure deletes the wrapped key and records `erased_at`; decryption then
yields `[erased]`, projections are rebuilt, and an audit event (u163 schema) records who erased
whom and when. Encrypted fields are not searchable; lookups use ids.

## Consequences
- + The log stays append-only and verifiable.
- − Restart without a persisted master key makes all personal fields unreadable; in the demo the
  master key lives in process memory and the store is in memory too, so this is consistent.
