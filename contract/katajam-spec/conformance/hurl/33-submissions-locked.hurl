# KJ-33 I4: after deadline + grace the submission is locked (409 submission-locked)
POST {{base_url}}/__test__/reset
HTTP 204

POST {{base_url}}/api/v1/auth/demo-token
{"role": "organizer", "handle": "kj33-olga"}
HTTP 200
[Captures]
org: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj33-ana"}
HTTP 200
[Captures]
ana: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj33-ben"}
HTTP 200
[Captures]
ben: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/jams
Authorization: Bearer {{org}}
{"slug": "kj33-jam", "title": "Locked", "theme": "x", "timeZone": "UTC", "aiPolicy": "allowed", "graceMinutes": 30, "criteria": [{"key": "fun", "name": "Fun", "weight": 1}], "schedule": {"startsAt": "2027-03-02T12:00:00Z", "submissionDeadline": "2027-03-04T12:00:00Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 201

POST {{base_url}}/api/v1/jams/kj33-jam/phase-transitions
Authorization: Bearer {{org}}
{"to": "registration"}
HTTP 200

POST {{base_url}}/api/v1/jams/kj33-jam/teams
Authorization: Bearer {{ana}}
{"name": "Pixel Foxes"}
HTTP 201
[Captures]
foxes: jsonpath "$.id"

POST {{base_url}}/api/v1/jams/kj33-jam/teams
Authorization: Bearer {{ben}}
{"name": "Byte Owls"}
HTTP 201
[Captures]
owls: jsonpath "$.id"

POST {{base_url}}/__test__/clock
{"now": "2027-03-03T09:00:00Z"}
HTTP 200

PUT {{base_url}}/api/v1/jams/kj33-jam/teams/{{foxes}}/submission
Authorization: Bearer {{ana}}
{"title": "Before the bell", "buildUrl": "https://builds.example.test/a", "sourceUrl": "https://code.example.test/a"}
HTTP 201
[Captures]
sub_id: jsonpath "$.id"

POST {{base_url}}/__test__/clock
{"now": "2027-03-04T12:30:01Z"}
HTTP 200

PUT {{base_url}}/api/v1/jams/kj33-jam/teams/{{foxes}}/submission
Authorization: Bearer {{ana}}
{"title": "Too late to fix", "buildUrl": "https://builds.example.test/a2", "sourceUrl": "https://code.example.test/a"}
HTTP 409
[Asserts]
jsonpath "$.code" == "submission-locked"

PUT {{base_url}}/api/v1/jams/kj33-jam/teams/{{owls}}/submission
Authorization: Bearer {{ben}}
{"title": "Never submitted", "buildUrl": "https://builds.example.test/b", "sourceUrl": "https://code.example.test/b"}
HTTP 409
[Asserts]
jsonpath "$.code" == "submission-locked"

GET {{base_url}}/api/v1/submissions/{{sub_id}}
[Options]
retry: 10
retry-interval: 200
HTTP 200
[Asserts]
jsonpath "$.status" == "locked"
jsonpath "$.version" == 1
jsonpath "$.title" == "Before the bell"
