# KJ-35 I5: with aiPolicy forbidden, declaring AI tools is 422 ai-policy-violation
POST {{base_url}}/__test__/reset
HTTP 204

POST {{base_url}}/api/v1/auth/demo-token
{"role": "organizer", "handle": "kj35-olga"}
HTTP 200
[Captures]
org: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj35-ana"}
HTTP 200
[Captures]
ana: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/jams
Authorization: Bearer {{org}}
{"slug": "kj35-jam", "title": "Handmade only", "theme": "x", "timeZone": "UTC", "aiPolicy": "forbidden", "criteria": [{"key": "fun", "name": "Fun", "weight": 1}], "schedule": {"startsAt": "2027-03-02T12:00:00Z", "submissionDeadline": "2027-03-04T12:00:00Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 201

POST {{base_url}}/api/v1/jams/kj35-jam/phase-transitions
Authorization: Bearer {{org}}
{"to": "registration"}
HTTP 200

POST {{base_url}}/api/v1/jams/kj35-jam/teams
Authorization: Bearer {{ana}}
{"name": "Pixel Foxes"}
HTTP 201
[Captures]
team_id: jsonpath "$.id"

POST {{base_url}}/__test__/clock
{"now": "2027-03-03T09:00:00Z"}
HTTP 200

PUT {{base_url}}/api/v1/jams/kj35-jam/teams/{{team_id}}/submission
Authorization: Bearer {{ana}}
{"title": "Generated", "buildUrl": "https://builds.example.test/a", "sourceUrl": "https://code.example.test/a", "aiDeclaration": {"used": true, "tools": ["image model"]}}
HTTP 422
[Asserts]
jsonpath "$.code" == "ai-policy-violation"

PUT {{base_url}}/api/v1/jams/kj35-jam/teams/{{team_id}}/submission
Authorization: Bearer {{ana}}
{"title": "Sneaky", "buildUrl": "https://builds.example.test/a", "sourceUrl": "https://code.example.test/a", "aiDeclaration": {"used": false, "tools": ["image model"]}}
HTTP 422
[Asserts]
jsonpath "$.code" == "ai-policy-violation"

# no declaration, or an explicit "none", is accepted
PUT {{base_url}}/api/v1/jams/kj35-jam/teams/{{team_id}}/submission
Authorization: Bearer {{ana}}
{"title": "Handmade", "buildUrl": "https://builds.example.test/a", "sourceUrl": "https://code.example.test/a"}
HTTP 201
[Asserts]
jsonpath "$.aiDeclaration.used" == false
jsonpath "$.version" == 1
