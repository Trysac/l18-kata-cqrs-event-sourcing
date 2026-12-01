# CS3 — New notification channel: HMAC-signed webhook

**As** an organizer, **I want** my jam's events pushed to my own endpoint, **so that** my
community tools (chat bots, stream overlays) react in real time without polling.

## Behaviour

- `POST /api/v1/jams/{slug}/webhooks` (owner only) with `{ url (https), eventTypes[], secret? }`
  → `201` with the subscription; `secret` (≥ 32 characters, generated when absent) is returned
  **only** in this response.
- For every event of that jam whose `type` is listed, the kata POSTs the CloudEvent in structured
  mode to `url` with headers:
  - `Content-Type: application/cloudevents+json`
  - `KataJam-Event-Id: <event id>`
  - `KataJam-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, "<t>.<body>")>` where
    `<t>` is the event `time` in Unix seconds and `<body>` the exact bytes sent.
- Delivery is at least once; receivers deduplicate by `KataJam-Event-Id`. Retries use
  exponential backoff (implementation choice, documented in the kata ADR).
- Header names in captured deliveries are lower-case (`content-type`, `katajam-signature`,
  `katajam-event-id`).
- In test mode deliveries are captured instead of sent and listed by
  `GET /__test__/webhook-deliveries` (`{ data: [{ id, webhookId, url, headers, body, at }] }`).

## Test vector (every kata MUST reproduce it in a unit test)

| Input | Value |
|---|---|
| secret | `whsec-katajam-test-vector-000000000000` |
| t | `1804507200` (2027-03-08T12:00:00Z) |
| body | `{"specversion":"1.0","id":"evt_000001","type":"dev.katajam.jams.JamPhaseChanged.v1"}` |
| signature | `t=1804507200,v1=0369240653e991a968b069ab85937347a239367248c7ffa9060de2eaca644adc` |

## Acceptance criteria

- [ ] AC1 Owner subscribes; others get 403; `http://` URLs and unknown event-type formats are 400 (`cs3-01`).
- [ ] AC2 A phase change produces one delivery per matching subscription with the three headers,
      a body that is the CloudEvent and a signature in the documented format (`cs3-02`).
- [ ] AC3 Events not listed in `eventTypes` and events of other jams are not delivered (`cs3-02`).
- [ ] AC4 The test vector above passes in the kata's unit tests.
