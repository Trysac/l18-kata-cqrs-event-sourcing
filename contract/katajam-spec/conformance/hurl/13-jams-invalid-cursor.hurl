# KJ-13 Jams: forged cursors and out-of-range limits are rejected
POST {{base_url}}/__test__/reset
HTTP 204

GET {{base_url}}/api/v1/jams?cursor=eyJrIjoxfQ.forged
[Options]
retry: 10
retry-interval: 200
HTTP 400
[Asserts]
header "Content-Type" contains "application/problem+json"
jsonpath "$.code" == "invalid-cursor"

GET {{base_url}}/api/v1/jams?limit=0
[Options]
retry: 10
retry-interval: 200
HTTP 400
[Asserts]
jsonpath "$.code" == "validation-failed"

GET {{base_url}}/api/v1/jams?limit=101
[Options]
retry: 10
retry-interval: 200
HTTP 400
[Asserts]
jsonpath "$.code" == "validation-failed"
