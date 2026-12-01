# KJ-28 Teams: judges and organizers cannot form or join teams (403)
POST {{base_url}}/__test__/reset
HTTP 204

POST {{base_url}}/api/v1/auth/demo-token
{"role": "organizer", "handle": "kj28-olga"}
HTTP 200
[Captures]
org: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "judge", "handle": "kj28-jude"}
HTTP 200
[Captures]
judge: jsonpath "$.accessToken"
judge_id: jsonpath "$.user.id"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj28-ana"}
HTTP 200
[Captures]
ana: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/jams
Authorization: Bearer {{org}}
{"slug": "kj28-jam", "title": "Roles", "theme": "x", "timeZone": "UTC", "criteria": [{"key": "fun", "name": "Fun", "weight": 1}], "schedule": {"startsAt": "2027-03-02T12:00:00Z", "submissionDeadline": "2027-03-04T12:00:00Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 201

POST {{base_url}}/api/v1/jams/kj28-jam/phase-transitions
Authorization: Bearer {{org}}
{"to": "registration"}
HTTP 200

POST {{base_url}}/api/v1/jams/kj28-jam/teams
Authorization: Bearer {{judge}}
{"name": "Judges United"}
HTTP 403

POST {{base_url}}/api/v1/jams/kj28-jam/teams
Authorization: Bearer {{org}}
{"name": "Organizers"}
HTTP 403

POST {{base_url}}/api/v1/jams/kj28-jam/teams
Authorization: Bearer {{ana}}
{"name": "Pixel Foxes"}
HTTP 201
[Captures]
team_id: jsonpath "$.id"

# the captain cannot add a judge
POST {{base_url}}/api/v1/teams/{{team_id}}/members
Authorization: Bearer {{ana}}
{"participantId": "{{judge_id}}"}
HTTP 403
