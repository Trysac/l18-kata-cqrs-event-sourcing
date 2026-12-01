# KJ-25 I3: a team holds at most maxTeamSize members (409 team-full)
POST {{base_url}}/__test__/reset
HTTP 204

POST {{base_url}}/api/v1/auth/demo-token
{"role": "organizer", "handle": "kj25-olga"}
HTTP 200
[Captures]
org: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj25-ana"}
HTTP 200
[Captures]
ana: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj25-ben"}
HTTP 200
[Captures]
ben: jsonpath "$.accessToken"
ben_id: jsonpath "$.user.id"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj25-cris"}
HTTP 200
[Captures]
cris: jsonpath "$.accessToken"
cris_id: jsonpath "$.user.id"

POST {{base_url}}/api/v1/jams
Authorization: Bearer {{org}}
{"slug": "kj25-jam", "title": "Small teams", "theme": "x", "timeZone": "UTC", "maxTeamSize": 2, "criteria": [{"key": "fun", "name": "Fun", "weight": 1}], "schedule": {"startsAt": "2027-03-02T12:00:00Z", "submissionDeadline": "2027-03-04T12:00:00Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 201

POST {{base_url}}/api/v1/jams/kj25-jam/phase-transitions
Authorization: Bearer {{org}}
{"to": "registration"}
HTTP 200

POST {{base_url}}/api/v1/jams/kj25-jam/teams
Authorization: Bearer {{ana}}
{"name": "Duo"}
HTTP 201
[Captures]
team_id: jsonpath "$.id"

POST {{base_url}}/api/v1/teams/{{team_id}}/members
Authorization: Bearer {{ben}}
{"participantId": "{{ben_id}}"}
HTTP 200

POST {{base_url}}/api/v1/teams/{{team_id}}/members
Authorization: Bearer {{cris}}
{"participantId": "{{cris_id}}"}
HTTP 409
[Asserts]
jsonpath "$.code" == "team-full"

GET {{base_url}}/api/v1/teams/{{team_id}}
[Options]
retry: 10
retry-interval: 200
HTTP 200
[Asserts]
jsonpath "$.members" count == 2
