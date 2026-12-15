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

# Checks what the Buzz compose files resolve to. Needs Docker; starts nothing.
# Run: sh MissionBuzz/scripts/compose-check.sh
# Exit code: the number of failed checks.

HERE=$(cd "$(dirname "$0")" && pwd)
cd "$HERE/../../MissionDesigner" || exit 99
WORK=.buzz-compose-check
rm -rf "$WORK"; mkdir "$WORK"
trap 'rm -rf "$WORK"' EXIT
SECRET=0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKL
FAILS=0

printf 'POSTGRES_PASSWORD=x\nBUZZ_SHARED_SECRET=%s\n' "$SECRET" > "$WORK/env"
printf 'POSTGRES_PASSWORD=x\nBUZZ_SHARED_SECRET=%s\nBUZZ_MODEL_URL=http://models.example:8000/v1\n' "$SECRET" > "$WORK/env-external"
printf 'POSTGRES_PASSWORD=x\n' > "$WORK/env-no-secret"

# config <env file> <out name> <compose files...>: every service, also those behind a profile
config() {
  envf=$1; out=$2; shift 2
  args=""
  for f in "$@"; do args="$args -f $f"; done
  # shellcheck disable=SC2086
  docker compose --env-file "$WORK/$envf" $args --profile '*' config --format json > "$WORK/$out.json" 2> "$WORK/$out.err"
}

config env base docker-compose.yml
config env buzz docker-compose.yml docker-compose.buzz.yml
config env-external external docker-compose.yml docker-compose.buzz.yml docker-compose.buzz.external-model.yml
config env gpu docker-compose.yml docker-compose.buzz.yml docker-compose.buzz.gpu.yml
config env-no-secret nosecret docker-compose.yml docker-compose.buzz.yml
echo $? > "$WORK/nosecret.rc"
config env noexternal docker-compose.yml docker-compose.buzz.yml docker-compose.buzz.external-model.yml
echo $? > "$WORK/noexternal.rc"

SECRET=$SECRET node - "$WORK" <<'NODE'
const fs = require('fs')
const dir = process.argv[2]
const secret = process.env.SECRET
const load = (n) => {
  try {
    return JSON.parse(fs.readFileSync(`${dir}/${n}.json`, 'utf8'))
  } catch {
    return { services: {}, networks: {} }
  }
}
const text = (n) => {
  try {
    return fs.readFileSync(`${dir}/${n}`, 'utf8')
  } catch {
    return ''
  }
}
let fails = 0
const check = (name, ok) => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`)
  if (!ok) fails++
}
const env = (svc) => (svc && svc.environment) || {}
const nets = (svc) => Object.keys((svc && svc.networks) || {}).sort().join(',')
const noPorts = (svc) => !!svc && (!svc.ports || svc.ports.length === 0)

const base = load('base')
check('1 base only: Designer has no BUZZ_URL', !!base.services['mission-designer'] && !('BUZZ_URL' in env(base.services['mission-designer'])))
check('1 base only: no Buzz service', !base.services['mission-buzz'] && !base.services['buzz-ollama'])

const b = load('buzz').services
const bn = load('buzz').networks || {}
const d = env(b['mission-designer'])
check('2 Designer gets BUZZ_URL and the secret', d.BUZZ_URL === 'http://mission-buzz:8787' && d.BUZZ_SHARED_SECRET === secret)
check('2 Designer keeps its own settings', typeof d.DATABASE_URL === 'string' && d.NODE_ENV === 'production')
check('2 Designer is on default and buzz-private', nets(b['mission-designer']) === 'buzz-private,default')
const z = env(b['mission-buzz'])
check(
  '2 Buzz settings and defaults',
  z.BUZZ_HOST === '0.0.0.0' &&
    z.BUZZ_DATA_DIR === '/data' &&
    z.BUZZ_MODEL_URL === 'http://buzz-ollama:11434/v1' &&
    z.BUZZ_MODEL === 'qwen3.5:9b' &&
    z.BUZZ_SHARED_SECRET === secret &&
    String(z.BUZZ_CHUNK_WORDS) === '250' &&
    String(z.BUZZ_JOB_KEEP_DAYS) === '7',
)
check('2 Buzz publishes no ports', noPorts(b['mission-buzz']))
check('2 Buzz is on buzz-private only', nets(b['mission-buzz']) === 'buzz-private')
check('2 Ollama context length', String(env(b['buzz-ollama']).OLLAMA_CONTEXT_LENGTH) === '8192')
check('2 Ollama publishes no ports', noPorts(b['buzz-ollama']))
check('2 Ollama is on buzz-private only', nets(b['buzz-ollama']) === 'buzz-private')
check('2 Ollama image is pinned', /^ollama\/ollama:\d/.test((b['buzz-ollama'] || {}).image || ''))
check('2 buzz-private has no route out', (bn['buzz-private'] || {}).internal === true)
const pull = b['buzz-model-pull']
check('2 the model download is a setup-only service', !!pull && (pull.profiles || []).includes('buzz-setup'))
check('2 the model download is not on buzz-private', !!pull && !nets(pull).split(',').includes('buzz-private'))
check('2 the model download shares the model volume', !!pull && JSON.stringify(pull.volumes || []).includes('buzz-models'))

const x = load('external')
const xs = x.services
check('3 own model server: Buzz uses its address', env(xs['mission-buzz']).BUZZ_MODEL_URL === 'http://models.example:8000/v1')
const out = Object.keys((xs['mission-buzz'] || {}).networks || {}).filter((n) => n !== 'buzz-private')
check('3 own model server: Buzz has a network with a route out', out.length === 1 && (x.networks[out[0]] || {}).internal !== true)
check('3 own model server: the bundled Ollama does not start', !!xs['buzz-ollama'] && (xs['buzz-ollama'].profiles || []).length > 0)
check('3 own model server: the Docker host is reachable by name', JSON.stringify((xs['mission-buzz'] || {}).extra_hosts || '').includes('host-gateway'))
check('3 own model server: Designer is unchanged', nets(xs['mission-designer']) === 'buzz-private,default')
check(
  '3 own model server: an address is required',
  text('noexternal.rc').trim() !== '0' && text('noexternal.err').includes('BUZZ_MODEL_URL'),
)

const g = load('gpu').services['buzz-ollama']
const dev = ((((g || {}).deploy || {}).resources || {}).reservations || {}).devices || []
check('4 GPU: nvidia device reserved', dev.some((v) => v.driver === 'nvidia' && (v.capabilities || []).includes('gpu')))

check('5 no secret: refused, naming setup-secrets.sh', text('nosecret.rc').trim() !== '0' && text('nosecret.err').includes('setup-secrets.sh'))
process.exit(fails)
NODE
FAILS=$?
[ "$FAILS" = 0 ] && echo "all passed" || echo "$FAILS failed"
exit "$FAILS"
