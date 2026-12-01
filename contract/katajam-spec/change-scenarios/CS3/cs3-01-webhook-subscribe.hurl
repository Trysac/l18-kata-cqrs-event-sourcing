# CS3-01 The owner subscribes a webhook; the secret is returned once
POST {{base_url}}/__test__/reset
HTTP 204

POST {{base_url}}/api/v1/auth/demo-token
{"role": "organizer", "handle": "cs3a-olga"}
HTTP 200
[Captures]
org: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "organizer", "handle": "cs3a-other"}
HTTP 200
[Captures]
other: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/jams
Authorization: Bearer {{org}}
{"slug": "cs3a-jam", "title": "Hooks", "theme": "x", "timeZone": "UTC", "criteria": [{"key": "fun", "name": "Fun", "weight": 1}], "schedule": {"startsAt": "2027-03-02T12:00:00Z", "submissionDeadline": "2027-03-04T12:00:00Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 201

POST {{base_url}}/api/v1/jams/cs3a-jam/webhooks
Authorization: Bearer {{org}}
{"url": "https://hooks.example.test/katajam", "eventTypes": ["dev.katajam.jams.JamPhaseChanged.v1"]}
HTTP 201
[Asserts]
header "Location" exists
jsonpath "$.id" isString
jsonpath "$.jamSlug" == "cs3a-jam"
jsonpath "$.url" == "https://hooks.example.test/katajam"
jsonpath "$.eventTypes[0]" == "dev.katajam.jams.JamPhaseChanged.v1"
jsonpath "$.secret" isString
jsonpath "$.secret" matches "^.{32,}$"

POST {{base_url}}/api/v1/jams/cs3a-jam/webhooks
Authorization: Bearer {{other}}
{"url": "https://hooks.example.test/steal", "eventTypes": ["dev.katajam.jams.JamPhaseChanged.v1"]}
HTTP 403

POST {{base_url}}/api/v1/jams/cs3a-jam/webhooks
Authorization: Bearer {{org}}
{"url": "http://hooks.example.test/plain", "eventTypes": ["dev.katajam.jams.JamPhaseChanged.v1"]}
HTTP 400
[Asserts]
jsonpath "$.errors[0].pointer" == "/url"

POST {{base_url}}/api/v1/jams/cs3a-jam/webhooks
Authorization: Bearer {{org}}
{"url": "https://hooks.example.test/katajam", "eventTypes": ["phase-changed"]}
HTTP 400

POST {{base_url}}/api/v1/jams/cs3a-jam/webhooks
Authorization: Bearer {{org}}
{"url": "https://hooks.example.test/katajam", "eventTypes": ["dev.katajam.jams.JamPhaseChanged.v1"], "secret": "short"}
HTTP 400
