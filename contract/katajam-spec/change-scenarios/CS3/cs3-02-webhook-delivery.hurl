# CS3-02 Matching events are delivered signed (KataJam-Signature: t=<unix>,v1=<hex>); others are not
POST {{base_url}}/__test__/reset
HTTP 204

POST {{base_url}}/api/v1/auth/demo-token
{"role": "organizer", "handle": "cs3b-olga"}
HTTP 200
[Captures]
org: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/jams
Authorization: Bearer {{org}}
{"slug": "cs3b-jam", "title": "Hooks", "theme": "x", "timeZone": "UTC", "criteria": [{"key": "fun", "name": "Fun", "weight": 1}], "schedule": {"startsAt": "2027-03-02T12:00:00Z", "submissionDeadline": "2027-03-04T12:00:00Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 201

POST {{base_url}}/api/v1/jams
Authorization: Bearer {{org}}
{"slug": "cs3b-other", "title": "Other jam", "theme": "x", "timeZone": "UTC", "criteria": [{"key": "fun", "name": "Fun", "weight": 1}], "schedule": {"startsAt": "2027-03-02T12:00:00Z", "submissionDeadline": "2027-03-04T12:00:00Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 201

POST {{base_url}}/api/v1/jams/cs3b-jam/webhooks
Authorization: Bearer {{org}}
{"url": "https://hooks.example.test/katajam", "eventTypes": ["dev.katajam.jams.JamPhaseChanged.v1"], "secret": "whsec-katajam-test-vector-000000000000"}
HTTP 201
[Captures]
hook_id: jsonpath "$.id"
[Asserts]
jsonpath "$.secret" == "whsec-katajam-test-vector-000000000000"

GET {{base_url}}/__test__/webhook-deliveries
[Options]
retry: 10
retry-interval: 200
HTTP 200
[Asserts]
jsonpath "$.data" count == 0

POST {{base_url}}/api/v1/jams/cs3b-jam/phase-transitions
Authorization: Bearer {{org}}
{"to": "registration"}
HTTP 200

# other jam: no delivery for this subscription
POST {{base_url}}/api/v1/jams/cs3b-other/phase-transitions
Authorization: Bearer {{org}}
{"to": "registration"}
HTTP 200

GET {{base_url}}/__test__/webhook-deliveries
[Options]
retry: 10
retry-interval: 200
HTTP 200
[Captures]
event_id: jsonpath "$.data[0].headers['katajam-event-id']"
[Asserts]
jsonpath "$.data" count == 1
jsonpath "$.data[0].webhookId" == "{{hook_id}}"
jsonpath "$.data[0].url" == "https://hooks.example.test/katajam"
jsonpath "$.data[0].headers['content-type']" == "application/cloudevents+json"
jsonpath "$.data[0].headers['katajam-signature']" matches "^t=1803902400,v1=[0-9a-f]{64}$"
jsonpath "$.data[0].body" contains "dev.katajam.jams.JamPhaseChanged.v1"
jsonpath "$.data[0].body" contains "\"to\":\"registration\""
jsonpath "$.data[0].body" contains "{{event_id}}"
