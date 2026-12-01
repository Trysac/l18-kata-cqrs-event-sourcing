# KJ-12 Jams: opaque cursor pagination, newest first ({data, nextCursor})
POST {{base_url}}/__test__/reset
HTTP 204

POST {{base_url}}/api/v1/auth/demo-token
{"role": "organizer", "handle": "kj12-olga"}
HTTP 200
[Captures]
org: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/jams
Authorization: Bearer {{org}}
{"slug": "kj12-alpha", "title": "Alpha", "theme": "x", "timeZone": "UTC", "criteria": [{"key": "fun", "name": "Fun", "weight": 1}], "schedule": {"startsAt": "2027-03-02T12:00:00Z", "submissionDeadline": "2027-03-04T12:00:00Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 201

POST {{base_url}}/__test__/clock
{"advance": "PT1M"}
HTTP 200

POST {{base_url}}/api/v1/jams
Authorization: Bearer {{org}}
{"slug": "kj12-bravo", "title": "Bravo", "theme": "x", "timeZone": "UTC", "criteria": [{"key": "fun", "name": "Fun", "weight": 1}], "schedule": {"startsAt": "2027-03-02T12:00:00Z", "submissionDeadline": "2027-03-04T12:00:00Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 201

POST {{base_url}}/__test__/clock
{"advance": "PT1M"}
HTTP 200

POST {{base_url}}/api/v1/jams
Authorization: Bearer {{org}}
{"slug": "kj12-charlie", "title": "Charlie", "theme": "x", "timeZone": "UTC", "criteria": [{"key": "fun", "name": "Fun", "weight": 1}], "schedule": {"startsAt": "2027-03-02T12:00:00Z", "submissionDeadline": "2027-03-04T12:00:00Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 201

GET {{base_url}}/api/v1/jams?limit=2
[Options]
retry: 10
retry-interval: 200
HTTP 200
[Captures]
next: jsonpath "$.nextCursor"
[Asserts]
jsonpath "$.data" count == 2
jsonpath "$.data[0].slug" == "kj12-charlie"
jsonpath "$.data[1].slug" == "kj12-bravo"
jsonpath "$.nextCursor" isString

GET {{base_url}}/api/v1/jams
[QueryStringParams]
limit: 2
cursor: {{next}}
HTTP 200
[Asserts]
jsonpath "$.data" count == 1
jsonpath "$.data[0].slug" == "kj12-alpha"
jsonpath "$.nextCursor" == null

GET {{base_url}}/api/v1/jams
[Options]
retry: 10
retry-interval: 200
HTTP 200
[Asserts]
jsonpath "$.data" count == 3
jsonpath "$.nextCursor" == null
