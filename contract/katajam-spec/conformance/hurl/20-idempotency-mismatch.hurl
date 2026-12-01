# KJ-20 I10: the same Idempotency-Key with a different body is 422 idempotency-mismatch
POST {{base_url}}/__test__/reset
HTTP 204

POST {{base_url}}/api/v1/auth/demo-token
{"role": "organizer", "handle": "kj20-olga"}
HTTP 200
[Captures]
org: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/jams
Authorization: Bearer {{org}}
Idempotency-Key: kj20-key
{"slug": "kj20-one", "title": "One", "theme": "x", "timeZone": "UTC", "criteria": [{"key": "fun", "name": "Fun", "weight": 1}], "schedule": {"startsAt": "2027-03-02T12:00:00Z", "submissionDeadline": "2027-03-04T12:00:00Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 201

POST {{base_url}}/api/v1/jams
Authorization: Bearer {{org}}
Idempotency-Key: kj20-key
{"slug": "kj20-two", "title": "Two", "theme": "x", "timeZone": "UTC", "criteria": [{"key": "fun", "name": "Fun", "weight": 1}], "schedule": {"startsAt": "2027-03-02T12:00:00Z", "submissionDeadline": "2027-03-04T12:00:00Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 422
[Asserts]
jsonpath "$.code" == "idempotency-mismatch"

# The key is scoped by caller: another organizer may reuse it
POST {{base_url}}/api/v1/auth/demo-token
{"role": "organizer", "handle": "kj20-other"}
HTTP 200
[Captures]
other: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/jams
Authorization: Bearer {{other}}
Idempotency-Key: kj20-key
{"slug": "kj20-two", "title": "Two", "theme": "x", "timeZone": "UTC", "criteria": [{"key": "fun", "name": "Fun", "weight": 1}], "schedule": {"startsAt": "2027-03-02T12:00:00Z", "submissionDeadline": "2027-03-04T12:00:00Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 201

GET {{base_url}}/api/v1/jams
[Options]
retry: 10
retry-interval: 200
HTTP 200
[Asserts]
jsonpath "$.data" count == 2
