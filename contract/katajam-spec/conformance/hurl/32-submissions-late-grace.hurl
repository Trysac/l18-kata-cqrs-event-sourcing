# KJ-32 I4: on time up to the deadline (inclusive); late: true within the grace period
POST {{base_url}}/__test__/reset
HTTP 204

POST {{base_url}}/api/v1/auth/demo-token
{"role": "organizer", "handle": "kj32-olga"}
HTTP 200
[Captures]
org: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj32-ana"}
HTTP 200
[Captures]
ana: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj32-ben"}
HTTP 200
[Captures]
ben: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/jams
Authorization: Bearer {{org}}
{"slug": "kj32-jam", "title": "Late", "theme": "x", "timeZone": "UTC", "aiPolicy": "allowed", "graceMinutes": 30, "criteria": [{"key": "fun", "name": "Fun", "weight": 1}], "schedule": {"startsAt": "2027-03-02T12:00:00Z", "submissionDeadline": "2027-03-04T12:00:00Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 201

POST {{base_url}}/api/v1/jams/kj32-jam/phase-transitions
Authorization: Bearer {{org}}
{"to": "registration"}
HTTP 200

POST {{base_url}}/api/v1/jams/kj32-jam/teams
Authorization: Bearer {{ana}}
{"name": "Pixel Foxes"}
HTTP 201
[Captures]
foxes: jsonpath "$.id"

POST {{base_url}}/api/v1/jams/kj32-jam/teams
Authorization: Bearer {{ben}}
{"name": "Byte Owls"}
HTTP 201
[Captures]
owls: jsonpath "$.id"

# exactly at the deadline: on time
POST {{base_url}}/__test__/clock
{"now": "2027-03-04T12:00:00Z"}
HTTP 200

PUT {{base_url}}/api/v1/jams/kj32-jam/teams/{{foxes}}/submission
Authorization: Bearer {{ana}}
{"title": "Right on time", "buildUrl": "https://builds.example.test/a", "sourceUrl": "https://code.example.test/a"}
HTTP 201
[Asserts]
jsonpath "$.late" == false

# ten minutes into the grace period: accepted, late
POST {{base_url}}/__test__/clock
{"now": "2027-03-04T12:10:00Z"}
HTTP 200

PUT {{base_url}}/api/v1/jams/kj32-jam/teams/{{owls}}/submission
Authorization: Bearer {{ben}}
{"title": "Photo finish", "buildUrl": "https://builds.example.test/b", "sourceUrl": "https://code.example.test/b"}
HTTP 201
[Asserts]
jsonpath "$.late" == true
jsonpath "$.status" == "open"

# a late revision makes the latest version late
PUT {{base_url}}/api/v1/jams/kj32-jam/teams/{{foxes}}/submission
Authorization: Bearer {{ana}}
{"title": "Right on time (fix)", "buildUrl": "https://builds.example.test/a2", "sourceUrl": "https://code.example.test/a"}
HTTP 200
[Asserts]
jsonpath "$.version" == 2
jsonpath "$.late" == true

# last instant of the grace period is still accepted
POST {{base_url}}/__test__/clock
{"now": "2027-03-04T12:30:00Z"}
HTTP 200

PUT {{base_url}}/api/v1/jams/kj32-jam/teams/{{owls}}/submission
Authorization: Bearer {{ben}}
{"title": "Photo finish (final)", "buildUrl": "https://builds.example.test/b2", "sourceUrl": "https://code.example.test/b"}
HTTP 200
[Asserts]
jsonpath "$.late" == true
jsonpath "$.version" == 2
