# CS4-02 +1 day keeps the local wall-clock time across the DST start (America/New_York, 2027-03-14)
POST {{base_url}}/__test__/reset
HTTP 204

POST {{base_url}}/api/v1/auth/demo-token
{"role": "organizer", "handle": "cs4b-olga"}
HTTP 200
[Captures]
org: jsonpath "$.accessToken"

# deadline 18:00 EST (-05:00) on Saturday 13 March; judging ends 12:00 EDT (-04:00) on 18 March
POST {{base_url}}/api/v1/jams
Authorization: Bearer {{org}}
{"slug": "cs4b-jam", "title": "Daylight saving", "theme": "x", "timeZone": "America/New_York", "criteria": [{"key": "fun", "name": "Fun", "weight": 1}], "schedule": {"startsAt": "2027-03-12T23:00:00Z", "submissionDeadline": "2027-03-13T18:00:00-05:00", "judgingEndsAt": "2027-03-18T12:00:00-04:00"}}
HTTP 201
[Asserts]
jsonpath "$.schedule.submissionDeadline" == "2027-03-13T23:00:00Z"
jsonpath "$.schedule.judgingEndsAt" == "2027-03-18T16:00:00Z"

POST {{base_url}}/api/v1/jams/cs4b-jam/deadline-extensions
Authorization: Bearer {{org}}
{"extendBy": {"days": 1}, "reason": "Regional holiday"}
HTTP 200
[Asserts]
# 18:00 EDT on Sunday 14 March = 22:00Z, only 23 h later
jsonpath "$.schedule.submissionDeadline" == "2027-03-14T22:00:00Z"
jsonpath "$.schedule.judgingEndsAt" == "2027-03-19T16:00:00Z"
jsonpath "$.schedule.startsAt" == "2027-03-12T23:00:00Z"

# days and hours combine: +1 day then +90 min
POST {{base_url}}/api/v1/jams/cs4b-jam/deadline-extensions
Authorization: Bearer {{org}}
{"extendBy": {"days": 1, "hours": 1, "minutes": 30}, "reason": "Second extension"}
HTTP 200
[Asserts]
jsonpath "$.schedule.submissionDeadline" == "2027-03-15T23:30:00Z"
jsonpath "$.extensions" count == 2
