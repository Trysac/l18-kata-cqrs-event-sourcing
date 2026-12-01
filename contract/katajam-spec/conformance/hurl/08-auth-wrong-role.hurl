# KJ-08 Auth: only organizers create jams (403 forbidden)
POST {{base_url}}/__test__/reset
HTTP 204

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj08-pia"}
HTTP 200
[Captures]
participant: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/jams
Authorization: Bearer {{participant}}
{"slug": "kj08-jam", "title": "Wrong role", "theme": "x", "timeZone": "UTC", "criteria": [{"key": "fun", "name": "Fun", "weight": 1}], "schedule": {"startsAt": "2027-03-02T12:00:00Z", "submissionDeadline": "2027-03-04T12:00:00Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 403
[Asserts]
header "Content-Type" contains "application/problem+json"
jsonpath "$.code" == "forbidden"
