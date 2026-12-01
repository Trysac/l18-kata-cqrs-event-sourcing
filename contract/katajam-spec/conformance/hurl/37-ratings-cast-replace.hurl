# KJ-37 I6: one rating per (rater, submission): cast (201), then replace (200); weights by role
POST {{base_url}}/__test__/reset
HTTP 204

POST {{base_url}}/api/v1/auth/demo-token
{"role": "organizer", "handle": "kj37-olga"}
HTTP 200
[Captures]
org: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj37-ana"}
HTTP 200
[Captures]
ana: jsonpath "$.accessToken"
ana_id: jsonpath "$.user.id"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj37-ben"}
HTTP 200
[Captures]
ben: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj37-cris"}
HTTP 200
[Captures]
cris: jsonpath "$.accessToken"
cris_id: jsonpath "$.user.id"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "judge", "handle": "kj37-jude"}
HTTP 200
[Captures]
jude: jsonpath "$.accessToken"
jude_id: jsonpath "$.user.id"

POST {{base_url}}/api/v1/jams
Authorization: Bearer {{org}}
{"slug": "kj37-jam", "title": "Judging", "theme": "Echoes", "timeZone": "UTC", "aiPolicy": "allowed", "criteria": [{"key": "fun", "name": "Fun", "weight": 2}, {"key": "art", "name": "Art", "weight": 1}], "schedule": {"startsAt": "2027-03-02T12:00:00Z", "submissionDeadline": "2027-03-04T12:00:00Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 201

POST {{base_url}}/api/v1/jams/kj37-jam/phase-transitions
Authorization: Bearer {{org}}
{"to": "registration"}
HTTP 200

POST {{base_url}}/api/v1/jams/kj37-jam/teams
Authorization: Bearer {{ana}}
{"name": "Pixel Foxes"}
HTTP 201
[Captures]
foxes: jsonpath "$.id"

POST {{base_url}}/api/v1/jams/kj37-jam/teams
Authorization: Bearer {{ben}}
{"name": "Byte Owls"}
HTTP 201
[Captures]
owls: jsonpath "$.id"

POST {{base_url}}/__test__/clock
{"now": "2027-03-03T09:00:00Z"}
HTTP 200

PUT {{base_url}}/api/v1/jams/kj37-jam/teams/{{foxes}}/submission
Authorization: Bearer {{ana}}
{"title": "Fox Trot", "buildUrl": "https://builds.example.test/fox", "sourceUrl": "https://code.example.test/fox"}
HTTP 201
[Captures]
fox_sub: jsonpath "$.id"

POST {{base_url}}/__test__/clock
{"advance": "PT1M"}
HTTP 200

PUT {{base_url}}/api/v1/jams/kj37-jam/teams/{{owls}}/submission
Authorization: Bearer {{ben}}
{"title": "Owl Night", "buildUrl": "https://builds.example.test/owl", "sourceUrl": "https://code.example.test/owl"}
HTTP 201
[Captures]
owl_sub: jsonpath "$.id"

POST {{base_url}}/__test__/clock
{"now": "2027-03-05T00:00:00Z"}
HTTP 200

POST {{base_url}}/api/v1/jams/kj37-jam/phase-transitions
Authorization: Bearer {{org}}
{"to": "judging"}
HTTP 200
[Asserts]
jsonpath "$.phase" == "judging"

PUT {{base_url}}/api/v1/submissions/{{fox_sub}}/ratings/me
Authorization: Bearer {{jude}}
{"scores": {"fun": 5, "art": 4}}
HTTP 201
[Asserts]
jsonpath "$.submissionId" == "{{fox_sub}}"
jsonpath "$.raterId" == "{{jude_id}}"
jsonpath "$.raterRole" == "judge"
jsonpath "$.weight" == 2
jsonpath "$.scores.fun" == 5

PUT {{base_url}}/api/v1/submissions/{{fox_sub}}/ratings/me
Authorization: Bearer {{cris}}
{"scores": {"fun": 3, "art": 3}}
HTTP 201
[Asserts]
jsonpath "$.raterRole" == "participant"
jsonpath "$.weight" == 1

# replacing keeps a single rating
PUT {{base_url}}/api/v1/submissions/{{fox_sub}}/ratings/me
Authorization: Bearer {{cris}}
{"scores": {"fun": 4, "art": 2}}
HTTP 200
[Asserts]
jsonpath "$.scores.fun" == 4
jsonpath "$.scores.art" == 2

GET {{base_url}}/api/v1/submissions/{{fox_sub}}/ratings/me
Authorization: Bearer {{cris}}
[Options]
retry: 10
retry-interval: 200
HTTP 200
[Asserts]
jsonpath "$.scores.fun" == 4

GET {{base_url}}/api/v1/jams/kj37-jam/leaderboard
[Options]
retry: 10
retry-interval: 200
HTTP 200
[Asserts]
jsonpath "$.status" == "provisional"
jsonpath "$.entries[0].submissionId" == "{{fox_sub}}"
jsonpath "$.entries[0].ratingsCount" == 2

# a member of another team rates as community
PUT {{base_url}}/api/v1/submissions/{{owl_sub}}/ratings/me
Authorization: Bearer {{ana}}
{"scores": {"fun": 4, "art": 4}}
HTTP 201
[Asserts]
jsonpath "$.weight" == 1
