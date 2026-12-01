# KJ-46 Events: the flow publishes CloudEvents in order (AsyncAPI); the log is left for schema checks
POST {{base_url}}/__test__/reset
HTTP 204

POST {{base_url}}/api/v1/auth/demo-token
{"role": "organizer", "handle": "kj46-olga"}
HTTP 200
[Captures]
org: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj46-ana"}
HTTP 200
[Captures]
ana: jsonpath "$.accessToken"
ana_id: jsonpath "$.user.id"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj46-ben"}
HTTP 200
[Captures]
ben: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj46-cris"}
HTTP 200
[Captures]
cris: jsonpath "$.accessToken"
cris_id: jsonpath "$.user.id"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "judge", "handle": "kj46-jude"}
HTTP 200
[Captures]
jude: jsonpath "$.accessToken"
jude_id: jsonpath "$.user.id"

POST {{base_url}}/api/v1/jams
Authorization: Bearer {{org}}
{"slug": "kj46-jam", "title": "Judging", "theme": "Echoes", "timeZone": "UTC", "aiPolicy": "allowed", "criteria": [{"key": "fun", "name": "Fun", "weight": 2}, {"key": "art", "name": "Art", "weight": 1}], "schedule": {"startsAt": "2027-03-02T12:00:00Z", "submissionDeadline": "2027-03-04T12:00:00Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 201

POST {{base_url}}/api/v1/jams/kj46-jam/phase-transitions
Authorization: Bearer {{org}}
{"to": "registration"}
HTTP 200

POST {{base_url}}/api/v1/jams/kj46-jam/teams
Authorization: Bearer {{ana}}
{"name": "Pixel Foxes"}
HTTP 201
[Captures]
foxes: jsonpath "$.id"

POST {{base_url}}/api/v1/jams/kj46-jam/teams
Authorization: Bearer {{ben}}
{"name": "Byte Owls"}
HTTP 201
[Captures]
owls: jsonpath "$.id"

POST {{base_url}}/__test__/clock
{"now": "2027-03-03T09:00:00Z"}
HTTP 200

PUT {{base_url}}/api/v1/jams/kj46-jam/teams/{{foxes}}/submission
Authorization: Bearer {{ana}}
{"title": "Fox Trot", "buildUrl": "https://builds.example.test/fox", "sourceUrl": "https://code.example.test/fox"}
HTTP 201
[Captures]
fox_sub: jsonpath "$.id"

POST {{base_url}}/__test__/clock
{"advance": "PT1M"}
HTTP 200

PUT {{base_url}}/api/v1/jams/kj46-jam/teams/{{owls}}/submission
Authorization: Bearer {{ben}}
{"title": "Owl Night", "buildUrl": "https://builds.example.test/owl", "sourceUrl": "https://code.example.test/owl"}
HTTP 201
[Captures]
owl_sub: jsonpath "$.id"

POST {{base_url}}/__test__/clock
{"now": "2027-03-05T00:00:00Z"}
HTTP 200

POST {{base_url}}/api/v1/jams/kj46-jam/phase-transitions
Authorization: Bearer {{org}}
{"to": "judging"}
HTTP 200
[Asserts]
jsonpath "$.phase" == "judging"

PUT {{base_url}}/api/v1/submissions/{{fox_sub}}/ratings/me
Authorization: Bearer {{jude}}
traceparent: 00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01
{"scores": {"fun": 5, "art": 4}}
HTTP 201

POST {{base_url}}/api/v1/conflicts
Authorization: Bearer {{cris}}
{"submissionId": "{{owl_sub}}"}
HTTP 201

POST {{base_url}}/__test__/clock
{"now": "2027-03-08T12:00:00Z"}
HTTP 200

GET {{base_url}}/api/v1/jams/kj46-jam/leaderboard
[Options]
retry: 10
retry-interval: 200
HTTP 200
[Asserts]
jsonpath "$.status" == "final"

GET {{base_url}}/__test__/events
[Options]
retry: 10
retry-interval: 200
HTTP 200
[Asserts]
jsonpath "$.data[*].event.specversion" contains "1.0"
jsonpath "$.data[0].event.type" == "dev.katajam.jams.JamScheduled.v1"
jsonpath "$.data[*].event.type" contains "dev.katajam.jams.JamPhaseChanged.v1"
jsonpath "$.data[*].event.type" contains "dev.katajam.jams.ThemeRevealed.v1"
jsonpath "$.data[*].event.type" contains "dev.katajam.teams.TeamFormed.v1"
jsonpath "$.data[*].event.type" contains "dev.katajam.teams.MemberJoined.v1"
jsonpath "$.data[*].event.type" contains "dev.katajam.submissions.SubmissionCreated.v1"
jsonpath "$.data[*].event.type" contains "dev.katajam.submissions.SubmissionLocked.v1"
jsonpath "$.data[*].event.type" contains "dev.katajam.evaluation.RatingCast.v1"
jsonpath "$.data[*].event.type" contains "dev.katajam.results.ResultsPublished.v1"
jsonpath "$.data[?(@.event.type == 'dev.katajam.evaluation.RatingCast.v1')].event.subject" contains "{{fox_sub}}"
jsonpath "$.data[?(@.event.type == 'dev.katajam.evaluation.RatingCast.v1')].event.traceparent" contains "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01"
jsonpath "$.data[?(@.event.type == 'dev.katajam.jams.ThemeRevealed.v1')].event.data.theme" contains "Echoes"
jsonpath "$.data[?(@.event.type == 'dev.katajam.results.ResultsPublished.v1')].event.time" contains "2027-03-08T12:00:00Z"

# events after a sequence number
GET {{base_url}}/__test__/events?after=1
[Options]
retry: 10
retry-interval: 200
HTTP 200
[Asserts]
jsonpath "$.data[0].seq" == 2
