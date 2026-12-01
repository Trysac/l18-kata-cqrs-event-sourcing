# KJ-27 Teams: members leave (204); captaincy passes on; former members still cannot rate their old team (I6)
POST {{base_url}}/__test__/reset
HTTP 204

POST {{base_url}}/api/v1/auth/demo-token
{"role": "organizer", "handle": "kj27-olga"}
HTTP 200
[Captures]
org: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj27-ana"}
HTTP 200
[Captures]
ana: jsonpath "$.accessToken"
ana_id: jsonpath "$.user.id"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj27-ben"}
HTTP 200
[Captures]
ben: jsonpath "$.accessToken"
ben_id: jsonpath "$.user.id"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj27-cris"}
HTTP 200
[Captures]
cris: jsonpath "$.accessToken"
cris_id: jsonpath "$.user.id"

POST {{base_url}}/api/v1/jams
Authorization: Bearer {{org}}
{"slug": "kj27-jam", "title": "Leave", "theme": "x", "timeZone": "UTC", "criteria": [{"key": "fun", "name": "Fun", "weight": 1}], "schedule": {"startsAt": "2027-03-02T12:00:00Z", "submissionDeadline": "2027-03-04T12:00:00Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 201

POST {{base_url}}/api/v1/jams/kj27-jam/phase-transitions
Authorization: Bearer {{org}}
{"to": "registration"}
HTTP 200

POST {{base_url}}/api/v1/jams/kj27-jam/teams
Authorization: Bearer {{ana}}
{"name": "Pixel Foxes"}
HTTP 201
[Captures]
foxes: jsonpath "$.id"

POST {{base_url}}/api/v1/teams/{{foxes}}/members
Authorization: Bearer {{ben}}
{"participantId": "{{ben_id}}"}
HTTP 200

POST {{base_url}}/api/v1/teams/{{foxes}}/members
Authorization: Bearer {{cris}}
{"participantId": "{{cris_id}}"}
HTTP 200

# ben may not remove cris (not captain)
DELETE {{base_url}}/api/v1/teams/{{foxes}}/members/{{cris_id}}
Authorization: Bearer {{ben}}
HTTP 403

# the captain leaves: ben (earliest remaining) becomes captain
DELETE {{base_url}}/api/v1/teams/{{foxes}}/members/{{ana_id}}
Authorization: Bearer {{ana}}
HTTP 204

GET {{base_url}}/api/v1/teams/{{foxes}}
[Options]
retry: 10
retry-interval: 200
HTTP 200
[Asserts]
jsonpath "$.captainId" == "{{ben_id}}"
jsonpath "$.members" count == 2

# the new captain removes cris
DELETE {{base_url}}/api/v1/teams/{{foxes}}/members/{{cris_id}}
Authorization: Bearer {{ben}}
HTTP 204

# ana, free again, forms another team
POST {{base_url}}/api/v1/jams/kj27-jam/teams
Authorization: Bearer {{ana}}
{"name": "Second Wind"}
HTTP 201

# removing a non-member is 404
DELETE {{base_url}}/api/v1/teams/{{foxes}}/members/{{cris_id}}
Authorization: Bearer {{ben}}
HTTP 404

# I6: ana left Pixel Foxes; she still may not rate its submission in judging
POST {{base_url}}/__test__/clock
{"now": "2027-03-03T09:00:00Z"}
HTTP 200

PUT {{base_url}}/api/v1/jams/kj27-jam/teams/{{foxes}}/submission
Authorization: Bearer {{ben}}
{"title": "Built together", "buildUrl": "https://builds.example.test/foxes", "sourceUrl": "https://code.example.test/foxes", "aiDeclaration": {"used": false, "tools": []}}
HTTP 201
[Captures]
foxes_sub: jsonpath "$.id"

POST {{base_url}}/__test__/clock
{"now": "2027-03-05T00:00:00Z"}
HTTP 200

POST {{base_url}}/api/v1/jams/kj27-jam/phase-transitions
Authorization: Bearer {{org}}
{"to": "judging"}
HTTP 200

PUT {{base_url}}/api/v1/submissions/{{foxes_sub}}/ratings/me
Authorization: Bearer {{ana}}
{"scores": {"fun": 5}}
HTTP 403
[Asserts]
jsonpath "$.code" == "self-rating-forbidden"

# cris was removed by the captain, also a former member
PUT {{base_url}}/api/v1/submissions/{{foxes_sub}}/ratings/me
Authorization: Bearer {{cris}}
{"scores": {"fun": 5}}
HTTP 403
[Asserts]
jsonpath "$.code" == "self-rating-forbidden"
