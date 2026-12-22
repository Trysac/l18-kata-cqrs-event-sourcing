#!/bin/bash
# usage: bench.sh <server-dir> <tag> <vus> <duration>   (host server on the compose PostgreSQL, l18_test)
# needs node 26 and curl on PATH; the lock is the machine-wide conformance lock of the laptop
S=${L18_BENCH_OUT:?scratch dir}
REPO=$(cd "$(dirname "$0")/../.." && pwd)
SRV=$1; TAG=$2; VUS=$3; DUR=$4
until [ $(powershell -NoProfile -Command "[int]((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory/1024)" | tr -dc 0-9) -ge 4000 ]; do sleep 60; done
until mkdir ${L18_LOCK:?lock dir} 2>/dev/null; do sleep 15; done; echo "l18-kata-cqrs-event-sourcing bench $TAG $(date)" > ${L18_LOCK:?lock dir}/owner
trap 'rm -rf ${L18_LOCK:?lock dir}' EXIT
PW=$(cd $REPO && pwd -W)/deploy/secrets/pg_app.password
cd $SRV
KATAJAM_TEST_MODE=true STORE=postgres KATAJAM_PORT=21861 KATA_PG_URL=postgres://l18_app@127.0.0.1:21840/l18_test KATA_PG_PASSWORD_FILE=$PW \
  L18_PROF=$(cygpath -w $S)/$TAG.cpuprofile node ${PROF:+--import file:///$(cygpath -m $S)/prof.mjs} apps/server/main.ts > $S/$TAG.server.log 2>&1 &
SP=$!
for i in $(seq 1 40); do curl -sf http://127.0.0.1:21861/healthz >/dev/null && break; sleep 1; done
cd $REPO
node scripts/docker-load.ts --target http://127.0.0.1:21861 --vus $VUS --duration $DUR --probe-delay 10 --project none --out reports/w2/$TAG.load.json > $S/$TAG.load.log 2>&1
if [ -n "$PROF" ]; then touch $S/$TAG.cpuprofile.stop; sleep 6; fi; kill $SP 2>/dev/null; sleep 1
cp reports/w2/$TAG.load.json $S/; python - "$S/$TAG.load.json" <<'PY'
import json,sys
d=json.load(open(sys.argv[1]))
print(json.dumps({k:d[k] for k in d if k not in ('raw',)}, indent=None)[:1500])
PY
