# KJ-23 Teams: a participant joins by themself or is added by the captain; nobody else may add
POST {{base_url}}/__test__/reset
HTTP 204

POST {{base_url}}/api/v1/auth/demo-token
{"role": "organizer", "handle": "kj23-olga"}
HTTP 200
[Captures]
org: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj23-ana"}
HTTP 200
[Captures]
ana: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj23-ben"}
HTTP 200
[Captures]
ben: jsonpath "$.accessToken"
ben_id: jsonpath "$.user.id"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj23-cris"}
HTTP 200
[Captures]
cris: jsonpath "$.accessToken"
cris_id: jsonpath "$.user.id"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj23-dani"}
HTTP 200
[Captures]
dani_id: jsonpath "$.user.id"

POST {{base_url}}/api/v1/jams
Authorization: Bearer {{org}}
{"slug": "kj23-jam", "title": "Join", "theme": "x", "timeZone": "UTC", "criteria": [{"key": "fun", "name": "Fun", "weight": 1}], "schedule": {"startsAt": "2027-03-02T12:00:00Z", "submissionDeadline": "2027-03-04T12:00:00Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 201

POST {{base_url}}/api/v1/jams/kj23-jam/phase-transitions
Authorization: Bearer {{org}}
{"to": "registration"}
HTTP 200

POST {{base_url}}/api/v1/jams/kj23-jam/teams
Authorization: Bearer {{ana}}
{"name": "Pixel Foxes"}
HTTP 201
[Captures]
team_id: jsonpath "$.id"

# self join
POST {{base_url}}/api/v1/teams/{{team_id}}/members
Authorization: Bearer {{ben}}
{"participantId": "{{ben_id}}"}
HTTP 200
[Asserts]
jsonpath "$.members" count == 2

# the captain adds someone
POST {{base_url}}/api/v1/teams/{{team_id}}/members
Authorization: Bearer {{ana}}
{"participantId": "{{cris_id}}"}
HTTP 200
[Asserts]
jsonpath "$.members" count == 3
jsonpath "$.members[2].participantId" == "{{cris_id}}"

# a plain member cannot add others
POST {{base_url}}/api/v1/teams/{{team_id}}/members
Authorization: Bearer {{cris}}
{"participantId": "{{dani_id}}"}
HTTP 403
[Asserts]
jsonpath "$.code" == "forbidden"

# unknown participant
POST {{base_url}}/api/v1/teams/{{team_id}}/members
Authorization: Bearer {{ana}}
{"participantId": "usr_nobody"}
HTTP 404
