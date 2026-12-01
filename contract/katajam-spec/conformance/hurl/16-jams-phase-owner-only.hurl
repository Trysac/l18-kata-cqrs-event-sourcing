# KJ-16 I1: only the owner advances a jam
POST {{base_url}}/__test__/reset
HTTP 204

POST {{base_url}}/api/v1/auth/demo-token
{"role": "organizer", "handle": "kj16-olga"}
HTTP 200
[Captures]
org: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "organizer", "handle": "kj16-other"}
HTTP 200
[Captures]
other: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "judge", "handle": "kj16-jude"}
HTTP 200
[Captures]
judge: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/jams
Authorization: Bearer {{org}}
{"slug": "kj16-jam", "title": "Owner only", "theme": "x", "timeZone": "UTC", "criteria": [{"key": "fun", "name": "Fun", "weight": 1}], "schedule": {"startsAt": "2027-03-02T12:00:00Z", "submissionDeadline": "2027-03-04T12:00:00Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 201

POST {{base_url}}/api/v1/jams/kj16-jam/phase-transitions
Authorization: Bearer {{other}}
{"to": "registration"}
HTTP 403
[Asserts]
jsonpath "$.code" == "forbidden"

POST {{base_url}}/api/v1/jams/kj16-jam/phase-transitions
Authorization: Bearer {{judge}}
{"to": "registration"}
HTTP 403

GET {{base_url}}/api/v1/jams/kj16-jam
[Options]
retry: 10
retry-interval: 200
HTTP 200
[Asserts]
jsonpath "$.phase" == "draft"
