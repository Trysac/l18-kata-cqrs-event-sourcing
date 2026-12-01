# KJ-01 Operations: liveness, readiness and request ids (domain.md §9)
POST {{base_url}}/__test__/reset
HTTP 204

GET {{base_url}}/healthz
HTTP 200
[Asserts]
header "Content-Type" contains "application/json"
header "X-Request-Id" exists
jsonpath "$.status" == "ok"

GET {{base_url}}/readyz
HTTP 200
[Asserts]
jsonpath "$.status" == "ready"

# A valid incoming X-Request-Id is echoed back.
GET {{base_url}}/healthz
X-Request-Id: kj-01-request-0001
HTTP 200
[Asserts]
header "X-Request-Id" == "kj-01-request-0001"
