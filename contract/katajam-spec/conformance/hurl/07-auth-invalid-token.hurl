# KJ-07 Auth: a forged or malformed token is 401
POST {{base_url}}/__test__/reset
HTTP 204

# A token issued before a reset does not survive it (no identity carried across resets)
POST {{base_url}}/api/v1/auth/demo-token
{"role": "organizer", "handle": "kj07-old"}
HTTP 200
[Captures]
old_token: jsonpath "$.accessToken"

POST {{base_url}}/__test__/reset
HTTP 204

POST {{base_url}}/api/v1/auth/demo-token
{"role": "organizer", "handle": "kj07-new"}
HTTP 200

POST {{base_url}}/api/v1/jams
Authorization: Bearer {{old_token}}
{"slug": "kj07-ghost", "title": "Ghost", "theme": "x", "timeZone": "UTC", "criteria": [{"key": "fun", "name": "Fun", "weight": 1}], "schedule": {"startsAt": "2027-03-02T12:00:00Z", "submissionDeadline": "2027-03-04T12:00:00Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 401

POST {{base_url}}/api/v1/jams/any/teams
Authorization: Bearer not-a-jwt
{"name": "Forgers"}
HTTP 401
[Asserts]
jsonpath "$.code" == "unauthorized"

# A token with an HS256 header and no valid signature.
POST {{base_url}}/api/v1/jams/any/teams
Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJrYXRhamFtIiwic3ViIjoieCIsInJvbGUiOiJvcmdhbml6ZXIifQ.c2lnbmF0dXJl
{"name": "Forgers"}
HTTP 401
[Asserts]
jsonpath "$.code" == "unauthorized"
