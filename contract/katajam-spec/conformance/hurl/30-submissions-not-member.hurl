# KJ-30 I4: only members of the team change its submission (403 not-team-member)
POST {{base_url}}/__test__/reset
HTTP 204

POST {{base_url}}/api/v1/auth/demo-token
{"role": "organizer", "handle": "kj30-olga"}
HTTP 200
[Captures]
org: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj30-ana"}
HTTP 200
[Captures]
ana: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj30-ben"}
HTTP 200
[Captures]
ben: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/jams
Authorization: Bearer {{org}}
{"slug": "kj30-jam", "title": "Members only", "theme": "x", "timeZone": "UTC", "aiPolicy": "allowed", "criteria": [{"key": "fun", "name": "Fun", "weight": 1}], "schedule": {"startsAt": "2027-03-02T12:00:00Z", "submissionDeadline": "2027-03-04T12:00:00Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 201

POST {{base_url}}/api/v1/jams/kj30-jam/phase-transitions
Authorization: Bearer {{org}}
{"to": "registration"}
HTTP 200

POST {{base_url}}/api/v1/jams/kj30-jam/teams
Authorization: Bearer {{ana}}
{"name": "Pixel Foxes"}
HTTP 201
[Captures]
team_id: jsonpath "$.id"

POST {{base_url}}/__test__/clock
{"now": "2027-03-03T10:00:00Z"}
HTTP 200

PUT {{base_url}}/api/v1/jams/kj30-jam/teams/{{team_id}}/submission
Authorization: Bearer {{ben}}
{"title": "Hijack", "buildUrl": "https://builds.example.test/x", "sourceUrl": "https://code.example.test/x"}
HTTP 403
[Asserts]
jsonpath "$.code" == "not-team-member"

PUT {{base_url}}/api/v1/jams/kj30-jam/teams/{{team_id}}/submission
Authorization: Bearer {{org}}
{"title": "Organizer edit", "buildUrl": "https://builds.example.test/x", "sourceUrl": "https://code.example.test/x"}
HTTP 403
[Asserts]
jsonpath "$.code" == "not-team-member"

GET {{base_url}}/api/v1/jams/kj30-jam/submissions
[Options]
retry: 10
retry-interval: 200
HTTP 200
[Asserts]
jsonpath "$.data" count == 0
