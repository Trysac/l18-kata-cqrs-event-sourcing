# KJ-P1 Without KATAJAM_TEST_MODE the test endpoints do not exist (domain.md §9)
POST {{base_url}}/__test__/reset
HTTP 404

GET {{base_url}}/__test__/clock
HTTP 404

POST {{base_url}}/__test__/clock
{"advance": "P1D"}
HTTP 404

GET {{base_url}}/__test__/events
HTTP 404

GET {{base_url}}/__test__/fingerprint
HTTP 404

GET {{base_url}}/__test__/webhook-deliveries
HTTP 404

GET {{base_url}}/healthz
HTTP 200
