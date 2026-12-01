# KJ-11 Jams: slugs are unique (409 slug-taken)
POST {{base_url}}/__test__/reset
HTTP 204

POST {{base_url}}/api/v1/auth/demo-token
{"role": "organizer", "handle": "kj11-olga"}
HTTP 200
[Captures]
org: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/jams
Authorization: Bearer {{org}}
{"slug": "kj11-jam", "title": "First", "theme": "Echoes", "timeZone": "UTC", "criteria": [{"key": "fun", "name": "Fun", "weight": 1}], "schedule": {"startsAt": "2027-03-02T12:00:00Z", "submissionDeadline": "2027-03-04T12:00:00Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 201

POST {{base_url}}/api/v1/jams
Authorization: Bearer {{org}}
{"slug": "kj11-jam", "title": "Second", "theme": "Echoes", "timeZone": "UTC", "criteria": [{"key": "fun", "name": "Fun", "weight": 1}], "schedule": {"startsAt": "2027-03-02T12:00:00Z", "submissionDeadline": "2027-03-04T12:00:00Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 409
[Asserts]
jsonpath "$.code" == "slug-taken"

GET {{base_url}}/api/v1/jams/kj11-jam
[Options]
retry: 10
retry-interval: 200
HTTP 200
[Asserts]
jsonpath "$.title" == "First"
