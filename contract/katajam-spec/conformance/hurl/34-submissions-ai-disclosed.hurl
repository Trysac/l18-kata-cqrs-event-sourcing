# KJ-34 I5: with aiPolicy disclosed the AI declaration is mandatory (422 ai-declaration-required)
POST {{base_url}}/__test__/reset
HTTP 204

POST {{base_url}}/api/v1/auth/demo-token
{"role": "organizer", "handle": "kj34-olga"}
HTTP 200
[Captures]
org: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj34-ana"}
HTTP 200
[Captures]
ana: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/jams
Authorization: Bearer {{org}}
{"slug": "kj34-jam", "title": "Disclosed", "theme": "x", "timeZone": "UTC", "aiPolicy": "disclosed", "criteria": [{"key": "fun", "name": "Fun", "weight": 1}], "schedule": {"startsAt": "2027-03-02T12:00:00Z", "submissionDeadline": "2027-03-04T12:00:00Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 201

POST {{base_url}}/api/v1/jams/kj34-jam/phase-transitions
Authorization: Bearer {{org}}
{"to": "registration"}
HTTP 200

POST {{base_url}}/api/v1/jams/kj34-jam/teams
Authorization: Bearer {{ana}}
{"name": "Pixel Foxes"}
HTTP 201
[Captures]
team_id: jsonpath "$.id"

POST {{base_url}}/__test__/clock
{"now": "2027-03-03T09:00:00Z"}
HTTP 200

PUT {{base_url}}/api/v1/jams/kj34-jam/teams/{{team_id}}/submission
Authorization: Bearer {{ana}}
{"title": "Silent", "buildUrl": "https://builds.example.test/a", "sourceUrl": "https://code.example.test/a"}
HTTP 422
[Asserts]
header "Content-Type" contains "application/problem+json"
jsonpath "$.code" == "ai-declaration-required"

PUT {{base_url}}/api/v1/jams/kj34-jam/teams/{{team_id}}/submission
Authorization: Bearer {{ana}}
{"title": "Honest", "buildUrl": "https://builds.example.test/a", "sourceUrl": "https://code.example.test/a", "aiDeclaration": {"used": true, "tools": ["code assistant", "image model"], "notes": "Sprites upscaled"}}
HTTP 201
[Asserts]
jsonpath "$.aiDeclaration.used" == true
jsonpath "$.aiDeclaration.tools" count == 2
jsonpath "$.aiDeclaration.notes" == "Sprites upscaled"

# "no AI" is also a declaration
PUT {{base_url}}/api/v1/jams/kj34-jam/teams/{{team_id}}/submission
Authorization: Bearer {{ana}}
{"title": "Honest", "buildUrl": "https://builds.example.test/a", "sourceUrl": "https://code.example.test/a", "aiDeclaration": {"used": false, "tools": []}}
HTTP 200
[Asserts]
jsonpath "$.aiDeclaration.used" == false
