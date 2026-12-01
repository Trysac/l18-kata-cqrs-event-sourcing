# KJ-36 Submissions: list per jam, oldest first, cursor pagination
POST {{base_url}}/__test__/reset
HTTP 204

POST {{base_url}}/api/v1/auth/demo-token
{"role": "organizer", "handle": "kj36-olga"}
HTTP 200
[Captures]
org: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj36-ana"}
HTTP 200
[Captures]
ana: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj36-ben"}
HTTP 200
[Captures]
ben: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj36-cris"}
HTTP 200
[Captures]
cris: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/jams
Authorization: Bearer {{org}}
{"slug": "kj36-jam", "title": "List", "theme": "x", "timeZone": "UTC", "aiPolicy": "allowed", "criteria": [{"key": "fun", "name": "Fun", "weight": 1}], "schedule": {"startsAt": "2027-03-02T12:00:00Z", "submissionDeadline": "2027-03-04T12:00:00Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 201

POST {{base_url}}/api/v1/jams/kj36-jam/phase-transitions
Authorization: Bearer {{org}}
{"to": "registration"}
HTTP 200

POST {{base_url}}/api/v1/jams/kj36-jam/teams
Authorization: Bearer {{ana}}
{"name": "Alpha"}
HTTP 201
[Captures]
t1: jsonpath "$.id"

POST {{base_url}}/api/v1/jams/kj36-jam/teams
Authorization: Bearer {{ben}}
{"name": "Bravo"}
HTTP 201
[Captures]
t2: jsonpath "$.id"

POST {{base_url}}/api/v1/jams/kj36-jam/teams
Authorization: Bearer {{cris}}
{"name": "Charlie"}
HTTP 201
[Captures]
t3: jsonpath "$.id"

POST {{base_url}}/__test__/clock
{"now": "2027-03-03T09:00:00Z"}
HTTP 200

PUT {{base_url}}/api/v1/jams/kj36-jam/teams/{{t2}}/submission
Authorization: Bearer {{ben}}
{"title": "Bravo game", "buildUrl": "https://builds.example.test/b", "sourceUrl": "https://code.example.test/b"}
HTTP 201

POST {{base_url}}/__test__/clock
{"advance": "PT1M"}
HTTP 200

PUT {{base_url}}/api/v1/jams/kj36-jam/teams/{{t1}}/submission
Authorization: Bearer {{ana}}
{"title": "Alpha game", "buildUrl": "https://builds.example.test/a", "sourceUrl": "https://code.example.test/a"}
HTTP 201

POST {{base_url}}/__test__/clock
{"advance": "PT1M"}
HTTP 200

PUT {{base_url}}/api/v1/jams/kj36-jam/teams/{{t3}}/submission
Authorization: Bearer {{cris}}
{"title": "Charlie game", "buildUrl": "https://builds.example.test/c", "sourceUrl": "https://code.example.test/c"}
HTTP 201

GET {{base_url}}/api/v1/jams/kj36-jam/submissions?limit=2
[Options]
retry: 10
retry-interval: 200
HTTP 200
[Captures]
next: jsonpath "$.nextCursor"
[Asserts]
jsonpath "$.data" count == 2
jsonpath "$.data[0].title" == "Bravo game"
jsonpath "$.data[1].title" == "Alpha game"
jsonpath "$.data[0].coverSvg" startsWith "<svg"

GET {{base_url}}/api/v1/jams/kj36-jam/submissions
[QueryStringParams]
limit: 2
cursor: {{next}}
HTTP 200
[Asserts]
jsonpath "$.data" count == 1
jsonpath "$.data[0].title" == "Charlie game"
jsonpath "$.nextCursor" == null
