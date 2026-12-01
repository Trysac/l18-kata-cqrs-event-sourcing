# KJ-03 Test mode: injectable domain clock (domain.md §9)
POST {{base_url}}/__test__/reset
HTTP 204

GET {{base_url}}/__test__/clock
HTTP 200
[Asserts]
jsonpath "$.now" == "2027-03-01T12:00:00Z"

POST {{base_url}}/__test__/clock
{"advance": "P1DT2H30M"}
HTTP 200
[Asserts]
jsonpath "$.now" == "2027-03-02T14:30:00Z"

POST {{base_url}}/__test__/clock
{"now": "2027-04-01T08:00:00-05:00"}
HTTP 200
[Asserts]
jsonpath "$.now" == "2027-04-01T13:00:00Z"

POST {{base_url}}/__test__/clock
{"advance": "not-a-duration"}
HTTP 400
[Asserts]
header "Content-Type" contains "application/problem+json"
jsonpath "$.code" == "validation-failed"

# Reset restores the fixed start of the clock.
POST {{base_url}}/__test__/reset
HTTP 204

GET {{base_url}}/__test__/clock
HTTP 200
[Asserts]
jsonpath "$.now" == "2027-03-01T12:00:00Z"
