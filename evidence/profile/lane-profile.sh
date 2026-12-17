#!/bin/bash
# usage: l18-prof.sh <tag> <store> <vus> <duration>
. /c/Users/jmgom/AppData/Local/Temp/claude/s/374805761417/scratchpad/l18-env.sh
S=/c/Users/jmgom/AppData/Local/Temp/claude/s/374805761417/scratchpad/l18-prof
SW=$(cd $S && pwd -W)
TAG=$1; STORE=$2; VUS=$3; DUR=$4
R=$(pwd -W)
rm -f $S/$TAG.*
KATAJAM_TEST_MODE=true STORE=$STORE KATAJAM_PORT=21861 KATA_PG_URL=postgres://l18_app@127.0.0.1:21840/l18_test KATA_PG_PASSWORD_FILE=$R/deploy/secrets/pg_app.password KATA_LANE_PROFILE=$SW/$TAG.lane.json \
  node --cpu-prof --cpu-prof-dir=$SW --cpu-prof-name=$TAG.cpuprofile apps/server/main.ts > $S/$TAG.server.log 2>&1 &
for i in $(seq 1 30); do curl -sf http://127.0.0.1:21861/healthz >/dev/null && break; sleep 1; done
node scripts/docker-load.ts --target http://127.0.0.1:21861 --vus $VUS --duration $DUR --probe-delay 10 --project none --out reports/profile/$TAG.load.json > $S/$TAG.load.log 2>&1 &
LP=$!
until grep -q "^seed:" $S/$TAG.load.log; do sleep 1; done
touch $SW/$TAG.lane.json.reset
wait $LP
sleep 6
touch $SW/$TAG.lane.json.exit
sleep 8
ls $S | grep $TAG
