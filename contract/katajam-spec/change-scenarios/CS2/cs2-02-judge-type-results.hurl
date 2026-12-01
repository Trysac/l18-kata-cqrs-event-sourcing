# CS2-02 Custom judgeWeights change the ranking (numbers in CS2/issue.md)
POST {{base_url}}/__test__/reset
HTTP 204

POST {{base_url}}/api/v1/auth/demo-token
{"role": "organizer", "handle": "cs2b-olga"}
HTTP 200
[Captures]
org: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "judge", "handle": "cs2b-gina", "judgeType": "guest"}
HTTP 200
[Captures]
guest: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "judge", "handle": "cs2b-sam", "judgeType": "staff"}
HTTP 200
[Captures]
staff: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "cs2b-ana"}
HTTP 200
[Captures]
ana: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "cs2b-ben"}
HTTP 200
[Captures]
ben: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "cs2b-cris"}
HTTP 200
[Captures]
cris: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/jams
Authorization: Bearer {{org}}
{"slug": "cs2b-jam", "title": "Weighted jury", "theme": "x", "timeZone": "UTC", "aiPolicy": "allowed", "minRatings": 1, "judgeWeights": {"staff": 1, "guest": 4}, "criteria": [{"key": "fun", "name": "Fun", "weight": 1}], "schedule": {"startsAt": "2027-03-02T12:00:00Z", "submissionDeadline": "2027-03-04T12:00:00Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 201
[Asserts]
jsonpath "$.judgeWeight" == 1
jsonpath "$.judgeWeights.guest" == 4

POST {{base_url}}/api/v1/jams/cs2b-jam/phase-transitions
Authorization: Bearer {{org}}
{"to": "registration"}
HTTP 200

POST {{base_url}}/api/v1/jams/cs2b-jam/teams
Authorization: Bearer {{ana}}
{"name": "Team S"}
HTTP 201
[Captures]
ts: jsonpath "$.id"

POST {{base_url}}/api/v1/jams/cs2b-jam/teams
Authorization: Bearer {{ben}}
{"name": "Team T"}
HTTP 201
[Captures]
tt: jsonpath "$.id"

POST {{base_url}}/__test__/clock
{"now": "2027-03-03T09:00:00Z"}
HTTP 200

PUT {{base_url}}/api/v1/jams/cs2b-jam/teams/{{ts}}/submission
Authorization: Bearer {{ana}}
{"title": "Game S", "buildUrl": "https://builds.example.test/s", "sourceUrl": "https://code.example.test/s"}
HTTP 201
[Captures]
ss: jsonpath "$.id"

PUT {{base_url}}/api/v1/jams/cs2b-jam/teams/{{tt}}/submission
Authorization: Bearer {{ben}}
{"title": "Game T", "buildUrl": "https://builds.example.test/t", "sourceUrl": "https://code.example.test/t"}
HTTP 201
[Captures]
st: jsonpath "$.id"

POST {{base_url}}/__test__/clock
{"now": "2027-03-05T00:00:00Z"}
HTTP 200

POST {{base_url}}/api/v1/jams/cs2b-jam/phase-transitions
Authorization: Bearer {{org}}
{"to": "judging"}
HTTP 200

PUT {{base_url}}/api/v1/submissions/{{ss}}/ratings/me
Authorization: Bearer {{guest}}
{"scores": {"fun": 5}}
HTTP 201
[Asserts]
jsonpath "$.weight" == 4

PUT {{base_url}}/api/v1/submissions/{{ss}}/ratings/me
Authorization: Bearer {{staff}}
{"scores": {"fun": 1}}
HTTP 201
[Asserts]
jsonpath "$.weight" == 1

PUT {{base_url}}/api/v1/submissions/{{st}}/ratings/me
Authorization: Bearer {{cris}}
{"scores": {"fun": 3}}
HTTP 201

POST {{base_url}}/api/v1/jams/cs2b-jam/phase-transitions
Authorization: Bearer {{org}}
{"to": "results"}
HTTP 200

GET {{base_url}}/api/v1/jams/cs2b-jam/leaderboard
[Options]
retry: 10
retry-interval: 200
HTTP 200
[Asserts]
jsonpath "$.entries[0].submissionId" == "{{ss}}"
jsonpath "$.entries[0].weightedVotes" == 5
jsonpath "$.entries[0].rawScore" == 4.2
jsonpath "$.entries[0].score" == 3.9
jsonpath "$.entries[1].submissionId" == "{{st}}"
jsonpath "$.entries[1].score" == 3.5
