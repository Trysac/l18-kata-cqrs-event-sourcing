# KJ-18 Unknown resources are 404 problem+json
POST {{base_url}}/__test__/reset
HTTP 204

GET {{base_url}}/api/v1/jams/kj18-missing
[Options]
retry: 10
retry-interval: 200
HTTP 404
[Asserts]
header "Content-Type" contains "application/problem+json"
jsonpath "$.type" == "https://katajam.example/problems/not-found"
jsonpath "$.status" == 404
jsonpath "$.code" == "not-found"

GET {{base_url}}/api/v1/submissions/sub_missing
[Options]
retry: 10
retry-interval: 200
HTTP 404
[Asserts]
jsonpath "$.code" == "not-found"

GET {{base_url}}/api/v1/teams/team_missing
[Options]
retry: 10
retry-interval: 200
HTTP 404

GET {{base_url}}/api/v1/participants/usr_missing
[Options]
retry: 10
retry-interval: 200
HTTP 404

GET {{base_url}}/api/v1/jams/kj18-missing/leaderboard
[Options]
retry: 10
retry-interval: 200
HTTP 404
