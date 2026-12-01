# KJ-45 I8: results published at judgingEndsAt are immutable, also after archiving
POST {{base_url}}/__test__/reset
HTTP 204

POST {{base_url}}/api/v1/auth/demo-token
{"role": "organizer", "handle": "kj45-olga"}
HTTP 200
[Captures]
org: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj45-ana"}
HTTP 200
[Captures]
ana: jsonpath "$.accessToken"
ana_id: jsonpath "$.user.id"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj45-ben"}
HTTP 200
[Captures]
ben: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj45-cris"}
HTTP 200
[Captures]
cris: jsonpath "$.accessToken"
cris_id: jsonpath "$.user.id"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "judge", "handle": "kj45-jude"}
HTTP 200
[Captures]
jude: jsonpath "$.accessToken"
jude_id: jsonpath "$.user.id"

POST {{base_url}}/api/v1/jams
Authorization: Bearer {{org}}
{"slug": "kj45-jam", "title": "Judging", "theme": "Echoes", "timeZone": "UTC", "aiPolicy": "allowed", "criteria": [{"key": "fun", "name": "Fun", "weight": 2}, {"key": "art", "name": "Art", "weight": 1}], "schedule": {"startsAt": "2027-03-02T12:00:00Z", "submissionDeadline": "2027-03-04T12:00:00Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 201

POST {{base_url}}/api/v1/jams/kj45-jam/phase-transitions
Authorization: Bearer {{org}}
{"to": "registration"}
HTTP 200

POST {{base_url}}/api/v1/jams/kj45-jam/teams
Authorization: Bearer {{ana}}
{"name": "Pixel Foxes"}
HTTP 201
[Captures]
foxes: jsonpath "$.id"

POST {{base_url}}/api/v1/jams/kj45-jam/teams
Authorization: Bearer {{ben}}
{"name": "Byte Owls"}
HTTP 201
[Captures]
owls: jsonpath "$.id"

POST {{base_url}}/__test__/clock
{"now": "2027-03-03T09:00:00Z"}
HTTP 200

PUT {{base_url}}/api/v1/jams/kj45-jam/teams/{{foxes}}/submission
Authorization: Bearer {{ana}}
{"title": "Fox Trot", "buildUrl": "https://builds.example.test/fox", "sourceUrl": "https://code.example.test/fox"}
HTTP 201
[Captures]
fox_sub: jsonpath "$.id"

POST {{base_url}}/__test__/clock
{"advance": "PT1M"}
HTTP 200

PUT {{base_url}}/api/v1/jams/kj45-jam/teams/{{owls}}/submission
Authorization: Bearer {{ben}}
{"title": "Owl Night", "buildUrl": "https://builds.example.test/owl", "sourceUrl": "https://code.example.test/owl"}
HTTP 201
[Captures]
owl_sub: jsonpath "$.id"

POST {{base_url}}/__test__/clock
{"now": "2027-03-05T00:00:00Z"}
HTTP 200

POST {{base_url}}/api/v1/jams/kj45-jam/phase-transitions
Authorization: Bearer {{org}}
{"to": "judging"}
HTTP 200
[Asserts]
jsonpath "$.phase" == "judging"

PUT {{base_url}}/api/v1/submissions/{{fox_sub}}/ratings/me
Authorization: Bearer {{jude}}
{"scores": {"fun": 5, "art": 4}}
HTTP 201

PUT {{base_url}}/api/v1/submissions/{{fox_sub}}/ratings/me
Authorization: Bearer {{cris}}
{"scores": {"fun": 4, "art": 4}}
HTTP 201

PUT {{base_url}}/api/v1/submissions/{{fox_sub}}/ratings/me
Authorization: Bearer {{ben}}
{"scores": {"fun": 5, "art": 5}}
HTTP 201

PUT {{base_url}}/api/v1/submissions/{{owl_sub}}/ratings/me
Authorization: Bearer {{cris}}
{"scores": {"fun": 2, "art": 2}}
HTTP 201

# read long after judgingEndsAt: published at the scheduled instant
POST {{base_url}}/__test__/clock
{"now": "2027-03-10T00:00:00Z"}
HTTP 200

GET {{base_url}}/api/v1/jams/kj45-jam/leaderboard
[Options]
retry: 10
retry-interval: 200
HTTP 200
[Captures]
first_score: jsonpath "$.entries[0].score"
[Asserts]
jsonpath "$.status" == "final"
jsonpath "$.publishedAt" == "2027-03-08T12:00:00Z"
jsonpath "$.entries[0].submissionId" == "{{fox_sub}}"
jsonpath "$.entries[0].ranked" == true
jsonpath "$.entries[1].ranked" == false

GET {{base_url}}/api/v1/jams/kj45-jam
[Options]
retry: 10
retry-interval: 200
HTTP 200
[Asserts]
jsonpath "$.phase" == "results"

PUT {{base_url}}/api/v1/submissions/{{owl_sub}}/ratings/me
Authorization: Bearer {{jude}}
{"scores": {"fun": 5, "art": 5}}
HTTP 409
[Asserts]
jsonpath "$.code" == "rating-closed"

POST {{base_url}}/api/v1/jams/kj45-jam/phase-transitions
Authorization: Bearer {{org}}
{"to": "judging"}
HTTP 409
[Asserts]
jsonpath "$.code" == "invalid-phase-transition"

POST {{base_url}}/api/v1/jams/kj45-jam/phase-transitions
Authorization: Bearer {{org}}
{"to": "archived"}
HTTP 200

GET {{base_url}}/api/v1/jams/kj45-jam/leaderboard
[Options]
retry: 10
retry-interval: 200
HTTP 200
[Asserts]
jsonpath "$.status" == "final"
jsonpath "$.publishedAt" == "2027-03-08T12:00:00Z"
jsonpath "$.entries[0].submissionId" == "{{fox_sub}}"
jsonpath "$.entries[0].score" == {{first_score}}

POST {{base_url}}/api/v1/jams/kj45-jam/phase-transitions
Authorization: Bearer {{org}}
{"to": "archived"}
HTTP 409
