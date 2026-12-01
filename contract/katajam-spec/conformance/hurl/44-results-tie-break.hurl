# KJ-44 I8: equal scores -> more ratings first, then the earlier submission
POST {{base_url}}/__test__/reset
HTTP 204

POST {{base_url}}/api/v1/auth/demo-token
{"role": "organizer", "handle": "kj44-olga"}
HTTP 200
[Captures]
org: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj44-px"}
HTTP 200
[Captures]
px: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj44-py"}
HTTP 200
[Captures]
py: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj44-pz"}
HTTP 200
[Captures]
pz: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj44-c1"}
HTTP 200
[Captures]
c1: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj44-c2"}
HTTP 200
[Captures]
c2: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj44-c3"}
HTTP 200
[Captures]
c3: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/jams
Authorization: Bearer {{org}}
{"slug": "kj44-jam", "title": "Ties", "theme": "x", "timeZone": "UTC", "aiPolicy": "allowed", "minRatings": 1, "criteria": [{"key": "fun", "name": "Fun", "weight": 1}], "schedule": {"startsAt": "2027-03-02T12:00:00Z", "submissionDeadline": "2027-03-04T12:00:00Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 201

POST {{base_url}}/api/v1/jams/kj44-jam/phase-transitions
Authorization: Bearer {{org}}
{"to": "registration"}
HTTP 200

POST {{base_url}}/api/v1/jams/kj44-jam/teams
Authorization: Bearer {{px}}
{"name": "Team X"}
HTTP 201
[Captures]
tx: jsonpath "$.id"

POST {{base_url}}/api/v1/jams/kj44-jam/teams
Authorization: Bearer {{py}}
{"name": "Team Y"}
HTTP 201
[Captures]
ty: jsonpath "$.id"

POST {{base_url}}/api/v1/jams/kj44-jam/teams
Authorization: Bearer {{pz}}
{"name": "Team Z"}
HTTP 201
[Captures]
tz: jsonpath "$.id"

# submission order: Y, then Z, then X
POST {{base_url}}/__test__/clock
{"now": "2027-03-03T09:00:00Z"}
HTTP 200

PUT {{base_url}}/api/v1/jams/kj44-jam/teams/{{ty}}/submission
Authorization: Bearer {{py}}
{"title": "Game Y", "buildUrl": "https://builds.example.test/y", "sourceUrl": "https://code.example.test/y"}
HTTP 201
[Captures]
sy: jsonpath "$.id"

POST {{base_url}}/__test__/clock
{"advance": "PT5M"}
HTTP 200

PUT {{base_url}}/api/v1/jams/kj44-jam/teams/{{tz}}/submission
Authorization: Bearer {{pz}}
{"title": "Game Z", "buildUrl": "https://builds.example.test/z", "sourceUrl": "https://code.example.test/z"}
HTTP 201
[Captures]
sz: jsonpath "$.id"

POST {{base_url}}/__test__/clock
{"advance": "PT5M"}
HTTP 200

PUT {{base_url}}/api/v1/jams/kj44-jam/teams/{{tx}}/submission
Authorization: Bearer {{px}}
{"title": "Game X", "buildUrl": "https://builds.example.test/x", "sourceUrl": "https://code.example.test/x"}
HTTP 201
[Captures]
sx: jsonpath "$.id"

POST {{base_url}}/__test__/clock
{"now": "2027-03-05T00:00:00Z"}
HTTP 200

POST {{base_url}}/api/v1/jams/kj44-jam/phase-transitions
Authorization: Bearer {{org}}
{"to": "judging"}
HTTP 200

# every rating is 4: all scores are exactly 4
PUT {{base_url}}/api/v1/submissions/{{sx}}/ratings/me
Authorization: Bearer {{c1}}
{"scores": {"fun": 4}}
HTTP 201

PUT {{base_url}}/api/v1/submissions/{{sx}}/ratings/me
Authorization: Bearer {{c2}}
{"scores": {"fun": 4}}
HTTP 201

PUT {{base_url}}/api/v1/submissions/{{sz}}/ratings/me
Authorization: Bearer {{c3}}
{"scores": {"fun": 4}}
HTTP 201

PUT {{base_url}}/api/v1/submissions/{{sy}}/ratings/me
Authorization: Bearer {{c3}}
{"scores": {"fun": 4}}
HTTP 201

POST {{base_url}}/api/v1/jams/kj44-jam/phase-transitions
Authorization: Bearer {{org}}
{"to": "results"}
HTTP 200

GET {{base_url}}/api/v1/jams/kj44-jam/leaderboard
[Options]
retry: 10
retry-interval: 200
HTTP 200
[Asserts]
jsonpath "$.status" == "final"
jsonpath "$.entries[0].submissionId" == "{{sx}}"
jsonpath "$.entries[0].rank" == 1
jsonpath "$.entries[0].score" == 4
jsonpath "$.entries[1].submissionId" == "{{sy}}"
jsonpath "$.entries[1].rank" == 2
jsonpath "$.entries[1].score" == 4
jsonpath "$.entries[2].submissionId" == "{{sz}}"
jsonpath "$.entries[2].rank" == 3
