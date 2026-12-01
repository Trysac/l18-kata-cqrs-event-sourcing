# CS5-01 I9: Self-deletion pseudonymizes the profile, frees the handle and revokes tokens
POST {{base_url}}/__test__/reset
HTTP 204

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "cs5a-ana"}
HTTP 200
[Captures]
ana: jsonpath "$.accessToken"
ana_id: jsonpath "$.user.id"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "cs5a-ben"}
HTTP 200
[Captures]
ben: jsonpath "$.accessToken"

DELETE {{base_url}}/api/v1/participants/{{ana_id}}
Authorization: Bearer {{ben}}
HTTP 403

DELETE {{base_url}}/api/v1/participants/{{ana_id}}
Authorization: Bearer {{ana}}
HTTP 204

GET {{base_url}}/api/v1/participants/{{ana_id}}
[Options]
retry: 10
retry-interval: 200
HTTP 200
[Asserts]
jsonpath "$.deleted" == true
jsonpath "$.handle" matches "^deleted-[0-9a-f]{8}$"
jsonpath "$.handle" != "cs5a-ana"

# the old token no longer works
POST {{base_url}}/api/v1/conflicts
Authorization: Bearer {{ana}}
{"submissionId": "sub_any"}
HTTP 401

DELETE {{base_url}}/api/v1/participants/{{ana_id}}
Authorization: Bearer {{ana}}
HTTP 401

# the pseudonym prefix is reserved: nobody can register a deleted-* handle
POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "deleted-1a2b3c4d"}
HTTP 400
[Asserts]
jsonpath "$.errors[0].pointer" == "/handle"

# the handle is free again and maps to a new user
POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "cs5a-ana"}
HTTP 200
[Asserts]
jsonpath "$.user.id" != "{{ana_id}}"
jsonpath "$.user.deleted" == false

GET {{base_url}}/__test__/events
[Options]
retry: 10
retry-interval: 200
HTTP 200
[Asserts]
jsonpath "$.data[*].event.type" contains "dev.katajam.teams.ParticipantDeleted.v1"
