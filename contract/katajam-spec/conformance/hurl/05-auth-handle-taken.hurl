# KJ-05 Auth: a handle belongs to one role (409 handle-taken)
POST {{base_url}}/__test__/reset
HTTP 204

POST {{base_url}}/api/v1/auth/demo-token
{"role": "judge", "handle": "kj05-rosa"}
HTTP 200

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj05-rosa"}
HTTP 409
[Asserts]
header "Content-Type" contains "application/problem+json"
jsonpath "$.type" == "https://katajam.example/problems/handle-taken"
jsonpath "$.status" == 409
jsonpath "$.code" == "handle-taken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "superuser", "handle": "kj05-eve"}
HTTP 400
[Asserts]
jsonpath "$.code" == "validation-failed"
jsonpath "$.errors[0].pointer" == "/role"
