# CS4-01 Extending by 2 h moves the deadline and judging; teams get the time back
POST {{base_url}}/__test__/reset
HTTP 204

POST {{base_url}}/api/v1/auth/demo-token
{"role": "organizer", "handle": "cs4a-olga"}
HTTP 200
[Captures]
org: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "cs4a-ana"}
HTTP 200
[Captures]
ana: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/jams
Authorization: Bearer {{org}}
{"slug": "cs4a-jam", "title": "Extension", "theme": "x", "timeZone": "Europe/Madrid", "aiPolicy": "allowed", "graceMinutes": 30, "criteria": [{"key": "fun", "name": "Fun", "weight": 1}], "schedule": {"startsAt": "2027-03-02T12:00:00Z", "submissionDeadline": "2027-03-04T12:00:00Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 201

POST {{base_url}}/api/v1/jams/cs4a-jam/phase-transitions
Authorization: Bearer {{org}}
{"to": "registration"}
HTTP 200

POST {{base_url}}/api/v1/jams/cs4a-jam/teams
Authorization: Bearer {{ana}}
{"name": "Pixel Foxes"}
HTTP 201
[Captures]
team_id: jsonpath "$.id"

POST {{base_url}}/__test__/clock
{"now": "2027-03-04T10:00:00Z"}
HTTP 200

POST {{base_url}}/api/v1/jams/cs4a-jam/deadline-extensions
Authorization: Bearer {{org}}
{"extendBy": {"hours": 2}, "reason": "Build server outage"}
HTTP 200
[Asserts]
jsonpath "$.schedule.startsAt" == "2027-03-02T12:00:00Z"
jsonpath "$.schedule.submissionDeadline" == "2027-03-04T14:00:00Z"
jsonpath "$.schedule.judgingEndsAt" == "2027-03-08T14:00:00Z"
jsonpath "$.extensions" count == 1
jsonpath "$.extensions[0].reason" == "Build server outage"
jsonpath "$.extensions[0].extendBy.hours" == 2
jsonpath "$.extensions[0].at" == "2027-03-04T10:00:00Z"

# old deadline + grace + 1 min: still open and on time
POST {{base_url}}/__test__/clock
{"now": "2027-03-04T12:31:00Z"}
HTTP 200

PUT {{base_url}}/api/v1/jams/cs4a-jam/teams/{{team_id}}/submission
Authorization: Bearer {{ana}}
{"title": "Saved by the extension", "buildUrl": "https://builds.example.test/a", "sourceUrl": "https://code.example.test/a"}
HTTP 201
[Asserts]
jsonpath "$.late" == false

GET {{base_url}}/__test__/events
[Options]
retry: 10
retry-interval: 200
HTTP 200
[Asserts]
jsonpath "$.data[*].event.type" contains "dev.katajam.jams.DeadlineExtended.v1"
