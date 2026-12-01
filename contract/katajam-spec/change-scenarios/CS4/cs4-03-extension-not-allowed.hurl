# CS4-03 Extensions are owner-only, need a duration and stop once submissions close
POST {{base_url}}/__test__/reset
HTTP 204

POST {{base_url}}/api/v1/auth/demo-token
{"role": "organizer", "handle": "cs4c-olga"}
HTTP 200
[Captures]
org: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "organizer", "handle": "cs4c-other"}
HTTP 200
[Captures]
other: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/jams
Authorization: Bearer {{org}}
{"slug": "cs4c-jam", "title": "No more time", "theme": "x", "timeZone": "UTC", "criteria": [{"key": "fun", "name": "Fun", "weight": 1}], "schedule": {"startsAt": "2027-03-02T12:00:00Z", "submissionDeadline": "2027-03-04T12:00:00Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 201

POST {{base_url}}/api/v1/jams/cs4c-jam/deadline-extensions
Authorization: Bearer {{other}}
{"extendBy": {"hours": 1}, "reason": "Not my jam"}
HTTP 403

POST {{base_url}}/api/v1/jams/cs4c-jam/deadline-extensions
Authorization: Bearer {{org}}
{"extendBy": {}, "reason": "Nothing"}
HTTP 400
[Asserts]
jsonpath "$.code" == "validation-failed"

# a zero-length extension is not an extension
POST {{base_url}}/api/v1/jams/cs4c-jam/deadline-extensions
Authorization: Bearer {{org}}
{"extendBy": {"days": 0, "minutes": 0}, "reason": "Nothing either"}
HTTP 400
[Asserts]
jsonpath "$.code" == "validation-failed"

POST {{base_url}}/api/v1/jams/cs4c-jam/phase-transitions
Authorization: Bearer {{org}}
{"to": "registration"}
HTTP 200

POST {{base_url}}/__test__/clock
{"now": "2027-03-04T12:31:00Z"}
HTTP 200

POST {{base_url}}/api/v1/jams/cs4c-jam/deadline-extensions
Authorization: Bearer {{org}}
{"extendBy": {"hours": 1}, "reason": "Too late"}
HTTP 409
[Asserts]
jsonpath "$.code" == "extension-not-allowed"

GET {{base_url}}/api/v1/jams/cs4c-jam
[Options]
retry: 10
retry-interval: 200
HTTP 200
[Asserts]
jsonpath "$.phase" == "submissions_closed"
jsonpath "$.schedule.submissionDeadline" == "2027-03-04T12:00:00Z"
