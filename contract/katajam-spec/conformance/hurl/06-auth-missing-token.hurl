# KJ-06 Auth: writes without a token are 401 with WWW-Authenticate (domain.md §2)
POST {{base_url}}/__test__/reset
HTTP 204

POST {{base_url}}/api/v1/jams
{"slug": "kj06-jam", "title": "No token", "theme": "x", "timeZone": "UTC", "criteria": [{"key": "fun", "name": "Fun", "weight": 1}], "schedule": {"startsAt": "2027-03-02T12:00:00Z", "submissionDeadline": "2027-03-04T12:00:00Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 401
[Asserts]
header "WWW-Authenticate" startsWith "Bearer"
header "Content-Type" contains "application/problem+json"
jsonpath "$.code" == "unauthorized"
jsonpath "$.title" isString
jsonpath "$.instance" == "/api/v1/jams"

# Reads are public.
GET {{base_url}}/api/v1/jams
[Options]
retry: 10
retry-interval: 200
HTTP 200
[Asserts]
jsonpath "$.data" count == 0
jsonpath "$.nextCursor" == null
