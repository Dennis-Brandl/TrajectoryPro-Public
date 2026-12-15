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

// @vitest-environment node

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest'
import { Hono } from 'hono'
import JSZip from 'jszip'
import {
  setupTestFixture,
  resetAndSeedFixture,
  mockSessionAs,
  seedAdminUser,
  v2Req,
  rawQuery,
  type TestFixture,
} from '../v2/__tests__/testSeed'
import { GLOBAL_TEAM_ID } from '@/lib/global-team'
import { resetRateLimitBucketsForTests } from '../../middleware/v2/rateLimitV2'
import { buzzEnabled, buzzSettings, buzzStartupWarning, createBuzzClient } from '../../buzz/buzzClient'
import { listExistingActions } from '../../buzz/existingActions'
import { createBuzzRoutes, mountBuzz } from '../buzz'
import { MAX_BUZZ_PDF_BYTES } from '../../limits'

const SECRET = 'designer-and-buzz-share-this-secret-0123456789'
const JOB_A = 'aaaaaaaaaaaaaaaaaaaaaaaa'

interface FakeJob {
  id: string
  owner: { userId: string; userName: string; teamId: string; libraryId: string }
  draftName: string
  fileName: string
  fileBytes: number
  status: string
  createdAt: string
  model: string
  draftsCreated: string[]
  draftRefs: Record<string, string>
}

/** Stands in for the Buzz service: the same routes and answers, kept in memory. */
function fakeBuzz() {
  const state = {
    jobs: new Map<string, FakeJob>(),
    secrets: [] as (string | undefined)[],
    calls: [] as string[],
    uploads: [] as { owner: unknown; existingActions: unknown; draftName: string; fileName: string; bytes: number }[],
    edits: undefined as unknown,
    draftPosts: [] as { procedureId: string; ref: unknown }[],
    packages: new Map<string, Buffer>(),
    answer: undefined as { status: number; body: unknown } | undefined,
    down: false,
    hang: false,
    /** Answers, then never finishes sending the answer. */
    stall: false,
    /** Fails when told which draft a procedure became. */
    refuseDraftPosts: false,
    next: 0,
    settingsCalls: [] as unknown[],
  }
  const app = new Hono()
  app.use('*', async (c, next) => {
    state.secrets.push(c.req.header('x-buzz-secret'))
    state.calls.push(`${c.req.method} ${c.req.path}`)
    if (c.req.header('x-buzz-secret') !== SECRET) return c.json({ code: 'unauthenticated' }, 401)
    if (state.answer) return c.json(state.answer.body as object, state.answer.status as 409)
    await next()
  })
  const job = (id: string) => state.jobs.get(id)
  app.post('/jobs', async (c) => {
    const form = await c.req.parseBody()
    const file = form.file as File
    const id = (state.next++).toString(16).padStart(24, 'b')
    const owner = JSON.parse(form.owner as string) as FakeJob['owner']
    state.uploads.push({
      owner,
      existingActions: JSON.parse(form.existingActions as string),
      draftName: form.draftName as string,
      fileName: file.name,
      bytes: file.size,
    })
    state.jobs.set(id, {
      id,
      owner,
      draftName: form.draftName as string,
      fileName: file.name,
      fileBytes: file.size,
      status: 'done',
      createdAt: '2026-12-14T10:00:00.000Z',
      model: 'test-model',
      draftsCreated: [],
      draftRefs: {},
    })
    return c.json({ id }, 201)
  })
  app.get('/jobs', (c) => {
    const userId = c.req.query('userId')
    return c.json({ jobs: [...state.jobs.values()].filter((j) => userId === undefined || j.owner.userId === userId) })
  })
  app.get('/jobs/:id', (c) => {
    const found = job(c.req.param('id'))
    return found ? c.json(found) : c.json({ code: 'not_found' }, 404)
  })
  app.get('/jobs/:id/result', (c) =>
    c.json({ job: job(c.req.param('id')), result: { marker: 'the result' }, edits: {}, packages: [], problems: [] }),
  )
  app.put('/jobs/:id/edits', async (c) => {
    state.edits = await c.req.json()
    return c.json({
      job: job(c.req.param('id')),
      result: { marker: 'edited' },
      edits: state.edits,
      packages: [],
      problems: [],
    })
  })
  app.get('/jobs/:id/rerun-check', (c) => c.json({ editsLost: c.req.query('from') === 'classify' ? 2 : 0 }))
  app.post('/jobs/:id/rerun', async (c) => {
    const body = (await c.req.json()) as { from: string }
    return c.json({ ...job(c.req.param('id')), status: 'queued', stage: body.from }, 202)
  })
  app.post('/jobs/:id/cancel', (c) => c.json({ ...job(c.req.param('id')), status: 'cancelled' }))
  app.delete('/jobs/:id', (c) => {
    state.jobs.delete(c.req.param('id'))
    return c.body(null, 204)
  })
  app.get('/jobs/:id/packages/:procedureId', (c) => {
    const bytes = state.packages.get(c.req.param('procedureId'))
    return bytes ? new Response(new Uint8Array(bytes)) : c.json({ code: 'not_found' }, 404)
  })
  app.post('/jobs/:id/drafts/:procedureId', async (c) => {
    if (state.refuseDraftPosts) return c.json({ code: 'internal' }, 500)
    const body = (await c.req.json()) as { ref?: string }
    const j = job(c.req.param('id'))!
    j.draftsCreated.push(c.req.param('procedureId'))
    if (body.ref) j.draftRefs[c.req.param('procedureId')] = body.ref
    state.draftPosts.push({ procedureId: c.req.param('procedureId'), ref: body.ref })
    return c.body(null, 204)
  })

  const VIEW = { settings: { model: 'm' }, defaults: { model: 'm' }, hasApiKey: true, saved: true }
  app.get('/settings', (c) => c.json(VIEW))
  app.put('/settings', async (c) => {
    state.settingsCalls.push(await c.req.json())
    return c.json(VIEW)
  })
  app.delete('/settings', (c) => {
    state.settingsCalls.push({ reset: c.req.query('userId') })
    return c.json(VIEW)
  })
  app.post('/settings/test', async (c) => {
    state.settingsCalls.push(await c.req.json())
    return c.json({ ok: true, ms: 5 })
  })

  const fetchImpl = ((input: string | URL | Request, init?: RequestInit) => {
    if (state.down) return Promise.reject(new TypeError('fetch failed'))
    if (state.hang) {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
      })
    }
    if (state.stall) {
      const body = new ReadableStream({
        pull: (ctl) => ctl.error(new DOMException('The operation timed out.', 'TimeoutError')),
      })
      return Promise.resolve(new Response(body, { status: 200, headers: { 'content-type': 'application/json' } }))
    }
    const url = new URL(String(input))
    return Promise.resolve(app.request(url.pathname + url.search, init))
  }) as typeof fetch
  return { state, fetch: fetchImpl }
}

const ENV_NAME = 'Buzz - Syrup (aaaaaa)'
/** A package as Buzz makes one: a workflow, the job's environment library and, when asked, a library that cannot be read. */
async function buzzPackage(workflowName: string, broken = false): Promise<Buffer> {
  const z = new JSZip()
  z.file(
    `environments/${ENV_NAME}.WFenvir`,
    JSON.stringify({
      local_id: ENV_NAME,
      oid: 'env-oid-buzz-proxy',
      version: '1.0.0',
      last_modified_date: '2026-01-01T00:00:00.000Z',
      environment_specifications: [],
    }),
  )
  if (broken) z.file(`actions/${ENV_NAME}.WFaction`, '{{ not json')
  z.file(
    `${workflowName}.WFmaster`,
    JSON.stringify({
      schemaVersion: '4.0',
      local_id: workflowName,
      oid: `src-${workflowName}`,
      version: '1.0.0',
      state: 'Draft',
      last_modified_date: '2026-01-01T00:00:00.000Z',
      steps: [],
      connections: [],
    }),
  )
  return Buffer.from(await z.generateAsync({ type: 'uint8array' }))
}

let f: TestFixture
let buzz: ReturnType<typeof fakeBuzz>
// The routes read the fake through this holder, so each test gets a fresh fake on the one mounted app.
const holder = { fetch: (() => Promise.reject(new Error('no fake'))) as typeof fetch }
beforeAll(async () => {
  f = await setupTestFixture()
  const client = createBuzzClient({
    url: 'http://buzz.test:8787',
    secret: SECRET,
    fetch: (input, init) => holder.fetch(input, init),
    timeoutMs: 150,
    longTimeoutMs: 300,
  })
  f.app.route('/api/buzz', createBuzzRoutes(client))
})
beforeEach(async () => {
  await resetAndSeedFixture(f)
  resetRateLimitBucketsForTests()
  buzz = fakeBuzz()
  holder.fetch = buzz.fetch
  mockSessionAs(f.userIdGlobal)
})
afterEach(() => {
  delete process.env.BUZZ_URL
  delete process.env.BUZZ_SHARED_SECRET
})

const ORIGIN = { origin: 'http://localhost:5173' }
const pdf = (bytes = 2000): Blob => new Blob([Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(bytes)])])
function startForm(
  over: { file?: Blob | null; targetLibraryId?: string | null; draftName?: string | null } = {},
): FormData {
  const form = new FormData()
  if (over.file !== null) form.set('file', over.file ?? pdf(), 'Syrup SOP.pdf')
  if (over.targetLibraryId !== null) form.set('targetLibraryId', over.targetLibraryId ?? f.libSharedId)
  if (over.draftName !== null) form.set('draftName', over.draftName ?? 'Syrup')
  return form
}
const upload = (form: FormData, headers: Record<string, string> = ORIGIN): Promise<Response> =>
  Promise.resolve(f.app.request('/api/buzz/jobs', { method: 'POST', headers, body: form }))
async function startJob(as = f.userIdGlobal): Promise<string> {
  mockSessionAs(as)
  const res = await upload(startForm())
  expect(res.status).toBe(201)
  return ((await res.json()) as { id: string }).id
}
const draft = (id: string, json: unknown = { procedureId: 'proc1' }): Promise<Response> =>
  v2Req(f, 'POST', `/api/buzz/jobs/${id}/drafts`, { json })
const codeOf = async (res: Response): Promise<[number, string]> => [
  res.status,
  ((await res.json()) as { code: string }).code,
]
const count = async (sql: string, params: unknown[] = []): Promise<number> =>
  Number((await rawQuery<{ c: string }>(sql, params))[0].c)
const workflowsNamed = (name: string) =>
  count(`SELECT count(*) AS c FROM "specification" WHERE "libraryId" = $1 AND name = $2`, [f.libSharedId, name])
const envLibraries = () => count(`SELECT count(*) AS c FROM "library" WHERE name = $1`, [ENV_NAME])

/** A member of the main team holding exactly these roles. */
async function seedMember(id: string, roles: string[]): Promise<string> {
  await rawQuery(`INSERT INTO "user" ("id","email","emailVerified","createdAt","updatedAt") VALUES ($1,$2,$3,$4,$5)`, [
    id,
    `${id}@example.com`,
    false,
    new Date(),
    new Date(),
  ])
  await rawQuery(`INSERT INTO "user_team" ("userId","teamId") VALUES ($1,$2)`, [id, f.teamMainId])
  for (const roleId of roles) {
    await rawQuery(`INSERT INTO "user_team_role" ("userId","teamId","roleId") VALUES ($1,$2,$3)`, [
      id,
      f.teamMainId,
      roleId,
    ])
  }
  return id
}

describe('whether Buzz is set up', () => {
  it('is off unless both the address and a long enough secret are set', () => {
    expect(buzzSettings({})).toBeNull()
    expect(buzzSettings({ BUZZ_URL: 'http://buzz:8787' })).toBeNull()
    expect(buzzSettings({ BUZZ_SHARED_SECRET: SECRET })).toBeNull()
    expect(buzzSettings({ BUZZ_URL: 'http://buzz:8787', BUZZ_SHARED_SECRET: 'too-short' })).toBeNull()
    expect(buzzSettings({ BUZZ_URL: ' http://buzz:8787/ ', BUZZ_SHARED_SECRET: SECRET })).toEqual({
      url: 'http://buzz:8787',
      secret: SECRET,
    })
    expect(buzzEnabled({})).toBe(false)
    expect(buzzEnabled({ BUZZ_URL: 'http://buzz:8787', BUZZ_SHARED_SECRET: SECRET })).toBe(true)
  })

  it('warns at start only when an address is set without a usable secret', () => {
    expect(buzzStartupWarning({})).toBeNull()
    expect(buzzStartupWarning({ BUZZ_URL: 'http://buzz:8787', BUZZ_SHARED_SECRET: SECRET })).toBeNull()
    expect(buzzStartupWarning({ BUZZ_URL: 'http://buzz:8787' })).toMatch(/BUZZ_SHARED_SECRET/)
    // setup-secrets writes the secret on every install, with or without Buzz: a secret alone is not a mistake.
    expect(buzzStartupWarning({ BUZZ_SHARED_SECRET: SECRET })).toBeNull()
    const short = buzzStartupWarning({ BUZZ_URL: 'http://buzz:8787', BUZZ_SHARED_SECRET: 'too-short' })
    expect(short).toMatch(/32 characters/)
    expect(short).not.toContain('too-short')
  })

  it('mounts nothing when Buzz is not set up', async () => {
    const off = new Hono()
    expect(mountBuzz(off, {})).toBe(false)
    expect((await off.request('/api/buzz/jobs')).status).toBe(404)
    const on = new Hono()
    expect(mountBuzz(on, { BUZZ_URL: 'http://buzz:8787', BUZZ_SHARED_SECRET: SECRET })).toBe(true)
    mockSessionAs(null)
    expect(await codeOf(await on.request('/api/buzz/jobs'))).toEqual([401, 'unauthenticated'])
  })

  it('tells the signed-in client whether Buzz is there', async () => {
    const me = async (): Promise<unknown> =>
      ((await (await v2Req(f, 'GET', '/api/v2/me')).json()) as { buzz: unknown }).buzz
    expect(await me()).toBe(false)
    process.env.BUZZ_URL = 'http://buzz:8787'
    process.env.BUZZ_SHARED_SECRET = SECRET
    expect(await me()).toBe(true)
  })
})

describe('POST /api/buzz/jobs', () => {
  it('needs a session and an allowed origin', async () => {
    mockSessionAs(null)
    expect(await codeOf(await upload(startForm()))).toEqual([401, 'unauthenticated'])
    mockSessionAs(f.userIdGlobal)
    expect((await upload(startForm(), { origin: 'http://evil.example' })).status).toBe(404)
    expect(buzz.state.calls).toEqual([])
  })

  it('sends the file, who is asking and the actions they already have', async () => {
    await rawQuery(`UPDATE "user" SET "name" = 'Ann Author' WHERE id = $1`, [f.userIdGlobal])
    const id = await startJob()
    expect(buzz.state.uploads).toEqual([
      {
        owner: { userId: f.userIdGlobal, userName: 'Ann Author', teamId: f.teamMainId, libraryId: f.libSharedId },
        existingActions: [],
        draftName: 'Syrup',
        fileName: 'Syrup SOP.pdf',
        bytes: 2009,
      },
    ])
    expect(await (await v2Req(f, 'GET', `/api/buzz/jobs/${id}`)).json()).toMatchObject({
      id,
      draftName: 'Syrup',
      status: 'done',
    })
  })

  it('answers 404 for a library the author cannot see and for one that is not a workflow library', async () => {
    mockSessionAs(f.userIdOther)
    expect(await codeOf(await upload(startForm()))).toEqual([404, 'not_found'])
    mockSessionAs(f.userIdGlobal)
    expect(await codeOf(await upload(startForm({ targetLibraryId: f.libEnvSharedId })))).toEqual([404, 'not_found'])
    expect(await codeOf(await upload(startForm({ targetLibraryId: 'no-such-library' })))).toEqual([404, 'not_found'])
    expect(buzz.state.calls).toEqual([])
  })

  it('refuses an author who may not create workflows there', async () => {
    mockSessionAs(await seedMember('buzz-reader', []))
    expect(await codeOf(await upload(startForm()))).toEqual([403, 'forbidden'])
    expect(buzz.state.calls).toEqual([])
  })

  it('refuses an author who may not create environment and action libraries in the team', async () => {
    // An author creates workflows; only a librarian creates libraries. Designer's import does not check this itself.
    mockSessionAs(await seedMember('buzz-author-only', ['role-author']))
    expect(await codeOf(await upload(startForm()))).toEqual([403, 'buzz_needs_library_rights'])
    expect(buzz.state.calls).toEqual([])
  })

  it.each([
    ['no file', { file: null }],
    ['no library', { targetLibraryId: null }],
    ['no draft name', { draftName: null }],
    ['an empty draft name', { draftName: '  ' }],
    ['a draft name over 100 characters', { draftName: 'x'.repeat(101) }],
  ])('refuses %s', async (_what, over) => {
    expect(await codeOf(await upload(startForm(over)))).toEqual([422, 'schema_mismatch'])
    expect(buzz.state.calls).toEqual([])
  })

  it('refuses a file over 25 MB without sending it on', async () => {
    expect(MAX_BUZZ_PDF_BYTES).toBe(25 * 1024 * 1024)
    expect(await codeOf(await upload(startForm({ file: pdf(MAX_BUZZ_PDF_BYTES) })))).toEqual([413, 'payload_too_large'])
    expect(buzz.state.calls).toEqual([])
  })

  it("passes on Buzz's refusal of a file that is not a PDF", async () => {
    buzz.state.answer = { status: 422, body: { code: 'not_a_pdf' } }
    expect(await codeOf(await upload(startForm()))).toEqual([422, 'buzz_not_a_pdf'])
  })
})

describe('the actions the author already has', () => {
  it("lists the actions of the team and of GLOBAL, with their input and output names, and no other team's", async () => {
    const now = Date.now()
    for (const [id, name] of [
      [GLOBAL_TEAM_ID, 'GLOBAL'],
      ['team-elsewhere', 'Elsewhere'],
    ]) {
      await rawQuery(
        `INSERT INTO "team" ("id","name","description","createdAt","updatedAt") VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,
        [id, name, '', now, now],
      )
    }
    for (const [id, teamId, name] of [
      ['lib-act-main', f.teamMainId, 'Plant Actions'],
      ['lib-act-global', GLOBAL_TEAM_ID, 'Common Actions'],
      ['lib-act-else', 'team-elsewhere', 'Their Actions'],
    ]) {
      await rawQuery(
        `INSERT INTO "library" ("id","teamId","createdByUserId","name","entityType","version","createdAt","updatedAt") VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [id, teamId, f.userIdGlobal, name, 'action', '1.0.0', now, now],
      )
    }
    const action = (inputs: string[], outputs: string[]): string =>
      JSON.stringify({
        inputs: inputs.map((name, i) => ({ id: `i${i}`, name })),
        outputs: outputs.map((name, i) => ({ id: `o${i}`, name })),
        values: [],
      })
    const versionOf: Record<string, string> = { '900000000000000005': '2.0.0', '900000000000000006': '3.0.0' }
    const stateOf: Record<string, string> = {
      '900000000000000005': 'Effective',
      '900000000000000006': 'Obsolete',
      '900000000000000007': 'Obsolete',
    }
    for (const [id, lib, name, description, data] of [
      [
        '900000000000000001',
        'lib-act-main',
        'Heat',
        'Heats the contents.',
        action(['TargetTemperature', 'Rate'], ['Result', 'ActualTemperature']),
      ],
      ['900000000000000002', 'lib-act-global', 'Charge', null, action(['Material', 'Amount'], ['Result'])],
      ['900000000000000003', 'lib-act-else', 'Secret', 'Not yours.', action([], [])],
      ['900000000000000004', 'lib-act-main', 'Broken', 'Data that cannot be read.', '{{'],
      // Later versions of Heat: the newest that is not obsolete is the one a draft should call.
      [
        '900000000000000005',
        'lib-act-main',
        'Heat',
        'Heats the contents, v2.',
        action(['TargetTemperature'], ['Result']),
      ],
      ['900000000000000006', 'lib-act-main', 'Heat', 'Heats the contents, v3.', action([], [])],
      ['900000000000000007', 'lib-act-main', 'Retired', 'No longer used.', action([], [])],
    ] as const) {
      const [version, state] = [versionOf[id] ?? '1.0.0', stateOf[id] ?? 'Draft']
      await rawQuery(
        `INSERT INTO "specification" ("id","libraryId","name","description","version","state","data","rootSpecificationId","parentSpecificationId","dataSchemaVersion","createdAt","updatedAt")
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [id, lib, name, description, version, state, data, id, null, 3, now, now],
      )
    }
    const found = await listExistingActions({ userId: f.userIdGlobal, isAdministrator: false }, f.teamMainId)
    // The team's own actions come before the shared ones: Buzz keeps the first of a name.
    expect(found.map((a) => a.library)).toEqual(['Plant Actions', 'Plant Actions', 'Common Actions'])
    expect(found.sort((a, b) => a.name.localeCompare(b.name))).toEqual([
      {
        library: 'Plant Actions',
        name: 'Broken',
        description: 'Data that cannot be read.',
        inputs: [],
        outputs: [],
        oid: '900000000000000004',
      },
      {
        library: 'Common Actions',
        name: 'Charge',
        description: '',
        inputs: ['Material', 'Amount'],
        outputs: ['Result'],
        oid: '900000000000000002',
      },
      {
        library: 'Plant Actions',
        name: 'Heat',
        description: 'Heats the contents, v2.',
        inputs: ['TargetTemperature'],
        outputs: ['Result'],
        oid: '900000000000000005',
      },
    ])
    await startJob()
    expect((buzz.state.uploads[0].existingActions as { name: string }[]).map((a) => a.name).sort()).toEqual([
      'Broken',
      'Charge',
      'Heat',
    ])
  })
})

describe('a job belongs to the author who started it', () => {
  it("lists only the author's own jobs", async () => {
    const mine = await startJob(f.userIdGlobal)
    const theirs = await startJob(f.userIdRegular)
    const ids = async (): Promise<string[]> =>
      ((await (await v2Req(f, 'GET', '/api/buzz/jobs')).json()) as { jobs: { id: string }[] }).jobs.map((j) => j.id)
    mockSessionAs(f.userIdGlobal)
    expect(await ids()).toEqual([mine])
    mockSessionAs(f.userIdRegular)
    expect(await ids()).toEqual([theirs])
  })

  it('forwards each job route for the owner', async () => {
    const id = await startJob()
    expect(await (await v2Req(f, 'GET', `/api/buzz/jobs/${id}/result`)).json()).toMatchObject({
      result: { marker: 'the result' },
    })
    const edits = { stepAction: { 'proc1-1': 'Heat' } }
    expect(await (await v2Req(f, 'PUT', `/api/buzz/jobs/${id}/edits`, { json: edits })).json()).toMatchObject({
      edits,
    })
    expect(buzz.state.edits).toEqual(edits)
    expect(await (await v2Req(f, 'GET', `/api/buzz/jobs/${id}/rerun-check?from=classify`)).json()).toEqual({
      editsLost: 2,
    })
    const rerun = await v2Req(f, 'POST', `/api/buzz/jobs/${id}/rerun`, { json: { from: 'actions' } })
    expect([rerun.status, await rerun.json()]).toEqual([
      202,
      expect.objectContaining({ status: 'queued', stage: 'actions' }),
    ])
    expect(await (await v2Req(f, 'POST', `/api/buzz/jobs/${id}/cancel`)).json()).toMatchObject({
      status: 'cancelled',
    })
    expect((await v2Req(f, 'DELETE', `/api/buzz/jobs/${id}`)).status).toBe(204)
    expect(await codeOf(await v2Req(f, 'GET', `/api/buzz/jobs/${id}`))).toEqual([404, 'not_found'])
  })

  it('answers 404 to anyone else, the same as for a job that does not exist', async () => {
    const id = await startJob(f.userIdGlobal)
    buzz.state.packages.set('proc1', await buzzPackage('Syrup'))
    const admin = await seedAdminUser(f)
    for (const user of [f.userIdRegular, admin]) {
      mockSessionAs(user)
      for (const jobId of [id, JOB_A]) {
        for (const [method, path, json] of [
          ['GET', `/api/buzz/jobs/${jobId}`, undefined],
          ['GET', `/api/buzz/jobs/${jobId}/result`, undefined],
          ['PUT', `/api/buzz/jobs/${jobId}/edits`, {}],
          ['GET', `/api/buzz/jobs/${jobId}/rerun-check?from=steps`, undefined],
          ['POST', `/api/buzz/jobs/${jobId}/rerun`, { from: 'steps' }],
          ['POST', `/api/buzz/jobs/${jobId}/cancel`, undefined],
          ['DELETE', `/api/buzz/jobs/${jobId}`, undefined],
          ['POST', `/api/buzz/jobs/${jobId}/drafts`, { procedureId: 'proc1' }],
        ] as const) {
          const res = await v2Req(f, method, path, { json })
          expect([user, method, path, ...(await codeOf(res))]).toEqual([user, method, path, 404, 'not_found'])
        }
      }
    }
    expect(buzz.state.jobs.has(id)).toBe(true)
    expect(buzz.state.edits).toBeUndefined()
    expect(await workflowsNamed('Syrup')).toBe(0)
  })

  it('does not pass anything that is not a job id on to Buzz', async () => {
    for (const bad of ['nope', '..%2Fhealth', 'AAAAAAAAAAAAAAAAAAAAAAAA', `${JOB_A}0`]) {
      expect(await codeOf(await v2Req(f, 'GET', `/api/buzz/jobs/${bad}`))).toEqual([404, 'not_found'])
    }
    expect(buzz.state.calls).toEqual([])
  })

  it('shows an administrator every job, but only who, when, which file and how it stands', async () => {
    const id = await startJob(f.userIdRegular)
    expect(await codeOf(await v2Req(f, 'GET', '/api/buzz/admin/jobs'))).toEqual([403, 'forbidden'])
    mockSessionAs(await seedAdminUser(f))
    const body = (await (await v2Req(f, 'GET', '/api/buzz/admin/jobs')).json()) as { jobs: unknown[] }
    expect(body.jobs).toEqual([
      {
        id,
        userId: f.userIdRegular,
        userName: 'user@example.com',
        fileName: 'Syrup SOP.pdf',
        fileBytes: 2009,
        status: 'done',
        createdAt: '2026-12-14T10:00:00.000Z',
        model: 'test-model',
      },
    ])
  })
})

describe('the Buzz settings', () => {
  const settings = { model: 'big-model', apiKey: 'k' }
  const all: [string, string, unknown?][] = [
    ['GET', '/api/buzz/admin/settings'],
    ['PUT', '/api/buzz/admin/settings', { settings }],
    ['DELETE', '/api/buzz/admin/settings'],
    ['POST', '/api/buzz/admin/settings/test', { settings }],
  ]

  it('are for administrators only', async () => {
    mockSessionAs(f.userIdRegular)
    for (const [method, url, body] of all) {
      expect(await codeOf(await v2Req(f, method, url, { json: body })), `${method} ${url}`).toEqual([403, 'forbidden'])
    }
    expect(buzz.state.calls).toEqual([])
  })

  it('go to Buzz with the administrator as the one who changed them, whatever the browser says', async () => {
    const admin = await seedAdminUser(f)
    mockSessionAs(admin)
    expect(await (await v2Req(f, 'GET', '/api/buzz/admin/settings')).json()).toMatchObject({ hasApiKey: true })
    expect(
      (await v2Req(f, 'PUT', '/api/buzz/admin/settings', { json: { settings, userId: 'someone-else' } })).status,
    ).toBe(200)
    expect((await v2Req(f, 'DELETE', '/api/buzz/admin/settings')).status).toBe(200)
    expect(await (await v2Req(f, 'POST', '/api/buzz/admin/settings/test', { json: { settings } })).json()).toEqual({
      ok: true,
      ms: 5,
    })
    expect(buzz.state.settingsCalls).toEqual([{ settings, userId: admin }, { reset: admin }, { settings }])
  })

  it('pass on which values Buzz refused', async () => {
    mockSessionAs(await seedAdminUser(f))
    buzz.state.answer = { status: 422, body: { code: 'bad_settings', fields: ['modelUrl', 'chunkWords'] } }
    const res = await v2Req(f, 'PUT', '/api/buzz/admin/settings', { json: { settings } })
    expect([res.status, await res.json()]).toEqual([
      422,
      { code: 'buzz_bad_settings', fields: ['modelUrl', 'chunkWords'] },
    ])
    buzz.state.answer = { status: 409, body: { code: 'settings_changed' } }
    expect(await codeOf(await v2Req(f, 'PUT', '/api/buzz/admin/settings', { json: { settings } }))).toEqual([
      409,
      'buzz_settings_changed',
    ])
  })
})

describe('when Buzz does not answer', () => {
  it('says so, for a service that is down, one that hangs, and one that fails or refuses the secret', async () => {
    const id = await startJob()
    const attempts: (() => Promise<Response>)[] = [
      () => v2Req(f, 'GET', '/api/buzz/jobs'),
      () => v2Req(f, 'GET', `/api/buzz/jobs/${id}`),
      () => upload(startForm()),
      () => draft(id),
    ]
    buzz.state.down = true
    for (const attempt of attempts) expect(await codeOf(await attempt())).toEqual([502, 'buzz_unavailable'])
    buzz.state.down = false
    buzz.state.hang = true
    const started = Date.now()
    expect(await codeOf(await v2Req(f, 'GET', '/api/buzz/jobs'))).toEqual([502, 'buzz_unavailable'])
    expect(Date.now() - started).toBeLessThan(2000)
    buzz.state.hang = false
    // Time can also run out after the answer has started to arrive.
    buzz.state.stall = true
    expect(await codeOf(await v2Req(f, 'GET', '/api/buzz/jobs'))).toEqual([502, 'buzz_unavailable'])
    expect(await codeOf(await v2Req(f, 'GET', `/api/buzz/jobs/${id}`))).toEqual([502, 'buzz_unavailable'])
    buzz.state.stall = false
    for (const answer of [
      { status: 500, body: { code: 'internal' } },
      { status: 401, body: { code: 'unauthenticated' } },
    ]) {
      buzz.state.answer = answer
      expect(await codeOf(await v2Req(f, 'GET', '/api/buzz/jobs'))).toEqual([502, 'buzz_unavailable'])
    }
    // The rest of Designer is untouched.
    expect((await v2Req(f, 'GET', '/api/v2/me')).status).toBe(200)
  })

  it("passes on Buzz's own refusals under Designer's codes", async () => {
    const id = await startJob()
    const original = buzz.fetch
    // The owner check reads the job first; only the call after it is refused.
    const refuseSecond = (status: number, body: unknown): void => {
      let n = 0
      holder.fetch = (input, init) => {
        n += 1
        if (n !== 2) return original(input, init)
        return Promise.resolve(
          new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }),
        )
      }
    }
    refuseSecond(409, { code: 'not_ready' })
    expect(await codeOf(await v2Req(f, 'GET', `/api/buzz/jobs/${id}/result`))).toEqual([409, 'buzz_not_ready'])
    refuseSecond(422, { code: 'bad_edits', message: '"Heat" is already an action.' })
    const bad = await v2Req(f, 'PUT', `/api/buzz/jobs/${id}/edits`, { json: {} })
    expect([bad.status, await bad.json()]).toEqual([
      422,
      { code: 'buzz_bad_edits', message: '"Heat" is already an action.' },
    ])
    refuseSecond(409, { code: 'busy' })
    expect(await codeOf(await v2Req(f, 'POST', `/api/buzz/jobs/${id}/rerun`, { json: { from: 'steps' } }))).toEqual([
      409,
      'buzz_busy',
    ])
    refuseSecond(422, { code: 'bad_request' })
    expect(await codeOf(await v2Req(f, 'GET', `/api/buzz/jobs/${id}/rerun-check?from=bake`))).toEqual([
      422,
      'bad_request',
    ])
    refuseSecond(418, { code: 'something_new' })
    expect(await codeOf(await v2Req(f, 'GET', `/api/buzz/jobs/${id}/result`))).toEqual([502, 'buzz_unavailable'])
  })

  it('sends the shared secret with every call and never shows it', async () => {
    const id = await startJob()
    const shown: string[] = []
    for (const res of [
      await v2Req(f, 'GET', '/api/buzz/jobs'),
      await v2Req(f, 'GET', `/api/buzz/jobs/${id}/result`),
      await v2Req(f, 'GET', '/api/v2/me'),
    ]) {
      shown.push(await res.text(), JSON.stringify([...res.headers]))
    }
    expect(buzz.state.secrets.length).toBeGreaterThan(3)
    expect(new Set(buzz.state.secrets)).toEqual(new Set([SECRET]))
    for (const text of shown) expect(text).not.toContain(SECRET)
  })
})

describe('POST /api/buzz/jobs/:id/drafts', () => {
  it('imports the package as the author and says where it is', async () => {
    const id = await startJob()
    buzz.state.packages.set('proc1', await buzzPackage('Syrup'))
    const res = await draft(id)
    expect(res.status).toBe(200)
    const body = (await res.json()) as { rootSpecId: string; libraryId: string; name: string }
    expect(body.libraryId).toBe(f.libSharedId)
    expect(body.name).toBe('Syrup')
    const [row] = await rawQuery<{ name: string; state: string }>(
      'SELECT name, state FROM "specification" WHERE id = $1',
      [body.rootSpecId],
    )
    expect(row).toEqual({ name: 'Syrup', state: 'Draft' })
    expect(await envLibraries()).toBe(1)
    expect(buzz.state.draftPosts).toEqual([{ procedureId: 'proc1', ref: body.rootSpecId }])
  })

  it('refuses a second draft of the same procedure and says where the first one is', async () => {
    const id = await startJob()
    buzz.state.packages.set('proc1', await buzzPackage('Syrup'))
    const first = (await (await draft(id)).json()) as { rootSpecId: string }
    const again = await draft(id)
    expect([again.status, await again.json()]).toEqual([
      409,
      { code: 'buzz_draft_exists', rootSpecId: first.rootSpecId, libraryId: f.libSharedId },
    ])
    expect(await workflowsNamed('Syrup')).toBe(1)

    // Once the author has deleted that draft, a new one may be made.
    await rawQuery('DELETE FROM "specification" WHERE id = $1', [first.rootSpecId])
    expect((await draft(id)).status).toBe(200)
    expect(await workflowsNamed('Syrup')).toBe(1)
  })

  it('names the draft as the library holds it, which is not the asked name when that was taken', async () => {
    buzz.state.packages.set('proc1', await buzzPackage('Syrup'))
    await draft(await startJob())
    const res = await draft(await startJob())
    expect(res.status).toBe(200)
    const body = (await res.json()) as { rootSpecId: string; name: string }
    const [row] = await rawQuery<{ name: string }>('SELECT name FROM "specification" WHERE id = $1', [body.rootSpecId])
    expect(row.name).not.toBe('Syrup')
    expect(body.name).toBe(row.name)
  })

  it('makes no second copy when Buzz could not be told about the first', async () => {
    const id = await startJob()
    buzz.state.packages.set('proc1', await buzzPackage('Syrup'))
    buzz.state.refuseDraftPosts = true
    const first = (await (await draft(id)).json()) as { rootSpecId: string }
    expect(first.rootSpecId).toBeTruthy()
    const drafts = () => count(`SELECT count(*) AS c FROM "specification" WHERE "libraryId" = $1`, [f.libSharedId])
    const before = await drafts()

    const again = await draft(id)
    expect([again.status, await again.json()]).toEqual([
      409,
      { code: 'buzz_draft_exists', rootSpecId: first.rootSpecId, libraryId: f.libSharedId },
    ])
    expect(await drafts()).toBe(before)

    // Buzz is told as soon as it answers again.
    buzz.state.refuseDraftPosts = false
    expect((await draft(id)).status).toBe(409)
    expect(buzz.state.draftPosts).toEqual([{ procedureId: 'proc1', ref: first.rootSpecId }])
  })

  it('makes one draft when the button is pressed twice at once', async () => {
    const id = await startJob()
    buzz.state.packages.set('proc1', await buzzPackage('Syrup'))
    const statuses = (await Promise.all([draft(id), draft(id)])).map((r) => r.status).sort()
    expect(statuses).toEqual([200, 409])
    expect(await workflowsNamed('Syrup')).toBe(1)
  })

  it('imports a second procedure of the job into the same libraries, with no warning', async () => {
    const id = await startJob()
    buzz.state.packages.set('proc1', await buzzPackage('Syrup - Mixing'))
    buzz.state.packages.set('proc2', await buzzPackage('Syrup - Cooling'))
    expect((await draft(id, { procedureId: 'proc1' })).status).toBe(200)
    expect((await draft(id, { procedureId: 'proc2' })).status).toBe(200)
    expect(await workflowsNamed('Syrup - Mixing')).toBe(1)
    expect(await workflowsNamed('Syrup - Cooling')).toBe(1)
    expect(await envLibraries()).toBe(1)
  })

  it('treats any import warning as a failure and leaves nothing imported', async () => {
    const id = await startJob()
    buzz.state.packages.set('proc1', await buzzPackage('Syrup', true))
    const res = await draft(id)
    const body = (await res.json()) as { code: string; warnings: string[] }
    expect([res.status, body.code]).toEqual([422, 'buzz_import_warnings'])
    expect(body.warnings).toEqual([expect.stringContaining(ENV_NAME)])
    expect(await workflowsNamed('Syrup')).toBe(0)
    expect(await envLibraries()).toBe(0)
    expect(buzz.state.draftPosts).toEqual([])
  })

  it("passes on Buzz's refusal to hand out a package that fails its checks", async () => {
    const id = await startJob()
    const original = buzz.fetch
    holder.fetch = (input, init) =>
      String(input).includes('/packages/')
        ? Promise.resolve(
            new Response(JSON.stringify({ code: 'package_invalid', problems: ['Syrup: step 3 has no way out.'] }), {
              status: 422,
            }),
          )
        : original(input, init)
    const res = await draft(id)
    expect([res.status, await res.json()]).toEqual([
      422,
      { code: 'buzz_package_invalid', problems: ['Syrup: step 3 has no way out.'] },
    ])
  })

  it('answers 404 for a procedure the job does not have, and 422 without a usable procedure id', async () => {
    const id = await startJob()
    expect(await codeOf(await draft(id, { procedureId: 'proc9' }))).toEqual([404, 'not_found'])
    expect(await codeOf(await draft(id, {}))).toEqual([422, 'schema_mismatch'])
    expect(await codeOf(await draft(id, { procedureId: '../x' }))).toEqual([422, 'schema_mismatch'])
  })

  it('checks the rights again: an author who lost them since the job started is refused', async () => {
    const author = await seedMember('buzz-was-librarian', ['role-author', 'role-librarian'])
    const id = await startJob(author)
    buzz.state.packages.set('proc1', await buzzPackage('Syrup'))
    await rawQuery(`DELETE FROM "user_team_role" WHERE "userId" = $1 AND "roleId" = 'role-librarian'`, [author])
    expect(await codeOf(await draft(id))).toEqual([403, 'buzz_needs_library_rights'])
    expect(await workflowsNamed('Syrup')).toBe(0)
    expect(await envLibraries()).toBe(0)
  })
})
