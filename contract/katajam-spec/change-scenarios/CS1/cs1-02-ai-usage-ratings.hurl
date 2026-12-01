# CS1-02 ai-usage is required for AI submissions and forbidden for the others (422 criteria-mismatch)
POST {{base_url}}/__test__/reset
HTTP 204

POST {{base_url}}/api/v1/auth/demo-token
{"role": "organizer", "handle": "cs1b-olga"}
HTTP 200
[Captures]
org: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "cs1b-ana"}
HTTP 200
[Captures]
ana: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "cs1b-ben"}
HTTP 200
[Captures]
ben: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "cs1b-cris"}
HTTP 200
[Captures]
cris: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/jams
Authorization: Bearer {{org}}
{"slug": "cs1b-jam", "title": "AI usage", "theme": "x", "timeZone": "UTC", "aiPolicy": "allowed", "minRatings": 1, "aiUsageCriterion": {"enabled": true, "weight": 3}, "criteria": [{"key": "fun", "name": "Fun", "weight": 1}], "schedule": {"startsAt": "2027-03-02T12:00:00Z", "submissionDeadline": "2027-03-04T12:00:00Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 201

POST {{base_url}}/api/v1/jams/cs1b-jam/phase-transitions
Authorization: Bearer {{org}}
{"to": "registration"}
HTTP 200

POST {{base_url}}/api/v1/jams/cs1b-jam/teams
Authorization: Bearer {{ana}}
{"name": "AI Team"}
HTTP 201
[Captures]
ai_team: jsonpath "$.id"

POST {{base_url}}/api/v1/jams/cs1b-jam/teams
Authorization: Bearer {{ben}}
{"name": "Plain Team"}
HTTP 201
[Captures]
plain_team: jsonpath "$.id"

POST {{base_url}}/__test__/clock
{"now": "2027-03-03T09:00:00Z"}
HTTP 200

PUT {{base_url}}/api/v1/jams/cs1b-jam/teams/{{ai_team}}/submission
Authorization: Bearer {{ana}}
{"title": "Prompted", "buildUrl": "https://builds.example.test/ai", "sourceUrl": "https://code.example.test/ai", "aiDeclaration": {"used": true, "tools": ["code assistant"]}}
HTTP 201
[Captures]
ai_sub: jsonpath "$.id"

POST {{base_url}}/__test__/clock
{"advance": "PT1M"}
HTTP 200

PUT {{base_url}}/api/v1/jams/cs1b-jam/teams/{{plain_team}}/submission
Authorization: Bearer {{ben}}
{"title": "Handmade", "buildUrl": "https://builds.example.test/plain", "sourceUrl": "https://code.example.test/plain"}
HTTP 201
[Captures]
plain_sub: jsonpath "$.id"

POST {{base_url}}/__test__/clock
{"now": "2027-03-05T00:00:00Z"}
HTTP 200

POST {{base_url}}/api/v1/jams/cs1b-jam/phase-transitions
Authorization: Bearer {{org}}
{"to": "judging"}
HTTP 200

PUT {{base_url}}/api/v1/submissions/{{ai_sub}}/ratings/me
Authorization: Bearer {{cris}}
{"scores": {"fun": 4}}
HTTP 422
[Asserts]
jsonpath "$.code" == "criteria-mismatch"

PUT {{base_url}}/api/v1/submissions/{{ai_sub}}/ratings/me
Authorization: Bearer {{cris}}
{"scores": {"fun": 4, "ai-usage": 5}}
HTTP 201

PUT {{base_url}}/api/v1/submissions/{{plain_sub}}/ratings/me
Authorization: Bearer {{cris}}
{"scores": {"fun": 4, "ai-usage": 1}}
HTTP 422
[Asserts]
jsonpath "$.code" == "criteria-mismatch"

PUT {{base_url}}/api/v1/submissions/{{plain_sub}}/ratings/me
Authorization: Bearer {{cris}}
{"scores": {"fun": 4}}
HTTP 201
