# CS1-01 The ai-usage criterion is appended with its own weight; the key is reserved
POST {{base_url}}/__test__/reset
HTTP 204

POST {{base_url}}/api/v1/auth/demo-token
{"role": "organizer", "handle": "cs1a-olga"}
HTTP 200
[Captures]
org: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/jams
Authorization: Bearer {{org}}
{"slug": "cs1a-jam", "title": "AI friendly", "theme": "x", "timeZone": "UTC", "aiPolicy": "allowed", "aiUsageCriterion": {"enabled": true, "weight": 3}, "criteria": [{"key": "fun", "name": "Fun", "weight": 2}, {"key": "art", "name": "Art", "weight": 1}], "schedule": {"startsAt": "2027-03-02T12:00:00Z", "submissionDeadline": "2027-03-04T12:00:00Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 201
[Asserts]
jsonpath "$.criteria" count == 3
jsonpath "$.criteria[2].key" == "ai-usage"
jsonpath "$.criteria[2].name" == "AI usage"
jsonpath "$.criteria[2].weight" == 3
jsonpath "$.aiUsageCriterion.enabled" == true

GET {{base_url}}/api/v1/jams/cs1a-jam
[Options]
retry: 10
retry-interval: 200
HTTP 200
[Asserts]
jsonpath "$.criteria[2].key" == "ai-usage"

POST {{base_url}}/api/v1/jams
Authorization: Bearer {{org}}
{"slug": "cs1a-reserved", "title": "Reserved key", "theme": "x", "timeZone": "UTC", "criteria": [{"key": "ai-usage", "name": "Sneaky", "weight": 1}], "schedule": {"startsAt": "2027-03-02T12:00:00Z", "submissionDeadline": "2027-03-04T12:00:00Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 422
[Asserts]
jsonpath "$.code" == "reserved-criterion-key"

# disabled: nothing is added
POST {{base_url}}/api/v1/jams
Authorization: Bearer {{org}}
{"slug": "cs1a-off", "title": "No AI criterion", "theme": "x", "timeZone": "UTC", "aiUsageCriterion": {"enabled": false, "weight": 3}, "criteria": [{"key": "fun", "name": "Fun", "weight": 1}], "schedule": {"startsAt": "2027-03-02T12:00:00Z", "submissionDeadline": "2027-03-04T12:00:00Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 201
[Asserts]
jsonpath "$.criteria" count == 1
