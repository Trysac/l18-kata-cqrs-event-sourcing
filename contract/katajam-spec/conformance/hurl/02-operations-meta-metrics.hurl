# KJ-02 Operations: kata metadata and Prometheus metrics (domain.md §9)
POST {{base_url}}/__test__/reset
HTTP 204

GET {{base_url}}/api/v1/meta
[Options]
retry: 10
retry-interval: 200
HTTP 200
[Asserts]
jsonpath "$.kata" isString
jsonpath "$.architecture" matches "^(reference|layered|hexagonal-ddd|cqrs-event-sourcing|event-driven-microservices|micro-frontends|rendering)$"
jsonpath "$.specVersion" matches "^1\\.\\d+\\.\\d+$"
jsonpath "$.consistency" matches "^(strong|eventual)$"
jsonpath "$.changeScenarios" isCollection

GET {{base_url}}/metrics
HTTP 200
[Asserts]
header "Content-Type" contains "text/plain"
body contains "katajam_build_info"
body contains "http_server_requests_total"
