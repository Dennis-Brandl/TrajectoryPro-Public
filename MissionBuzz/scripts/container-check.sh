#!/usr/bin/env sh
# Copyright 2026 Dennis L. Brandl
#
# Licensed under the Apache License, Version 2.0 (the "License");
# you may not use this file except in compliance with the License.
# You may obtain a copy of the License at
#
#     http://www.apache.org/licenses/LICENSE-2.0
#
# Unless required by applicable law or agreed to in writing, software
# distributed under the License is distributed on an "AS IS" BASIS,
# WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
# See the License for the specific language governing permissions and
# limitations under the License.

# Builds and starts Designer with Buzz as a separate, throwaway Compose project and checks
# that the pieces are wired as the setup guide says. It never touches another project's
# containers or volumes: everything it makes is named "<project>-..." and removed at the end.
#
# Run:            sh MissionBuzz/scripts/container-check.sh
# Keep it up:     KEEP=1 sh MissionBuzz/scripts/container-check.sh   (to try it by hand; see the end of the output)
# Other settings: PROJECT (default buzzcheck), PORT (Designer's port on this machine, default 3900),
#                 EXTRA (more compose files, e.g. "-f docker-compose.buzz.gpu.yml"),
#                 MODEL_URL (the model server's address, in place of the bundled one),
#                 EXTERNAL=1 (with the external-model file: expect no bundled model server)
# Exit code: the number of failed checks.

HERE=$(cd "$(dirname "$0")" && pwd)
cd "$HERE/../../MissionDesigner" || exit 99
PROJECT=${PROJECT:-buzzcheck}
PORT=${PORT:-3900}
WORK=.buzz-container-check-$PROJECT
# This script ends with "down --volumes" on its project. Never let that be a real one.
case $PROJECT in
  missiondesigner|trajectorypro|missionautopilot|mission-control-db)
    echo "Refusing to run as project \"$PROJECT\": that is a real installation, and this check removes its project's volumes."
    exit 98 ;;
esac
if [ "$DOWN_ONLY" != 1 ] && [ ! -d "$WORK" ] && [ -n "$(docker compose -p "$PROJECT" ps -aq 2>/dev/null)" ]; then
  echo "Refusing to run: a project named \"$PROJECT\" already has containers that this check did not make."
  exit 98
fi
FAILS=0
pass() { echo "PASS $1"; }
fail() { echo "FAIL $1 -- $2"; FAILS=$((FAILS + 1)); }
gen() { LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c 48; }

mkdir -p "$WORK"
if [ ! -f "$WORK/env" ]; then
  printf 'POSTGRES_PASSWORD=%s\nBUZZ_SHARED_SECRET=%s\n' "$(gen)" "$(gen)" > "$WORK/env"
fi
grep -v '^BUZZ_MODEL_URL=' "$WORK/env" > "$WORK/env.new"; mv "$WORK/env.new" "$WORK/env"
[ -z "$MODEL_URL" ] || printf 'BUZZ_MODEL_URL=%s\n' "$MODEL_URL" >> "$WORK/env"
# Designer on its own port, so a Designer already running on 3000 is left alone.
cat > "$WORK/port.yml" <<YML
services:
  mission-designer:
    ports: !override
      - "127.0.0.1:$PORT:3000"
YML

# shellcheck disable=SC2086
dc() { docker compose -p "$PROJECT" --env-file "$WORK/env" -f docker-compose.yml -f docker-compose.buzz.yml $EXTRA -f "$WORK/port.yml" "$@"; }

cleanup() {
  if [ "$KEEP" = 1 ]; then
    echo "Left running: http://localhost:$PORT  (project $PROJECT)."
    echo "Remove it with:  KEEP= DOWN_ONLY=1 PROJECT=$PROJECT sh MissionBuzz/scripts/container-check.sh"
  else
    dc --profile '*' down --volumes --remove-orphans >/dev/null 2>&1
    rm -rf "$WORK"
  fi
}
trap cleanup EXIT
[ "$DOWN_ONLY" = 1 ] && exit 0

dc up --build -d > "$WORK/up.log" 2>&1 || { fail "start" "$(tail -5 "$WORK/up.log")"; exit "$FAILS"; }

i=0
until curl -fsS -m 3 "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1; do
  i=$((i + 1)); [ $i -gt 90 ] && break; sleep 2
done
[ $i -le 90 ] && pass "Designer answers on port $PORT" || fail "Designer answers on port $PORT" "no answer after 3 minutes"

# Nothing of Buzz is published on this machine.
for s in mission-buzz buzz-ollama; do
  # "docker compose port" prints ":0" for a port that is not published.
  p=$( (dc port "$s" 8787; dc port "$s" 11434) 2>/dev/null | grep -v '^:0$' | tr '\n' ' ')
  running=$(dc ps --status running --services 2>/dev/null | grep -c "^$s\$")
  if [ -n "$EXTERNAL" ] && [ "$s" = buzz-ollama ]; then
    [ "$running" = 0 ] && pass "the bundled model server is not running" || fail "the bundled model server is not running" "it is"
    continue
  fi
  [ "$running" = 1 ] && [ -z "$p" ] && pass "$s runs and publishes no port" || fail "$s runs and publishes no port" "running=$running port=$p"
done

# Designer reaches Buzz; Buzz refuses a caller without the secret.
out=$(dc exec -T mission-designer wget -q -T 10 -O- http://mission-buzz:8787/health 2>&1)
[ "$out" = '{"ok":true}' ] && pass "Designer reaches Buzz" || fail "Designer reaches Buzz" "$out"
out=$(dc exec -T mission-designer wget -q -T 10 -O- http://mission-buzz:8787/jobs 2>&1)
echo "$out" | grep -q '401' && pass "Buzz refuses a call without the secret" || fail "Buzz refuses a call without the secret" "$out"

# Designer has Buzz switched on: its Buzz routes exist (401 without a session, not 404).
code=$(curl -s -m 10 -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/api/buzz/jobs")
[ "$code" = 401 ] && pass "Designer has Buzz switched on" || fail "Designer has Buzz switched on" "GET /api/buzz/jobs answered $code"
dc logs mission-designer 2>/dev/null | grep -q 'Buzz is off' && fail "Designer logs no Buzz warning" "found 'Buzz is off'" || pass "Designer logs no Buzz warning"

# The bundled model server has no route out of the private network. Buzz has one, for a model server of your own.
if [ -z "$EXTERNAL" ]; then
  dc exec -T mission-buzz wget -q -T 8 -O- http://example.com >/dev/null 2>&1 \
    && pass "Buzz can reach a server outside the private network" \
    || fail "Buzz can reach a server outside the private network" "no answer from example.com (does this machine have internet?)"
  # The model image has no wget or curl; bash can open a connection itself.
  dc exec -T buzz-ollama timeout 8 bash -c 'exec 3<>/dev/tcp/93.184.215.14/80' >/dev/null 2>&1 \
    && fail "the model server has no route to the internet" "it opened a connection" || pass "the model server has no route to the internet"
  dc exec -T buzz-ollama timeout 8 bash -c 'exec 3<>/dev/tcp/1.1.1.1/443' >/dev/null 2>&1 \
    && fail "the model server has no route to the internet (2)" "it opened a connection" || pass "the model server has no route to the internet (2)"
  # The same way of opening a connection, from the same container, must work inside the private network,
  # or the two checks above prove nothing.
  dc exec -T buzz-ollama timeout 8 bash -c 'exec 3<>/dev/tcp/mission-buzz/8787' >/dev/null 2>&1 \
    && pass "(control) the model server can open a connection inside the private network" \
    || fail "(control) the model server can open a connection inside the private network" "the two checks above prove nothing here"
  # The same test must be able to succeed, or it proves nothing: Buzz can open a connection to the model server.
  dc exec -T mission-buzz wget -q -T 8 -O- http://buzz-ollama:11434/ >/dev/null 2>&1 \
    && pass "Buzz reaches the model server" || fail "Buzz reaches the model server" "no answer"
  dc exec -T buzz-ollama sh -c 'echo "$OLLAMA_CONTEXT_LENGTH"' 2>/dev/null | grep -q '^8192' \
    && pass "the model server's context length is 8192" || fail "the model server's context length is 8192" "not set"
fi

[ "$FAILS" = 0 ] && echo "all passed" || echo "$FAILS failed"
exit "$FAILS"
