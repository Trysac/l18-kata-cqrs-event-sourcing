# KJ-09 Jams: create with defaults; the owner sees the theme (domain.md §3)
POST {{base_url}}/__test__/reset
HTTP 204

POST {{base_url}}/api/v1/auth/demo-token
{"role": "organizer", "handle": "kj09-olga"}
HTTP 200
[Captures]
org: jsonpath "$.accessToken"
org_id: jsonpath "$.user.id"

POST {{base_url}}/api/v1/jams
Authorization: Bearer {{org}}
{"slug": "kj09-spring", "title": "Spring Jam 2027", "theme": "Echoes", "timeZone": "America/Lima", "criteria": [{"key": "fun", "name": "Fun", "weight": 2}, {"key": "art", "name": "Art", "weight": 1}], "schedule": {"startsAt": "2027-03-02T07:00:00-05:00", "submissionDeadline": "2027-03-04T12:00:00Z", "judgingEndsAt": "2027-03-08T12:00:00Z"}}
HTTP 201
[Asserts]
header "Location" == "/api/v1/jams/kj09-spring"
jsonpath "$.id" isString
jsonpath "$.slug" == "kj09-spring"
jsonpath "$.ownerId" == "{{org_id}}"
jsonpath "$.phase" == "draft"
jsonpath "$.theme" == "Echoes"
jsonpath "$.maxTeamSize" == 4
jsonpath "$.aiPolicy" == "disclosed"
jsonpath "$.graceMinutes" == 30
jsonpath "$.minRatings" == 3
jsonpath "$.judgeWeight" == 2
jsonpath "$.criteria" count == 2
jsonpath "$.criteria[0].key" == "fun"
jsonpath "$.schedule.startsAt" == "2027-03-02T12:00:00Z"
jsonpath "$.createdAt" == "2027-03-01T12:00:00Z"

GET {{base_url}}/api/v1/jams/kj09-spring
Authorization: Bearer {{org}}
[Options]
retry: 10
retry-interval: 200
HTTP 200
[Asserts]
jsonpath "$.title" == "Spring Jam 2027"
jsonpath "$.theme" == "Echoes"
