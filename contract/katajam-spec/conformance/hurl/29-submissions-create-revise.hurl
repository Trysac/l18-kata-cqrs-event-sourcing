# KJ-29 I4: one submission per team, created (201) then revised (200, version + 1)
POST {{base_url}}/__test__/reset
HTTP 204

POST {{base_url}}/api/v1/auth/demo-token
{"role": "organizer", "handle": "kj29-olga"}
HTTP 200
[Captures]
org: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj29-ana"}
HTTP 200
[Captures]
ana: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/jams
Authorization: Bearer {{org}}
{"slug": "kj29-jam", "title": "Submit", "theme": "x", "timeZone": "UTC", "aiPolicy": "allowed", "criteria": [{"key": "fun", "name": "Fun", "weight": 1}], "schedule": {"startsAt": "2027-03-02T12:00:00Z", "submissionDeadline": "2027-03-04T12:00:00Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 201

POST {{base_url}}/api/v1/jams/kj29-jam/phase-transitions
Authorization: Bearer {{org}}
{"to": "registration"}
HTTP 200

POST {{base_url}}/api/v1/jams/kj29-jam/teams
Authorization: Bearer {{ana}}
{"name": "Pixel Foxes"}
HTTP 201
[Captures]
team_id: jsonpath "$.id"

POST {{base_url}}/__test__/clock
{"now": "2027-03-03T10:00:00Z"}
HTTP 200

PUT {{base_url}}/api/v1/jams/kj29-jam/teams/{{team_id}}/submission
Authorization: Bearer {{ana}}
{"title": "Echo Chamber", "buildUrl": "https://builds.example.test/echo/v1", "sourceUrl": "https://code.example.test/echo"}
HTTP 201
[Captures]
sub_id: jsonpath "$.id"
[Asserts]
header "Location" == "/api/v1/submissions/{{sub_id}}"
jsonpath "$.version" == 1
jsonpath "$.late" == false
jsonpath "$.status" == "open"
jsonpath "$.teamId" == "{{team_id}}"
jsonpath "$.teamName" == "Pixel Foxes"
jsonpath "$.description" == ""
jsonpath "$.aiDeclaration.used" == false
jsonpath "$.aiDeclaration.tools" count == 0
jsonpath "$.createdAt" == "2027-03-03T10:00:00Z"

POST {{base_url}}/__test__/clock
{"advance": "PT2H"}
HTTP 200

PUT {{base_url}}/api/v1/jams/kj29-jam/teams/{{team_id}}/submission
Authorization: Bearer {{ana}}
{"title": "Echo Chamber", "description": "Now with sound", "buildUrl": "https://builds.example.test/echo/v2", "sourceUrl": "https://code.example.test/echo"}
HTTP 200
[Asserts]
jsonpath "$.id" == "{{sub_id}}"
jsonpath "$.version" == 2
jsonpath "$.buildUrl" == "https://builds.example.test/echo/v2"
jsonpath "$.createdAt" == "2027-03-03T10:00:00Z"
jsonpath "$.updatedAt" == "2027-03-03T12:00:00Z"

GET {{base_url}}/api/v1/submissions/{{sub_id}}
[Options]
retry: 10
retry-interval: 200
HTTP 200
[Asserts]
jsonpath "$.version" == 2
jsonpath "$.description" == "Now with sound"

# http URLs are rejected
PUT {{base_url}}/api/v1/jams/kj29-jam/teams/{{team_id}}/submission
Authorization: Bearer {{ana}}
{"title": "Echo Chamber", "buildUrl": "http://builds.example.test/echo", "sourceUrl": "https://code.example.test/echo"}
HTTP 400
[Asserts]
jsonpath "$.errors[0].pointer" == "/buildUrl"
