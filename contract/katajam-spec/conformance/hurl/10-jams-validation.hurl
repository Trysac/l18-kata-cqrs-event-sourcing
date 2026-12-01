# KJ-10 Jams: invalid input is 400 validation-failed with JSON pointers (RFC 9457 + errors)
POST {{base_url}}/__test__/reset
HTTP 204

POST {{base_url}}/api/v1/auth/demo-token
{"role": "organizer", "handle": "kj10-olga"}
HTTP 200
[Captures]
org: jsonpath "$.accessToken"

# Bad slug and out-of-range team size
POST {{base_url}}/api/v1/jams
Authorization: Bearer {{org}}
{"slug": "No Spaces", "title": "Bad", "theme": "x", "timeZone": "UTC", "maxTeamSize": 11, "criteria": [{"key": "fun", "name": "Fun", "weight": 1}], "schedule": {"startsAt": "2027-03-02T12:00:00Z", "submissionDeadline": "2027-03-04T12:00:00Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 400
[Asserts]
header "Content-Type" contains "application/problem+json"
jsonpath "$.code" == "validation-failed"
jsonpath "$.errors[*].pointer" contains "/slug"
jsonpath "$.errors[*].pointer" contains "/maxTeamSize"

# Unknown IANA time zone
POST {{base_url}}/api/v1/jams
Authorization: Bearer {{org}}
{"slug": "kj10-tz", "title": "Bad zone", "theme": "x", "timeZone": "Mars/Olympus", "criteria": [{"key": "fun", "name": "Fun", "weight": 1}], "schedule": {"startsAt": "2027-03-02T12:00:00Z", "submissionDeadline": "2027-03-04T12:00:00Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 400
[Asserts]
jsonpath "$.errors[0].pointer" == "/timeZone"

# Deadline before start
POST {{base_url}}/api/v1/jams
Authorization: Bearer {{org}}
{"slug": "kj10-order", "title": "Bad order", "theme": "x", "timeZone": "UTC", "criteria": [{"key": "fun", "name": "Fun", "weight": 1}], "schedule": {"startsAt": "2027-03-05T12:00:00Z", "submissionDeadline": "2027-03-04T12:00:00Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 400
[Asserts]
jsonpath "$.errors[0].pointer" == "/schedule/submissionDeadline"

# More than nanosecond precision is not a representable instant: 400, never 500
POST {{base_url}}/api/v1/jams
Authorization: Bearer {{org}}
{"slug": "kj10-precision", "title": "Too precise", "theme": "x", "timeZone": "UTC", "criteria": [{"key": "fun", "name": "Fun", "weight": 1}], "schedule": {"startsAt": "2027-03-02T12:00:00Z", "submissionDeadline": "2027-03-04T12:00:00.1234567891234Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 400
[Asserts]
jsonpath "$.code" == "validation-failed"

# Duplicate criterion key
POST {{base_url}}/api/v1/jams
Authorization: Bearer {{org}}
{"slug": "kj10-dup", "title": "Dup criteria", "theme": "x", "timeZone": "UTC", "criteria": [{"key": "fun", "name": "Fun", "weight": 1}, {"key": "fun", "name": "Fun again", "weight": 2}], "schedule": {"startsAt": "2027-03-02T12:00:00Z", "submissionDeadline": "2027-03-04T12:00:00Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 400
[Asserts]
jsonpath "$.errors[0].pointer" == "/criteria/1/key"

# Not JSON
POST {{base_url}}/api/v1/jams
Authorization: Bearer {{org}}
Content-Type: text/plain
```
slug=kj10
```
HTTP 415
[Asserts]
jsonpath "$.code" == "unsupported-media-type"

GET {{base_url}}/api/v1/jams
[Options]
retry: 10
retry-interval: 200
HTTP 200
[Asserts]
jsonpath "$.data" count == 0
