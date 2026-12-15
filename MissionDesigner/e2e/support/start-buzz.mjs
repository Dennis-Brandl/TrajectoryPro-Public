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

// Starts what the Buzz end-to-end test needs beside Designer: the fake model, and the real
// Buzz service (../MissionBuzz) pointed at it, with a data folder of its own that is thrown
// away. Playwright runs this as a second web server and waits for Buzz's /health.
//
// Buzz is an add-on kept beside Designer in the Trajectory Pro repository. In a checkout
// without it this still answers /health, so the other specs run, and buzz.spec.ts skips itself.

import { spawn, execSync } from 'node:child_process'
import { createServer } from 'node:http'
import { createServer as createTcpServer } from 'node:net'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { startFakeModel } from './fake-model.mjs'

export const BUZZ_E2E = {
  port: 8792,
  modelPort: 8793,
  // Not a secret: both services run on this machine for one test run, on a throwaway data folder.
  secret: 'e2e-only-buzz-shared-secret-0123456789abcdef',
  dir: resolve(process.cwd(), '..', 'MissionBuzz'),
}

/** The process ids of this program's last run, so that a run that was killed can be cleared away. */
const PID_FILE = join(tmpdir(), 'buzz-e2e.pids')

function earlierPids() {
  try {
    const pids = JSON.parse(readFileSync(PID_FILE, 'utf-8'))
    return Array.isArray(pids) ? pids.filter((p) => Number.isInteger(p) && p > 0) : []
  } catch {
    return []
  }
}

function listeners(port) {
  try {
    const lines = execSync(`netstat -ano | findstr "LISTENING" | findstr ":${port} "`, { encoding: 'utf-8' })
    return [...new Set(lines.split('\n').map((l) => Number(l.trim().split(/\s+/).pop())))].filter((p) => p > 0)
  } catch {
    return [] // Nothing is listening there.
  }
}

/**
 * Stops what an earlier run of this program left on the port, and nothing else: only a process this
 * program started itself, that still listens there. Windows keeps those alive when a run is killed.
 */
function stopEarlierRun(port, earlier) {
  if (process.platform !== 'win32') return
  for (const pid of listeners(port)) {
    if (earlier.includes(pid)) execSync(`taskkill /PID ${pid} /F /T`, { stdio: 'ignore' })
  }
}

const isFree = (port) =>
  new Promise((done) => {
    const probe = createTcpServer()
    probe.once('error', () => done(false))
    probe.listen(port, '127.0.0.1', () => probe.close(() => done(true)))
  })

async function main() {
  const earlier = earlierPids()
  for (const port of [BUZZ_E2E.port, BUZZ_E2E.modelPort]) {
    try {
      stopEarlierRun(port, earlier)
    } catch {
      // It ended by itself.
    }
    if (!(await isFree(port))) {
      // Another program's port is not this test's to take.
      console.error(
        `Port ${port} is in use by another program. The Buzz end-to-end test needs it: stop that program, then run again.`,
      )
      process.exit(1)
    }
  }
  writeFileSync(PID_FILE, JSON.stringify([process.pid]))

  if (!existsSync(join(BUZZ_E2E.dir, 'src', 'server.ts'))) {
    console.log('MissionBuzz is not beside this checkout: the Buzz spec will be skipped.')
    createServer((_req, res) => res.writeHead(200).end('{"ok":false}')).listen(BUZZ_E2E.port, '127.0.0.1')
    return
  }

  // Folders left by earlier runs that were killed.
  for (const name of readdirSync(tmpdir())) {
    if (name.startsWith('buzz-e2e-')) rmSync(join(tmpdir(), name), { recursive: true, force: true })
  }
  const dataDir = mkdtempSync(join(tmpdir(), 'buzz-e2e-'))
  const model = await startFakeModel(BUZZ_E2E.modelPort)

  const buzz = spawn(process.execPath, [join('node_modules', 'tsx', 'dist', 'cli.mjs'), join('src', 'server.ts')], {
    cwd: BUZZ_E2E.dir,
    stdio: 'inherit',
    env: {
      ...process.env,
      BUZZ_PORT: String(BUZZ_E2E.port),
      BUZZ_HOST: '127.0.0.1',
      BUZZ_SHARED_SECRET: BUZZ_E2E.secret,
      BUZZ_MODEL_URL: `http://127.0.0.1:${BUZZ_E2E.modelPort}/v1`,
      BUZZ_MODEL: 'fake-model',
      BUZZ_DATA_DIR: dataDir,
    },
  })

  writeFileSync(PID_FILE, JSON.stringify([process.pid, buzz.pid]))

  const stop = () => {
    buzz.kill()
    model.close()
    rmSync(dataDir, { recursive: true, force: true })
    rmSync(PID_FILE, { force: true })
    process.exit(0)
  }
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
  buzz.on('exit', (code) => {
    model.close()
    process.exit(code ?? 1)
  })
}

// Only when run as a program: playwright.config.ts imports BUZZ_E2E from this file.
if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.dirname, 'start-buzz.mjs')) {
  main().catch((err) => {
    console.error(err)
    process.exit(1)
  })
}
