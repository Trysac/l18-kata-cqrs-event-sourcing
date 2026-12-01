# KJ-15 I1: phases advance one step at a time, never back
POST {{base_url}}/__test__/reset
HTTP 204

POST {{base_url}}/api/v1/auth/demo-token
{"role": "organizer", "handle": "kj15-olga"}
HTTP 200
[Captures]
org: jsonpath "$.accessToken"

POST {{base_url}}/api/v1/jams
Authorization: Bearer {{org}}
{"slug": "kj15-jam", "title": "Phase order", "theme": "x", "timeZone": "UTC", "criteria": [{"key": "fun", "name": "Fun", "weight": 1}], "schedule": {"startsAt": "2027-03-02T12:00:00Z", "submissionDeadline": "2027-03-04T12:00:00Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 201

# skipping registration
POST {{base_url}}/api/v1/jams/kj15-jam/phase-transitions
Authorization: Bearer {{org}}
{"to": "running"}
HTTP 409
[Asserts]
jsonpath "$.code" == "invalid-phase-transition"

POST {{base_url}}/api/v1/jams/kj15-jam/phase-transitions
Authorization: Bearer {{org}}
{"to": "registration"}
HTTP 200
[Asserts]
jsonpath "$.phase" == "registration"

# going back
POST {{base_url}}/api/v1/jams/kj15-jam/phase-transitions
Authorization: Bearer {{org}}
{"to": "draft"}
HTTP 409
[Asserts]
jsonpath "$.code" == "invalid-phase-transition"

# repeating the current phase
POST {{base_url}}/api/v1/jams/kj15-jam/phase-transitions
Authorization: Bearer {{org}}
{"to": "registration"}
HTTP 409
[Asserts]
jsonpath "$.code" == "invalid-phase-transition"

# unknown phase is a schema error
POST {{base_url}}/api/v1/jams/kj15-jam/phase-transitions
Authorization: Bearer {{org}}
{"to": "finished"}
HTTP 400
[Asserts]
jsonpath "$.code" == "validation-failed"
