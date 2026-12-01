# KJ-24 I3: a participant belongs to one team per jam (409 already-in-team), but may join another jam
POST {{base_url}}/__test__/reset
HTTP 204

POST {{base_url}}/api/v1/auth/demo-token
{"role": "organizer", "handle": "kj24-olga"}
HTTP 200
[Captures]
org: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj24-ana"}
HTTP 200
[Captures]
ana: jsonpath "$.accessToken"
ana_id: jsonpath "$.user.id"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj24-ben"}
HTTP 200
[Captures]
ben: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/jams
Authorization: Bearer {{org}}
{"slug": "kj24-jam", "title": "One team", "theme": "x", "timeZone": "UTC", "criteria": [{"key": "fun", "name": "Fun", "weight": 1}], "schedule": {"startsAt": "2027-03-02T12:00:00Z", "submissionDeadline": "2027-03-04T12:00:00Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 201

POST {{base_url}}/api/v1/jams/kj24-jam/phase-transitions
Authorization: Bearer {{org}}
{"to": "registration"}
HTTP 200

POST {{base_url}}/api/v1/jams
Authorization: Bearer {{org}}
{"slug": "kj24-other", "title": "Other jam", "theme": "x", "timeZone": "UTC", "criteria": [{"key": "fun", "name": "Fun", "weight": 1}], "schedule": {"startsAt": "2027-03-02T12:00:00Z", "submissionDeadline": "2027-03-04T12:00:00Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 201

POST {{base_url}}/api/v1/jams/kj24-other/phase-transitions
Authorization: Bearer {{org}}
{"to": "registration"}
HTTP 200

POST {{base_url}}/api/v1/jams/kj24-jam/teams
Authorization: Bearer {{ana}}
{"name": "Pixel Foxes"}
HTTP 201

POST {{base_url}}/api/v1/jams/kj24-jam/teams
Authorization: Bearer {{ben}}
{"name": "Byte Owls"}
HTTP 201
[Captures]
owls: jsonpath "$.id"

# ana cannot create a second team in the same jam
POST {{base_url}}/api/v1/jams/kj24-jam/teams
Authorization: Bearer {{ana}}
{"name": "Second Team"}
HTTP 409
[Asserts]
jsonpath "$.code" == "already-in-team"

# nor join another team of the same jam
POST {{base_url}}/api/v1/teams/{{owls}}/members
Authorization: Bearer {{ana}}
{"participantId": "{{ana_id}}"}
HTTP 409
[Asserts]
jsonpath "$.code" == "already-in-team"

# a different jam is fine
POST {{base_url}}/api/v1/jams/kj24-other/teams
Authorization: Bearer {{ana}}
{"name": "Pixel Foxes"}
HTTP 201
