# KJ-17 I1: scheduled deadlines advance the jam on their own (injected clock)
POST {{base_url}}/__test__/reset
HTTP 204

POST {{base_url}}/api/v1/auth/demo-token
{"role": "organizer", "handle": "kj17-olga"}
HTTP 200
[Captures]
org: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/jams
Authorization: Bearer {{org}}
{"slug": "kj17-jam", "title": "Scheduled", "theme": "x", "timeZone": "UTC", "graceMinutes": 30, "criteria": [{"key": "fun", "name": "Fun", "weight": 1}], "schedule": {"startsAt": "2027-03-02T12:00:00Z", "submissionDeadline": "2027-03-04T12:00:00Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 201

# draft never advances on its own
POST {{base_url}}/__test__/clock
{"now": "2027-03-02T12:00:00Z"}
HTTP 200

GET {{base_url}}/api/v1/jams/kj17-jam
[Options]
retry: 10
retry-interval: 200
HTTP 200
[Asserts]
jsonpath "$.phase" == "draft"

POST {{base_url}}/__test__/clock
{"now": "2027-03-01T13:00:00Z"}
HTTP 200

POST {{base_url}}/api/v1/jams/kj17-jam/phase-transitions
Authorization: Bearer {{org}}
{"to": "registration"}
HTTP 200

# just before startsAt
POST {{base_url}}/__test__/clock
{"now": "2027-03-02T11:59:59Z"}
HTTP 200

GET {{base_url}}/api/v1/jams/kj17-jam
[Options]
retry: 10
retry-interval: 200
HTTP 200
[Asserts]
jsonpath "$.phase" == "registration"

# at startsAt: running
POST {{base_url}}/__test__/clock
{"now": "2027-03-02T12:00:00Z"}
HTTP 200

GET {{base_url}}/api/v1/jams/kj17-jam
[Options]
retry: 10
retry-interval: 200
HTTP 200
[Asserts]
jsonpath "$.phase" == "running"

# at deadline + grace: still running (inclusive)
POST {{base_url}}/__test__/clock
{"now": "2027-03-04T12:30:00Z"}
HTTP 200

GET {{base_url}}/api/v1/jams/kj17-jam
[Options]
retry: 10
retry-interval: 200
HTTP 200
[Asserts]
jsonpath "$.phase" == "running"

# one second later: submissions_closed
POST {{base_url}}/__test__/clock
{"now": "2027-03-04T12:30:01Z"}
HTTP 200

GET {{base_url}}/api/v1/jams/kj17-jam
[Options]
retry: 10
retry-interval: 200
HTTP 200
[Asserts]
jsonpath "$.phase" == "submissions_closed"

# submissions_closed -> judging is manual only
POST {{base_url}}/__test__/clock
{"now": "2027-03-06T00:00:00Z"}
HTTP 200

GET {{base_url}}/api/v1/jams/kj17-jam
[Options]
retry: 10
retry-interval: 200
HTTP 200
[Asserts]
jsonpath "$.phase" == "submissions_closed"

POST {{base_url}}/api/v1/jams/kj17-jam/phase-transitions
Authorization: Bearer {{org}}
{"to": "judging"}
HTTP 200

# at judgingEndsAt: results
POST {{base_url}}/__test__/clock
{"now": "2027-03-08T12:00:00Z"}
HTTP 200

GET {{base_url}}/api/v1/jams/kj17-jam
[Options]
retry: 10
retry-interval: 200
HTTP 200
[Asserts]
jsonpath "$.phase" == "results"
