# CS2-01 Judge types: guest judges weigh 3, staff judges 2 by default
POST {{base_url}}/__test__/reset
HTTP 204

POST {{base_url}}/api/v1/auth/demo-token
{"role": "judge", "handle": "cs2a-gina", "judgeType": "guest"}
HTTP 200
[Captures]
guest: jsonpath "$.accessToken"
[Asserts]
jsonpath "$.user.judgeType" == "guest"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "judge", "handle": "cs2a-sam"}
HTTP 200
[Captures]
staff: jsonpath "$.accessToken"
[Asserts]
jsonpath "$.user.judgeType" == "staff"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "cs2a-pia", "judgeType": "guest"}
HTTP 400
[Asserts]
jsonpath "$.code" == "validation-failed"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "organizer", "handle": "cs2a-olga"}
HTTP 200
[Captures]
org: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "cs2a-ana"}
HTTP 200
[Captures]
ana: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/jams
Authorization: Bearer {{org}}
{"slug": "cs2a-jam", "title": "Judge types", "theme": "x", "timeZone": "UTC", "aiPolicy": "allowed", "criteria": [{"key": "fun", "name": "Fun", "weight": 1}], "schedule": {"startsAt": "2027-03-02T12:00:00Z", "submissionDeadline": "2027-03-04T12:00:00Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 201
[Asserts]
jsonpath "$.judgeWeight" == 2
jsonpath "$.judgeWeights.staff" == 2
jsonpath "$.judgeWeights.guest" == 3

POST {{base_url}}/api/v1/jams/cs2a-jam/phase-transitions
Authorization: Bearer {{org}}
{"to": "registration"}
HTTP 200

POST {{base_url}}/api/v1/jams/cs2a-jam/teams
Authorization: Bearer {{ana}}
{"name": "Pixel Foxes"}
HTTP 201
[Captures]
team_id: jsonpath "$.id"

POST {{base_url}}/__test__/clock
{"now": "2027-03-03T09:00:00Z"}
HTTP 200

PUT {{base_url}}/api/v1/jams/cs2a-jam/teams/{{team_id}}/submission
Authorization: Bearer {{ana}}
{"title": "Fox Trot", "buildUrl": "https://builds.example.test/fox", "sourceUrl": "https://code.example.test/fox"}
HTTP 201
[Captures]
sub_id: jsonpath "$.id"

POST {{base_url}}/__test__/clock
{"now": "2027-03-05T00:00:00Z"}
HTTP 200

POST {{base_url}}/api/v1/jams/cs2a-jam/phase-transitions
Authorization: Bearer {{org}}
{"to": "judging"}
HTTP 200

PUT {{base_url}}/api/v1/submissions/{{sub_id}}/ratings/me
Authorization: Bearer {{guest}}
{"scores": {"fun": 5}}
HTTP 201
[Asserts]
jsonpath "$.weight" == 3

PUT {{base_url}}/api/v1/submissions/{{sub_id}}/ratings/me
Authorization: Bearer {{staff}}
{"scores": {"fun": 4}}
HTTP 201
[Asserts]
jsonpath "$.weight" == 2

# a jam created with only judgeWeight keeps guest at 3
POST {{base_url}}/api/v1/jams
Authorization: Bearer {{org}}
{"slug": "cs2a-legacy", "title": "Legacy weight", "theme": "x", "timeZone": "UTC", "judgeWeight": 5, "criteria": [{"key": "fun", "name": "Fun", "weight": 1}], "schedule": {"startsAt": "2027-03-06T12:00:00Z", "submissionDeadline": "2027-03-07T12:00:00Z", "judgingEndsAt": "2027-03-09T12:00:00Z"}}
HTTP 201
[Asserts]
jsonpath "$.judgeWeight" == 5
jsonpath "$.judgeWeights.staff" == 5
jsonpath "$.judgeWeights.guest" == 3
