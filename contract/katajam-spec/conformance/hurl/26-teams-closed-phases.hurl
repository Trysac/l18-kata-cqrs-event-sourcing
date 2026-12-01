# KJ-26 I3: teams change only in registration or running (409 team-registration-closed)
POST {{base_url}}/__test__/reset
HTTP 204

POST {{base_url}}/api/v1/auth/demo-token
{"role": "organizer", "handle": "kj26-olga"}
HTTP 200
[Captures]
org: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj26-ana"}
HTTP 200
[Captures]
ana: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj26-ben"}
HTTP 200
[Captures]
ben: jsonpath "$.accessToken"
ben_id: jsonpath "$.user.id"

POST {{base_url}}/api/v1/jams
Authorization: Bearer {{org}}
{"slug": "kj26-jam", "title": "Closed", "theme": "x", "timeZone": "UTC", "criteria": [{"key": "fun", "name": "Fun", "weight": 1}], "schedule": {"startsAt": "2027-03-02T12:00:00Z", "submissionDeadline": "2027-03-04T12:00:00Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 201

# draft
POST {{base_url}}/api/v1/jams/kj26-jam/teams
Authorization: Bearer {{ana}}
{"name": "Too Early"}
HTTP 409
[Asserts]
jsonpath "$.code" == "team-registration-closed"

POST {{base_url}}/api/v1/jams/kj26-jam/phase-transitions
Authorization: Bearer {{org}}
{"to": "registration"}
HTTP 200

POST {{base_url}}/api/v1/jams/kj26-jam/teams
Authorization: Bearer {{ana}}
{"name": "On Time"}
HTTP 201
[Captures]
team_id: jsonpath "$.id"

# running (scheduled start) still accepts members
POST {{base_url}}/__test__/clock
{"now": "2027-03-03T00:00:00Z"}
HTTP 200

POST {{base_url}}/api/v1/teams/{{team_id}}/members
Authorization: Bearer {{ben}}
{"participantId": "{{ben_id}}"}
HTTP 200

# after deadline + grace: submissions_closed
POST {{base_url}}/__test__/clock
{"now": "2027-03-05T00:00:00Z"}
HTTP 200

DELETE {{base_url}}/api/v1/teams/{{team_id}}/members/{{ben_id}}
Authorization: Bearer {{ben}}
HTTP 409
[Asserts]
jsonpath "$.code" == "team-registration-closed"
