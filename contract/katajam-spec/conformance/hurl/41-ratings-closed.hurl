# KJ-41 I6: ratings are accepted and withdrawn only during judging (409 rating-closed)
POST {{base_url}}/__test__/reset
HTTP 204

POST {{base_url}}/api/v1/auth/demo-token
{"role": "organizer", "handle": "kj41-olga"}
HTTP 200
[Captures]
org: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj41-ana"}
HTTP 200
[Captures]
ana: jsonpath "$.accessToken"
ana_id: jsonpath "$.user.id"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj41-ben"}
HTTP 200
[Captures]
ben: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj41-cris"}
HTTP 200
[Captures]
cris: jsonpath "$.accessToken"
cris_id: jsonpath "$.user.id"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "judge", "handle": "kj41-jude"}
HTTP 200
[Captures]
jude: jsonpath "$.accessToken"
jude_id: jsonpath "$.user.id"

POST {{base_url}}/api/v1/jams
Authorization: Bearer {{org}}
{"slug": "kj41-jam", "title": "Judging", "theme": "Echoes", "timeZone": "UTC", "aiPolicy": "allowed", "criteria": [{"key": "fun", "name": "Fun", "weight": 2}, {"key": "art", "name": "Art", "weight": 1}], "schedule": {"startsAt": "2027-03-02T12:00:00Z", "submissionDeadline": "2027-03-04T12:00:00Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 201

POST {{base_url}}/api/v1/jams/kj41-jam/phase-transitions
Authorization: Bearer {{org}}
{"to": "registration"}
HTTP 200

POST {{base_url}}/api/v1/jams/kj41-jam/teams
Authorization: Bearer {{ana}}
{"name": "Pixel Foxes"}
HTTP 201
[Captures]
foxes: jsonpath "$.id"

POST {{base_url}}/api/v1/jams/kj41-jam/teams
Authorization: Bearer {{ben}}
{"name": "Byte Owls"}
HTTP 201
[Captures]
owls: jsonpath "$.id"

POST {{base_url}}/__test__/clock
{"now": "2027-03-03T09:00:00Z"}
HTTP 200

PUT {{base_url}}/api/v1/jams/kj41-jam/teams/{{foxes}}/submission
Authorization: Bearer {{ana}}
{"title": "Fox Trot", "buildUrl": "https://builds.example.test/fox", "sourceUrl": "https://code.example.test/fox"}
HTTP 201
[Captures]
fox_sub: jsonpath "$.id"

POST {{base_url}}/__test__/clock
{"advance": "PT1M"}
HTTP 200

PUT {{base_url}}/api/v1/jams/kj41-jam/teams/{{owls}}/submission
Authorization: Bearer {{ben}}
{"title": "Owl Night", "buildUrl": "https://builds.example.test/owl", "sourceUrl": "https://code.example.test/owl"}
HTTP 201
[Captures]
owl_sub: jsonpath "$.id"

POST {{base_url}}/__test__/clock
{"now": "2027-03-05T00:00:00Z"}
HTTP 200

POST {{base_url}}/api/v1/jams/kj41-jam/phase-transitions
Authorization: Bearer {{org}}
{"to": "judging"}
HTTP 200
[Asserts]
jsonpath "$.phase" == "judging"

PUT {{base_url}}/api/v1/submissions/{{fox_sub}}/ratings/me
Authorization: Bearer {{cris}}
{"scores": {"fun": 4, "art": 4}}
HTTP 201

DELETE {{base_url}}/api/v1/submissions/{{fox_sub}}/ratings/me
Authorization: Bearer {{cris}}
HTTP 204

DELETE {{base_url}}/api/v1/submissions/{{fox_sub}}/ratings/me
Authorization: Bearer {{cris}}
HTTP 404

PUT {{base_url}}/api/v1/submissions/{{fox_sub}}/ratings/me
Authorization: Bearer {{cris}}
{"scores": {"fun": 2, "art": 2}}
HTTP 201

PUT {{base_url}}/api/v1/submissions/{{owl_sub}}/ratings/me
Authorization: Bearer {{jude}}
{"scores": {"fun": 3, "art": 3}}
HTTP 201

# judging ends at 2027-03-08T12:00:00Z: results
POST {{base_url}}/__test__/clock
{"now": "2027-03-08T12:00:00Z"}
HTTP 200

PUT {{base_url}}/api/v1/submissions/{{owl_sub}}/ratings/me
Authorization: Bearer {{cris}}
{"scores": {"fun": 5, "art": 5}}
HTTP 409
[Asserts]
jsonpath "$.code" == "rating-closed"

DELETE {{base_url}}/api/v1/submissions/{{fox_sub}}/ratings/me
Authorization: Bearer {{cris}}
HTTP 409
[Asserts]
jsonpath "$.code" == "rating-closed"

POST {{base_url}}/api/v1/conflicts
Authorization: Bearer {{cris}}
{"submissionId": "{{owl_sub}}"}
HTTP 409
[Asserts]
jsonpath "$.code" == "rating-closed"
