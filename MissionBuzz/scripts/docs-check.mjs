// Copyright 2026 Dennis L. Brandl
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

// Checks that the Buzz setup guide names the commands, files and settings that exist.
// Run: node MissionBuzz/scripts/docs-check.mjs

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n')
const docs = ['DOCKER-README.md', 'RUN_LOCALLY-README.md', 'README.md', 'MissionBuzz/README.md']

let fails = 0
const check = (name, ok) => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`)
  if (!ok) fails++
}

/** The text of the section that starts at `heading`, up to the next heading of the same or a higher level. */
function section(text, heading) {
  const start = text.indexOf(`\n${heading}\n`)
  if (start < 0) return ''
  const level = heading.match(/^#+/)[0].length
  const rest = text.slice(start + heading.length + 2)
  // A heading follows a blank line; a "# comment" inside a code block does not.
  const end = rest.search(new RegExp(`\\n\\n#{1,${level}} `))
  return end < 0 ? rest : rest.slice(0, end)
}

const docker = read('DOCKER-README.md')
const buzz = section(docker, '### Buzz (optional)')
check('DOCKER-README has the section "Buzz (optional)"', buzz.length > 0)

const UP = 'docker compose -f docker-compose.yml -f docker-compose.buzz.yml up --build -d'
const PULL = 'docker compose -f docker-compose.yml -f docker-compose.buzz.yml --profile buzz-setup run --rm buzz-model-pull'
check('it gives the switch-on command', buzz.includes(UP))
check('it gives the model download command', buzz.includes(PULL))
check('the compose file gives the same two commands', (() => {
  const yml = read('MissionDesigner/docker-compose.buzz.yml')
  return yml.includes(UP) && yml.includes(PULL)
})())

for (const word of [
  'sh scripts/setup-secrets.sh',
  'OLLAMA_CONTEXT_LENGTH',
  'docker-compose.buzz.external-model.yml',
  'docker-compose.buzz.gpu.yml',
  'buzz-models',
  'buzz-data',
  '25 MB',
  '100 pages',
  'one job at a time',
  'docker save',
  'docker load',
  'audit.log',
]) {
  check(`it mentions ${word}`, buzz.includes(word))
}

// Each setting with the default the compose file gives it.
const settings = [
  ['BUZZ_MODEL_URL', 'http://buzz-ollama:11434/v1'],
  ['BUZZ_MODEL', 'qwen3.5:9b'],
  ['BUZZ_MODEL_API_KEY', 'none'],
  ['BUZZ_CHUNK_WORDS', '250'],
  ['BUZZ_JOB_KEEP_DAYS', '7'],
  ['BUZZ_SHARED_SECRET', 'setup-secrets'],
]
for (const [name, value] of settings) {
  const row = buzz.split('\n').find((l) => l.startsWith(`| \`${name}\``))
  check(`settings table: ${name} with ${value}`, !!row && row.includes(value))
}

// The pinned model server release in the guide is the one in the compose file.
const tag = (read('MissionDesigner/docker-compose.buzz.yml').match(/image: (ollama\/ollama:[\w.]+)/) || [])[1]
check(`it names the model server image ${tag}`, !!tag && buzz.includes(tag))

// Every Buzz compose file a document names exists, and every one that exists is named in the guide.
const named = new Set()
for (const d of docs) for (const m of read(d).matchAll(/docker-compose\.buzz[\w.-]*\.yml/g)) named.add(m[0])
for (const f of named) check(`${f} exists`, fs.existsSync(path.join(root, 'MissionDesigner', f)))
for (const f of fs.readdirSync(path.join(root, 'MissionDesigner')).filter((n) => /^docker-compose\.buzz.*\.yml$/.test(n))) {
  check(`the guide explains ${f}`, buzz.includes(f))
}

const local = section(read('RUN_LOCALLY-README.md'), '## Buzz (optional)')
check('RUN_LOCALLY has the section "Buzz (optional)"', local.length > 0)
for (const word of ['npm run serve', 'BUZZ_URL', 'BUZZ_SHARED_SECRET', 'OLLAMA_CONTEXT_LENGTH=8192', 'ollama pull qwen3.5:9b']) {
  check(`RUN_LOCALLY mentions ${word}`, local.includes(word))
}

check('README lists Buzz', /Buzz/.test(read('README.md')))
check('the Buzz README points to the setup guide', read('MissionBuzz/README.md').includes('DOCKER-README.md'))

// Found by review: the no-internet steps must work from Windows shells, must not put large files in
// the Designer folder (it is an image's build context), and must not replace a site's own .env files.
check('no-internet steps: a warning about Git Bash rewriting paths', buzz.includes('MSYS_NO_PATHCONV'))
check('no-internet steps: files are written outside the repository', buzz.includes('outside the repository'))
check('no-internet steps: no file is written into the current Designer folder', !buzz.includes('"$PWD":/out') && !buzz.includes('-o buzz-images.tar'))
check('no-internet steps: the site keeps its own .env files', buzz.includes('keeps its own `.env` files'))
check('troubleshooting: a secret that is too short', buzz.includes('Buzz is off: BUZZ_SHARED_SECRET must be at least 32 characters.'))
check('own model server on a Linux host', buzz.includes('host-gateway'))

// Never tell a site to remove volumes wholesale.
check('DOCKER-README Buzz section: no "down -v" or "down --volumes"', !/down\s+(-v|--volumes)/.test(buzz))
check('RUN_LOCALLY Buzz section: no "down -v" or "down --volumes"', !/down\s+(-v|--volumes)/.test(local))

console.log(fails === 0 ? 'all passed' : `${fails} failed`)
process.exit(fails === 0 ? 0 : 1)
