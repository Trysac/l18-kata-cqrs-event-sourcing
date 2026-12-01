# KJ-31 I4: submissions open only when the jam is running (409 submissions-not-open)
POST {{base_url}}/__test__/reset
HTTP 204

POST {{base_url}}/api/v1/auth/demo-token
{"role": "organizer", "handle": "kj31-olga"}
HTTP 200
[Captures]
org: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj31-ana"}
HTTP 200
[Captures]
ana: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/jams
Authorization: Bearer {{org}}
{"slug": "kj31-jam", "title": "Not open", "theme": "x", "timeZone": "UTC", "aiPolicy": "allowed", "criteria": [{"key": "fun", "name": "Fun", "weight": 1}], "schedule": {"startsAt": "2027-03-02T12:00:00Z", "submissionDeadline": "2027-03-04T12:00:00Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 201

POST {{base_url}}/api/v1/jams/kj31-jam/phase-transitions
Authorization: Bearer {{org}}
{"to": "registration"}
HTTP 200

POST {{base_url}}/api/v1/jams/kj31-jam/teams
Authorization: Bearer {{ana}}
{"name": "Pixel Foxes"}
HTTP 201
[Captures]
team_id: jsonpath "$.id"

PUT {{base_url}}/api/v1/jams/kj31-jam/teams/{{team_id}}/submission
Authorization: Bearer {{ana}}
{"title": "Too early", "buildUrl": "https://builds.example.test/x", "sourceUrl": "https://code.example.test/x"}
HTTP 409
[Asserts]
jsonpath "$.code" == "submissions-not-open"

# the team must belong to the jam in the path
PUT {{base_url}}/api/v1/jams/kj31-missing/teams/{{team_id}}/submission
Authorization: Bearer {{ana}}
{"title": "Wrong jam", "buildUrl": "https://builds.example.test/x", "sourceUrl": "https://code.example.test/x"}
HTTP 404
