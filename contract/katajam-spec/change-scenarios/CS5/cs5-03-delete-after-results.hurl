# CS5-03 I8, I9: Deleting a rater never recalculates published results; organizers cannot delete themselves
POST {{base_url}}/__test__/reset
HTTP 204

POST {{base_url}}/api/v1/auth/demo-token
{"role": "organizer", "handle": "cs5x-olga"}
HTTP 200
[Captures]
org: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "cs5x-ana"}
HTTP 200
[Captures]
ana: jsonpath "$.accessToken"
ana_id: jsonpath "$.user.id"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "cs5x-ben"}
HTTP 200
[Captures]
ben: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "cs5x-cris"}
HTTP 200
[Captures]
cris: jsonpath "$.accessToken"
cris_id: jsonpath "$.user.id"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "judge", "handle": "cs5x-jude"}
HTTP 200
[Captures]
jude: jsonpath "$.accessToken"
jude_id: jsonpath "$.user.id"

POST {{base_url}}/api/v1/jams
Authorization: Bearer {{org}}
{"slug": "cs5x-jam", "title": "Judging", "theme": "Echoes", "timeZone": "UTC", "aiPolicy": "allowed", "criteria": [{"key": "fun", "name": "Fun", "weight": 2}, {"key": "art", "name": "Art", "weight": 1}], "schedule": {"startsAt": "2027-03-02T12:00:00Z", "submissionDeadline": "2027-03-04T12:00:00Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 201

POST {{base_url}}/api/v1/jams/cs5x-jam/phase-transitions
Authorization: Bearer {{org}}
{"to": "registration"}
HTTP 200

POST {{base_url}}/api/v1/jams/cs5x-jam/teams
Authorization: Bearer {{ana}}
{"name": "Pixel Foxes"}
HTTP 201
[Captures]
foxes: jsonpath "$.id"

POST {{base_url}}/api/v1/jams/cs5x-jam/teams
Authorization: Bearer {{ben}}
{"name": "Byte Owls"}
HTTP 201
[Captures]
owls: jsonpath "$.id"

POST {{base_url}}/__test__/clock
{"now": "2027-03-03T09:00:00Z"}
HTTP 200

PUT {{base_url}}/api/v1/jams/cs5x-jam/teams/{{foxes}}/submission
Authorization: Bearer {{ana}}
{"title": "Fox Trot", "buildUrl": "https://builds.example.test/fox", "sourceUrl": "https://code.example.test/fox"}
HTTP 201
[Captures]
fox_sub: jsonpath "$.id"

POST {{base_url}}/__test__/clock
{"advance": "PT1M"}
HTTP 200

PUT {{base_url}}/api/v1/jams/cs5x-jam/teams/{{owls}}/submission
Authorization: Bearer {{ben}}
{"title": "Owl Night", "buildUrl": "https://builds.example.test/owl", "sourceUrl": "https://code.example.test/owl"}
HTTP 201
[Captures]
owl_sub: jsonpath "$.id"

POST {{base_url}}/__test__/clock
{"now": "2027-03-05T00:00:00Z"}
HTTP 200

POST {{base_url}}/api/v1/jams/cs5x-jam/phase-transitions
Authorization: Bearer {{org}}
{"to": "judging"}
HTTP 200
[Asserts]
jsonpath "$.phase" == "judging"

PUT {{base_url}}/api/v1/submissions/{{fox_sub}}/ratings/me
Authorization: Bearer {{cris}}
{"scores": {"fun": 5, "art": 4}}
HTTP 201

PUT {{base_url}}/api/v1/submissions/{{fox_sub}}/ratings/me
Authorization: Bearer {{jude}}
{"scores": {"fun": 3, "art": 3}}
HTTP 201

PUT {{base_url}}/api/v1/submissions/{{fox_sub}}/ratings/me
Authorization: Bearer {{ben}}
{"scores": {"fun": 4, "art": 4}}
HTTP 201

POST {{base_url}}/api/v1/jams/cs5x-jam/phase-transitions
Authorization: Bearer {{org}}
{"to": "results"}
HTTP 200

GET {{base_url}}/api/v1/jams/cs5x-jam/leaderboard
[Options]
retry: 10
retry-interval: 200
HTTP 200
[Captures]
score_before: jsonpath "$.entries[0].score"
raw_before: jsonpath "$.entries[0].rawScore"
published: jsonpath "$.publishedAt"
[Asserts]
jsonpath "$.entries[0].submissionId" == "{{fox_sub}}"
jsonpath "$.entries[0].ratingsCount" == 3

DELETE {{base_url}}/api/v1/participants/{{cris_id}}
Authorization: Bearer {{cris}}
HTTP 204

GET {{base_url}}/api/v1/jams/cs5x-jam/leaderboard
[Options]
retry: 10
retry-interval: 200
HTTP 200
[Asserts]
jsonpath "$.publishedAt" == "{{published}}"
jsonpath "$.entries[0].score" == {{score_before}}
jsonpath "$.entries[0].rawScore" == {{raw_before}}
jsonpath "$.entries[0].ratingsCount" == 3

DELETE {{base_url}}/api/v1/participants/{{jude_id}}
Authorization: Bearer {{ben}}
HTTP 403

POST {{base_url}}/api/v1/auth/demo-token
{"role": "organizer", "handle": "cs5x-olga"}
HTTP 200
[Captures]
org_id: jsonpath "$.user.id"

DELETE {{base_url}}/api/v1/participants/{{org_id}}
Authorization: Bearer {{org}}
HTTP 403
