# KJ-04 Auth: demo tokens are ES256 JWTs; JWKS publishes the key; (handle, role) is stable
POST {{base_url}}/__test__/reset
HTTP 204

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj04-ana"}
HTTP 200
[Captures]
first_id: jsonpath "$.user.id"
[Asserts]
jsonpath "$.tokenType" == "Bearer"
jsonpath "$.expiresIn" == 3600
jsonpath "$.accessToken" matches "^[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+$"
jsonpath "$.user.handle" == "kj04-ana"
jsonpath "$.user.role" == "participant"
jsonpath "$.user.deleted" == false
# header {"alg":"ES256",...} starts with eyJhbGciOiJFUzI1NiIs in base64url
jsonpath "$.accessToken" startsWith "eyJhbGciOiJFUzI1NiIs"

POST {{base_url}}/api/v1/auth/demo-token
{"role": "participant", "handle": "kj04-ana"}
HTTP 200
[Asserts]
jsonpath "$.user.id" == "{{first_id}}"

GET {{base_url}}/.well-known/jwks.json
HTTP 200
[Asserts]
jsonpath "$.keys" count >= 1
jsonpath "$.keys[0].kty" == "EC"
jsonpath "$.keys[0].crv" == "P-256"
jsonpath "$.keys[0].alg" == "ES256"
jsonpath "$.keys[0].kid" isString

GET {{base_url}}/api/v1/participants/{{first_id}}
[Options]
retry: 10
retry-interval: 200
HTTP 200
[Asserts]
jsonpath "$.handle" == "kj04-ana"
