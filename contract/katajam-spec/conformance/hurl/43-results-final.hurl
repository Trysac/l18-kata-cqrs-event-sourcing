# KJ-43 I7: final ranking = weighted mean per criterion + Bayesian adjustment (m = 5), judges x2,
# fewer than minRatings (3) ratings -> unranked. Expected values are derived in docs/spec/worked-example.md.
POST {{base_url}}/__test__/reset
HTTP 204

POST {{base_url}}/api/v1/auth/demo-token
{"role": "organizer", "handle": "kj43-olga"}
HTTP 200
[Captures]
org: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj43-pa"}
HTTP 200
[Captures]
pa: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj43-pb"}
HTTP 200
[Captures]
pb: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj43-pc"}
HTTP 200
[Captures]
pc: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj43-pd"}
HTTP 200
[Captures]
pd: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj43-c1"}
HTTP 200
[Captures]
c1: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj43-c2"}
HTTP 200
[Captures]
c2: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "judge", "handle": "kj43-j1"}
HTTP 200
[Captures]
j1: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "judge", "handle": "kj43-j2"}
HTTP 200
[Captures]
j2: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/jams
Authorization: Bearer {{org}}
{"slug": "kj43-jam", "title": "Results", "theme": "Echoes", "timeZone": "UTC", "aiPolicy": "allowed", "criteria": [{"key": "fun", "name": "Fun", "weight": 2}, {"key": "art", "name": "Art", "weight": 1}], "schedule": {"startsAt": "2027-03-02T12:00:00Z", "submissionDeadline": "2027-03-04T12:00:00Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 201

POST {{base_url}}/api/v1/jams/kj43-jam/phase-transitions
Authorization: Bearer {{org}}
{"to": "registration"}
HTTP 200

POST {{base_url}}/api/v1/jams/kj43-jam/teams
Authorization: Bearer {{pa}}
{"name": "Team A"}
HTTP 201
[Captures]
ta: jsonpath "$.id"

POST {{base_url}}/api/v1/jams/kj43-jam/teams
Authorization: Bearer {{pb}}
{"name": "Team B"}
HTTP 201
[Captures]
tb: jsonpath "$.id"

POST {{base_url}}/api/v1/jams/kj43-jam/teams
Authorization: Bearer {{pc}}
{"name": "Team C"}
HTTP 201
[Captures]
tc: jsonpath "$.id"

POST {{base_url}}/api/v1/jams/kj43-jam/teams
Authorization: Bearer {{pd}}
{"name": "Team D"}
HTTP 201
[Captures]
td: jsonpath "$.id"

POST {{base_url}}/__test__/clock
{"now": "2027-03-03T09:00:00Z"}
HTTP 200

PUT {{base_url}}/api/v1/jams/kj43-jam/teams/{{ta}}/submission
Authorization: Bearer {{pa}}
{"title": "Game A", "buildUrl": "https://builds.example.test/a", "sourceUrl": "https://code.example.test/a"}
HTTP 201
[Captures]
sa: jsonpath "$.id"

POST {{base_url}}/__test__/clock
{"advance": "PT1M"}
HTTP 200

PUT {{base_url}}/api/v1/jams/kj43-jam/teams/{{tb}}/submission
Authorization: Bearer {{pb}}
{"title": "Game B", "buildUrl": "https://builds.example.test/b", "sourceUrl": "https://code.example.test/b"}
HTTP 201
[Captures]
sb: jsonpath "$.id"

POST {{base_url}}/__test__/clock
{"advance": "PT1M"}
HTTP 200

PUT {{base_url}}/api/v1/jams/kj43-jam/teams/{{tc}}/submission
Authorization: Bearer {{pc}}
{"title": "Game C", "buildUrl": "https://builds.example.test/c", "sourceUrl": "https://code.example.test/c"}
HTTP 201
[Captures]
sc: jsonpath "$.id"

POST {{base_url}}/__test__/clock
{"advance": "PT1M"}
HTTP 200

PUT {{base_url}}/api/v1/jams/kj43-jam/teams/{{td}}/submission
Authorization: Bearer {{pd}}
{"title": "Game D", "buildUrl": "https://builds.example.test/d", "sourceUrl": "https://code.example.test/d"}
HTTP 201
[Captures]
sd: jsonpath "$.id"

POST {{base_url}}/__test__/clock
{"now": "2027-03-05T00:00:00Z"}
HTTP 200

POST {{base_url}}/api/v1/jams/kj43-jam/phase-transitions
Authorization: Bearer {{org}}
{"to": "judging"}
HTTP 200

# --- A: j1 (5,4) c1 (4,4) pb (5,5)
PUT {{base_url}}/api/v1/submissions/{{sa}}/ratings/me
Authorization: Bearer {{j1}}
{"scores": {"fun": 5, "art": 4}}
HTTP 201

PUT {{base_url}}/api/v1/submissions/{{sa}}/ratings/me
Authorization: Bearer {{c1}}
{"scores": {"fun": 4, "art": 4}}
HTTP 201

PUT {{base_url}}/api/v1/submissions/{{sa}}/ratings/me
Authorization: Bearer {{pb}}
{"scores": {"fun": 5, "art": 5}}
HTTP 201

# --- B: j1 (4,3) j2 (4,5) c1 (3,3) pc (5,4)
PUT {{base_url}}/api/v1/submissions/{{sb}}/ratings/me
Authorization: Bearer {{j1}}
{"scores": {"fun": 4, "art": 3}}
HTTP 201

PUT {{base_url}}/api/v1/submissions/{{sb}}/ratings/me
Authorization: Bearer {{j2}}
{"scores": {"fun": 4, "art": 5}}
HTTP 201

PUT {{base_url}}/api/v1/submissions/{{sb}}/ratings/me
Authorization: Bearer {{c1}}
{"scores": {"fun": 3, "art": 3}}
HTTP 201

PUT {{base_url}}/api/v1/submissions/{{sb}}/ratings/me
Authorization: Bearer {{pc}}
{"scores": {"fun": 5, "art": 4}}
HTTP 201

# --- C: c1 (5,5) c2 (4,3) -> only 2 ratings
PUT {{base_url}}/api/v1/submissions/{{sc}}/ratings/me
Authorization: Bearer {{c1}}
{"scores": {"fun": 5, "art": 5}}
HTTP 201

PUT {{base_url}}/api/v1/submissions/{{sc}}/ratings/me
Authorization: Bearer {{c2}}
{"scores": {"fun": 4, "art": 3}}
HTTP 201

# --- D: j1 (3,3) c1 (4,2) c2 (4,4)
PUT {{base_url}}/api/v1/submissions/{{sd}}/ratings/me
Authorization: Bearer {{j1}}
{"scores": {"fun": 3, "art": 3}}
HTTP 201

PUT {{base_url}}/api/v1/submissions/{{sd}}/ratings/me
Authorization: Bearer {{c1}}
{"scores": {"fun": 4, "art": 2}}
HTTP 201

PUT {{base_url}}/api/v1/submissions/{{sd}}/ratings/me
Authorization: Bearer {{c2}}
{"scores": {"fun": 4, "art": 4}}
HTTP 201

# manual publication before judgingEndsAt
POST {{base_url}}/__test__/clock
{"now": "2027-03-06T18:00:00Z"}
HTTP 200

POST {{base_url}}/api/v1/jams/kj43-jam/phase-transitions
Authorization: Bearer {{org}}
{"to": "results"}
HTTP 200

GET {{base_url}}/api/v1/jams/kj43-jam/leaderboard
[Options]
retry: 10
retry-interval: 200
HTTP 200
[Asserts]
jsonpath "$.status" == "final"
jsonpath "$.publishedAt" == "2027-03-06T18:00:00Z"
jsonpath "$.entries" count == 4
jsonpath "$.entries[0].submissionId" == "{{sa}}"
jsonpath "$.entries[0].rank" == 1
jsonpath "$.entries[0].ranked" == true
jsonpath "$.entries[0].ratingsCount" == 3
jsonpath "$.entries[0].weightedVotes" == 4
jsonpath "$.entries[0].rawScore" == 4.5833
jsonpath "$.entries[0].score" == 4.2335
jsonpath "$.entries[0].criteria.fun" == 4.75
jsonpath "$.entries[0].criteria.art" == 4.25
jsonpath "$.entries[1].submissionId" == "{{sb}}"
jsonpath "$.entries[1].rank" == 2
jsonpath "$.entries[1].weightedVotes" == 6
jsonpath "$.entries[1].rawScore" == 3.9444
jsonpath "$.entries[1].score" == 3.9487
jsonpath "$.entries[1].criteria.fun" == 4
jsonpath "$.entries[1].criteria.art" == 3.8333
jsonpath "$.entries[2].submissionId" == "{{sd}}"
jsonpath "$.entries[2].rank" == 3
jsonpath "$.entries[2].rawScore" == 3.3333
jsonpath "$.entries[2].score" == 3.678
jsonpath "$.entries[3].submissionId" == "{{sc}}"
jsonpath "$.entries[3].teamName" == "Team C"
jsonpath "$.entries[3].ranked" == false
jsonpath "$.entries[3].rank" == null
jsonpath "$.entries[3].score" == null
jsonpath "$.entries[3].rawScore" == 4.3333
jsonpath "$.entries[3].ratingsCount" == 2
