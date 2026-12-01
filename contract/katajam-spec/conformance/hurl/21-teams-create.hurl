# KJ-21 Teams: the creator becomes captain and first member (I3)
POST {{base_url}}/__test__/reset
HTTP 204

POST {{base_url}}/api/v1/auth/demo-token
{"role": "organizer", "handle": "kj21-olga"}
HTTP 200
[Captures]
org: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj21-ana"}
HTTP 200
[Captures]
ana: jsonpath "$.accessToken"
ana_id: jsonpath "$.user.id"

POST {{base_url}}/api/v1/jams
Authorization: Bearer {{org}}
{"slug": "kj21-jam", "title": "Teams", "theme": "x", "timeZone": "UTC", "criteria": [{"key": "fun", "name": "Fun", "weight": 1}], "schedule": {"startsAt": "2027-03-02T12:00:00Z", "submissionDeadline": "2027-03-04T12:00:00Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 201

POST {{base_url}}/api/v1/jams/kj21-jam/phase-transitions
Authorization: Bearer {{org}}
{"to": "registration"}
HTTP 200

POST {{base_url}}/api/v1/jams/kj21-jam/teams
Authorization: Bearer {{ana}}
{"name": "Pixel Foxes"}
HTTP 201
[Captures]
team_id: jsonpath "$.id"
[Asserts]
header "Location" == "/api/v1/teams/{{team_id}}"
jsonpath "$.jamSlug" == "kj21-jam"
jsonpath "$.name" == "Pixel Foxes"
jsonpath "$.captainId" == "{{ana_id}}"
jsonpath "$.members" count == 1
jsonpath "$.members[0].participantId" == "{{ana_id}}"
jsonpath "$.members[0].handle" == "kj21-ana"

GET {{base_url}}/api/v1/teams/{{team_id}}
[Options]
retry: 10
retry-interval: 200
HTTP 200
[Asserts]
jsonpath "$.members" count == 1

# Team names are validated by schema
POST {{base_url}}/api/v1/jams/kj21-jam/teams
Authorization: Bearer {{ana}}
{"name": ""}
HTTP 400
[Asserts]
jsonpath "$.errors[0].pointer" == "/name"
