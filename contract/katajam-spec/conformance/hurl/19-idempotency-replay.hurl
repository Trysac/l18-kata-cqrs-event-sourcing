# KJ-19 I10: repeating an Idempotency-Key with the same body replays the stored response
POST {{base_url}}/__test__/reset
HTTP 204

POST {{base_url}}/api/v1/auth/demo-token
{"role": "organizer", "handle": "kj19-olga"}
HTTP 200
[Captures]
org: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/jams
Authorization: Bearer {{org}}
Idempotency-Key: kj19-create-0001
{"slug": "kj19-jam", "title": "Idempotent", "theme": "x", "timeZone": "UTC", "criteria": [{"key": "fun", "name": "Fun", "weight": 1}], "schedule": {"startsAt": "2027-03-02T12:00:00Z", "submissionDeadline": "2027-03-04T12:00:00Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 201
[Captures]
jam_id: jsonpath "$.id"

# Replay: same status, same body, same Location, no second jam, no slug-taken
POST {{base_url}}/api/v1/jams
Authorization: Bearer {{org}}
Idempotency-Key: kj19-create-0001
{"slug": "kj19-jam", "title": "Idempotent", "theme": "x", "timeZone": "UTC", "criteria": [{"key": "fun", "name": "Fun", "weight": 1}], "schedule": {"startsAt": "2027-03-02T12:00:00Z", "submissionDeadline": "2027-03-04T12:00:00Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 201
[Asserts]
header "Idempotency-Replayed" == "true"
header "Location" == "/api/v1/jams/kj19-jam"
jsonpath "$.id" == "{{jam_id}}"
jsonpath "$.slug" == "kj19-jam"
jsonpath "$.phase" == "draft"
jsonpath "$.createdAt" == "2027-03-01T12:00:00Z"
jsonpath "$.theme" == "x"

# A replayed transition returns the stored 200 instead of 409 invalid-phase-transition
POST {{base_url}}/api/v1/jams/kj19-jam/phase-transitions
Authorization: Bearer {{org}}
Idempotency-Key: kj19-transition-0001
{"to": "registration"}
HTTP 200

POST {{base_url}}/api/v1/jams/kj19-jam/phase-transitions
Authorization: Bearer {{org}}
Idempotency-Key: kj19-transition-0001
{"to": "registration"}
HTTP 200
[Asserts]
header "Idempotency-Replayed" == "true"
jsonpath "$.phase" == "registration"

GET {{base_url}}/api/v1/jams
[Options]
retry: 10
retry-interval: 200
HTTP 200
[Asserts]
jsonpath "$.data" count == 1
jsonpath "$.data[0].phase" == "registration"
