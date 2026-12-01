# KJ-14 I2: the theme stays null for everyone but the owner until the jam is running
POST {{base_url}}/__test__/reset
HTTP 204

POST {{base_url}}/api/v1/auth/demo-token
{"role": "organizer", "handle": "kj14-olga"}
HTTP 200
[Captures]
org: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj14-pia"}
HTTP 200
[Captures]
pia: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/jams
Authorization: Bearer {{org}}
{"slug": "kj14-jam", "title": "Hidden theme", "theme": "Echoes", "timeZone": "UTC", "criteria": [{"key": "fun", "name": "Fun", "weight": 1}], "schedule": {"startsAt": "2027-03-02T12:00:00Z", "submissionDeadline": "2027-03-04T12:00:00Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 201

# draft: anonymous and participant see null
GET {{base_url}}/api/v1/jams/kj14-jam
[Options]
retry: 10
retry-interval: 200
HTTP 200
[Asserts]
jsonpath "$.theme" == null

POST {{base_url}}/api/v1/jams/kj14-jam/phase-transitions
Authorization: Bearer {{org}}
{"to": "registration"}
HTTP 200
[Asserts]
jsonpath "$.theme" == "Echoes"

# registration: still hidden, also in lists
GET {{base_url}}/api/v1/jams/kj14-jam
Authorization: Bearer {{pia}}
[Options]
retry: 10
retry-interval: 200
HTTP 200
[Asserts]
jsonpath "$.phase" == "registration"
jsonpath "$.theme" == null

GET {{base_url}}/api/v1/jams
[Options]
retry: 10
retry-interval: 200
HTTP 200
[Asserts]
jsonpath "$.data[0].theme" == null

# running (manual early start): visible to everyone
POST {{base_url}}/api/v1/jams/kj14-jam/phase-transitions
Authorization: Bearer {{org}}
{"to": "running"}
HTTP 200

GET {{base_url}}/api/v1/jams/kj14-jam
[Options]
retry: 10
retry-interval: 200
HTTP 200
[Asserts]
jsonpath "$.phase" == "running"
jsonpath "$.theme" == "Echoes"
