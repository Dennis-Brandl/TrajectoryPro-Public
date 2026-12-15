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

// /api/buzz/*: Designer's side of the Buzz add-on. Mounted only when BUZZ_URL and
// BUZZ_SHARED_SECRET are set. The browser talks only to these routes; they check the
// session and the author's rights, then call the Buzz service with the shared secret.
//
// Buzz has no accounts. A job belongs to the author who started it, and it is this file
// that enforces it: every job route answers 404 to anyone else, administrators included.
//
// Nothing here logs: file contents, names from a document and Buzz's answers stay out of
// Designer's logs.

import { Hono, type Context } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { specReadDao, type Library } from '../dao/specReadDao'
import { v2ErrorBody, type V2ErrorCode } from '../errors/v2'
import { v2RequireOrigin, v2RequireSession, type V2Session } from '../middleware/v2/permissions'
import { rateLimitV2 } from '../middleware/v2/rateLimitV2'
import { loadPrincipal, can, canDo } from '../authz/policy'
import { rawQuery } from '../lib/db'
import { MAX_BUZZ_PDF_BYTES, MAX_BUZZ_REQUEST_BYTES } from '../limits'
import { importWorkflowPackage, ImportWarningsError, PackageImportError } from '../packageFormat/importWorkflowPackage'
import { buzzSettings, BuzzUnavailableError, createBuzzClient, type BuzzClient } from '../buzz/buzzClient'
import { listExistingActions } from '../buzz/existingActions'

type Variables = { v2Session: V2Session }
type Ctx = Context<{ Variables: Variables }>

const JOB_ID = /^[a-f0-9]{24}$/
const PROCEDURE_ID = /^[A-Za-z0-9_-]{1,64}$/
const MAX_DRAFT_NAME_LENGTH = 100

/** What Buzz says about a job. Only the fields Designer reads are named. */
interface BuzzJob {
  id: string
  owner: { userId: string; userName: string; teamId: string; libraryId: string }
  fileName: string
  fileBytes: number
  status: string
  createdAt: string
  finishedAt?: string
  model: string
  draftRefs?: Record<string, string>
}

/** Buzz's refusal codes, as Designer's. A code that is not here is treated as Buzz not answering. */
const BUZZ_CODES: Record<string, V2ErrorCode> = {
  not_found: 'not_found',
  bad_request: 'bad_request',
  too_large: 'payload_too_large',
  not_a_pdf: 'buzz_not_a_pdf',
  not_ready: 'buzz_not_ready',
  bad_edits: 'buzz_bad_edits',
  bad_settings: 'buzz_bad_settings',
  settings_changed: 'buzz_settings_changed',
  busy: 'buzz_busy',
  package_invalid: 'buzz_package_invalid',
}

type RefusalStatus = 403 | 404 | 409 | 413 | 422
interface Refusal {
  status: RefusalStatus
  body: Record<string, unknown>
}

/** Turns a 4xx answer of Buzz into what Designer answers. */
async function refusalOf(res: Response): Promise<Refusal> {
  const body = (await res.json().catch(() => null)) as {
    code?: unknown
    message?: unknown
    problems?: unknown
    fields?: unknown
  } | null
  const code = typeof body?.code === 'string' ? BUZZ_CODES[body.code] : undefined
  if (!code || ![403, 404, 409, 413, 422].includes(res.status)) throw new BuzzUnavailableError()
  const extra: Record<string, unknown> = {}
  if (typeof body?.message === 'string') extra.message = body.message
  if (Array.isArray(body?.problems)) extra.problems = body.problems.filter((p) => typeof p === 'string')
  if (Array.isArray(body?.fields)) extra.fields = body.fields.filter((f) => typeof f === 'string')
  return { status: res.status as RefusalStatus, body: v2ErrorBody(code, extra) }
}

/** Buzz's answer, passed to the client as it is (success) or under Designer's codes (refusal). */
async function pass(c: Ctx, res: Response): Promise<Response> {
  if (res.status === 204) return c.body(null, 204)
  if (res.ok) return c.json((await res.json()) as Record<string, unknown>, res.status as 200 | 201 | 202)
  const refusal = await refusalOf(res)
  return c.json(refusal.body, refusal.status)
}

/**
 * The library a draft goes into, if this author may put one there: a workflow library they can
 * see and create workflows in, in a team where they may also create environment and action
 * libraries. The package import creates those two libraries without checking that right itself.
 */
async function checkTarget(session: V2Session, libraryId: string): Promise<{ lib: Library } | Refusal> {
  const lib = await specReadDao.getLibrary({ sessionUserId: session.userId }, libraryId)
  if (!lib || lib.entityType !== 'workflow') return { status: 404, body: v2ErrorBody('not_found') }
  const principal = await loadPrincipal(session.userId)
  if (!principal) return { status: 404, body: v2ErrorBody('not_found') }
  if (!canDo(principal, 'create', lib)) return { status: 403, body: v2ErrorBody('forbidden') }
  if (!can(principal, 'environment:library.create', lib) || !can(principal, 'action:library.create', lib)) {
    return { status: 403, body: v2ErrorBody('buzz_needs_library_rights') }
  }
  return { lib }
}

export function createBuzzRoutes(client: BuzzClient): Hono<{ Variables: Variables }> {
  const app = new Hono<{ Variables: Variables }>()
  app.use('*', v2RequireOrigin)
  app.use('*', v2RequireSession)
  app.use('*', rateLimitV2)

  /** Buzz not answering is one plain answer, whichever route met it. */
  const guard =
    (handler: (c: Ctx) => Promise<Response>) =>
    async (c: Ctx): Promise<Response> => {
      try {
        return await handler(c)
      } catch (err) {
        if (err instanceof BuzzUnavailableError) return c.json(v2ErrorBody('buzz_unavailable'), 502)
        throw err
      }
    }
  const notFound = (c: Ctx): Response => c.json(v2ErrorBody('not_found'), 404)

  /** The job, if it exists and this author started it. Anything else is "not found". */
  async function ownJob(c: Ctx): Promise<BuzzJob | null> {
    const id = c.req.param('id') ?? ''
    if (!JOB_ID.test(id)) return null
    const res = await client.request('GET', `/jobs/${id}`)
    if (res.status === 404) return null
    if (!res.ok) throw new BuzzUnavailableError()
    const job = (await res.json()) as BuzzJob
    return job?.owner?.userId === c.get('v2Session').userId ? job : null
  }

  /** A job route that only needs the owner check: the rest is Buzz's answer. */
  const forward = (call: (c: Ctx, job: BuzzJob) => Promise<Response>): ((c: Ctx) => Promise<Response>) =>
    guard(async (c) => {
      const job = await ownJob(c)
      return job ? pass(c, await call(c, job)) : notFound(c)
    })
  /** The same, for a route that sends the client's JSON body on. */
  const forwardBody = (method: string, suffix: string): ((c: Ctx) => Promise<Response>) =>
    guard(async (c) => {
      const job = await ownJob(c)
      if (!job) return notFound(c)
      const body: unknown = await c.req.json().catch(() => undefined)
      if (body === undefined) return c.json(v2ErrorBody('schema_mismatch'), 422)
      return pass(c, await client.request(method, `/jobs/${job.id}${suffix}`, { json: body }))
    })

  app.post(
    '/jobs',
    bodyLimit({
      maxSize: MAX_BUZZ_REQUEST_BYTES,
      onError: (c) => c.json(v2ErrorBody('payload_too_large', { limit: MAX_BUZZ_PDF_BYTES }), 413),
    }),
    guard(async (c) => {
      const session = c.get('v2Session')
      let form: FormData
      try {
        form = await c.req.formData()
      } catch {
        return c.json(v2ErrorBody('schema_mismatch'), 422)
      }
      const file = form.get('file')
      const targetLibraryId = form.get('targetLibraryId')
      const rawName = form.get('draftName')
      const draftName = typeof rawName === 'string' ? rawName.trim() : ''
      if (!(file instanceof File)) return c.json(v2ErrorBody('schema_mismatch', { field: 'file' }), 422)
      if (typeof targetLibraryId !== 'string' || !targetLibraryId) {
        return c.json(v2ErrorBody('schema_mismatch', { field: 'targetLibraryId' }), 422)
      }
      if (draftName === '' || draftName.length > MAX_DRAFT_NAME_LENGTH) {
        return c.json(v2ErrorBody('schema_mismatch', { field: 'draftName' }), 422)
      }
      if (file.size > MAX_BUZZ_PDF_BYTES) {
        return c.json(v2ErrorBody('payload_too_large', { limit: MAX_BUZZ_PDF_BYTES }), 413)
      }

      const target = await checkTarget(session, targetLibraryId)
      if (!('lib' in target)) return c.json(target.body, target.status)

      const [user] = await rawQuery<{ name: string | null; email: string | null }>(
        'SELECT "name","email" FROM "user" WHERE "id" = $1',
        [session.userId],
      )
      const owner = {
        userId: session.userId,
        userName: user?.name?.trim() || user?.email || '',
        teamId: target.lib.teamId ?? '',
        libraryId: target.lib.id,
      }
      const out = new FormData()
      out.set('file', file, file.name)
      out.set('draftName', draftName)
      out.set('owner', JSON.stringify(owner))
      out.set('existingActions', JSON.stringify(await listExistingActions(session, target.lib.teamId)))
      return pass(c, await client.request('POST', '/jobs', { form: out, long: true }))
    }),
  )

  app.get(
    '/jobs',
    guard(async (c) => {
      const userId = encodeURIComponent(c.get('v2Session').userId)
      return pass(c, await client.request('GET', `/jobs?userId=${userId}`))
    }),
  )

  // Administrators see that jobs exist: who, when, which file, how it stands. Never the
  // draft's name, the document or the result.
  app.get(
    '/admin/jobs',
    guard(async (c) => {
      if (!c.get('v2Session').isAdministrator) return c.json(v2ErrorBody('forbidden'), 403)
      const res = await client.request('GET', '/jobs')
      if (!res.ok) throw new BuzzUnavailableError()
      const { jobs } = (await res.json()) as { jobs: BuzzJob[] }
      return c.json({
        jobs: jobs.map((j) => ({
          id: j.id,
          userId: j.owner.userId,
          userName: j.owner.userName,
          fileName: j.fileName,
          fileBytes: j.fileBytes,
          status: j.status,
          createdAt: j.createdAt,
          ...(j.finishedAt ? { finishedAt: j.finishedAt } : {}),
          model: j.model,
        })),
      })
    }),
  )

  /** A route for administrators: Buzz keeps the settings itself, and its answer never holds the key. */
  const adminOnly = (call: (c: Ctx) => Promise<Response>): ((c: Ctx) => Promise<Response>) =>
    guard(async (c) => {
      if (!c.get('v2Session').isAdministrator) return c.json(v2ErrorBody('forbidden'), 403)
      return pass(c, await call(c))
    })
  const sentSettings = async (c: Ctx): Promise<unknown> =>
    ((await c.req.json().catch(() => null)) as { settings?: unknown } | null)?.settings
  app.get(
    '/admin/settings',
    adminOnly(() => client.request('GET', '/settings')),
  )
  app.put(
    '/admin/settings',
    adminOnly(async (c) =>
      client.request('PUT', '/settings', {
        json: { settings: await sentSettings(c), userId: c.get('v2Session').userId },
      }),
    ),
  )
  app.delete(
    '/admin/settings',
    adminOnly((c) => client.request('DELETE', `/settings?userId=${encodeURIComponent(c.get('v2Session').userId)}`)),
  )
  // Long: a model that is not loaded yet can take a minute to answer.
  app.post(
    '/admin/settings/test',
    adminOnly(async (c) =>
      client.request('POST', '/settings/test', { json: { settings: await sentSettings(c) }, long: true }),
    ),
  )

  app.get(
    '/jobs/:id',
    guard(async (c) => {
      const job = await ownJob(c)
      return job ? c.json(job as unknown as Record<string, unknown>) : notFound(c)
    }),
  )
  app.get(
    '/jobs/:id/result',
    forward((_c, job) => client.request('GET', `/jobs/${job.id}/result`)),
  )
  app.put('/jobs/:id/edits', forwardBody('PUT', '/edits'))
  app.get(
    '/jobs/:id/rerun-check',
    forward((c, job) =>
      client.request('GET', `/jobs/${job.id}/rerun-check?from=${encodeURIComponent(c.req.query('from') ?? '')}`),
    ),
  )
  app.post('/jobs/:id/rerun', forwardBody('POST', '/rerun'))
  app.post(
    '/jobs/:id/cancel',
    forward((_c, job) => client.request('POST', `/jobs/${job.id}/cancel`)),
  )
  app.delete(
    '/jobs/:id',
    forward((_c, job) => client.request('DELETE', `/jobs/${job.id}`)),
  )

  // One draft at a time per procedure: a second press while the first is importing would
  // otherwise make a second workflow.
  const creating = new Set<string>()
  // Drafts that Buzz could not be told about, by job and procedure. Without this a second press would
  // import a second copy. Kept in memory: after a restart of Designer that protection is gone for them.
  const untold = new Map<string, string>()
  const tellBuzz = async (jobId: string, procedureId: string, ref: string): Promise<void> => {
    const key = `${jobId}:${procedureId}`
    try {
      const res = await client.request('POST', `/jobs/${jobId}/drafts/${procedureId}`, { json: { ref } })
      // Buzz no longer has the job or the procedure: there is nobody left to tell.
      if (res.ok || res.status === 404) untold.delete(key)
      else untold.set(key, ref)
    } catch {
      untold.set(key, ref)
    }
  }

  app.post(
    '/jobs/:id/drafts',
    guard(async (c) => {
      const session = c.get('v2Session')
      const job = await ownJob(c)
      if (!job) return notFound(c)
      const body = (await c.req.json().catch(() => null)) as { procedureId?: unknown } | null
      const procedureId = body?.procedureId
      if (typeof procedureId !== 'string' || !PROCEDURE_ID.test(procedureId)) {
        return c.json(v2ErrorBody('schema_mismatch', { field: 'procedureId' }), 422)
      }
      // The rights are checked again: they may have changed since the job was started.
      const libraryId = job.owner.libraryId
      const target = await checkTarget(session, libraryId)
      if (!('lib' in target)) return c.json(target.body, target.status)

      const key = `${job.id}:${procedureId}`
      if (creating.has(key)) return c.json(v2ErrorBody('buzz_busy'), 409)
      creating.add(key)
      try {
        // Read the job again now that no other request can be creating this draft.
        const fresh = await ownJob(c)
        if (!fresh) return notFound(c)
        const notTold = fresh.draftRefs?.[procedureId] === undefined ? untold.get(key) : undefined
        if (notTold) await tellBuzz(job.id, procedureId, notTold)
        const earlier = fresh.draftRefs?.[procedureId] ?? notTold
        if (earlier) {
          const [still] = await rawQuery<{ id: string }>(
            'SELECT "id" FROM "specification" WHERE "id" = $1 AND "libraryId" = $2',
            [earlier, libraryId],
          )
          // The author may have deleted that draft; then a new one may be made.
          if (still) return c.json(v2ErrorBody('buzz_draft_exists', { rootSpecId: earlier, libraryId }), 409)
        }

        const pkg = await client.request('GET', `/jobs/${job.id}/packages/${procedureId}`, { long: true })
        if (!pkg.ok) {
          const refusal = await refusalOf(pkg)
          return c.json(refusal.body, refusal.status)
        }
        let outcome
        try {
          outcome = await importWorkflowPackage({
            bytes: Buffer.from(await pkg.arrayBuffer()),
            targetLibraryId: libraryId,
            session,
            // A draft that imported "with warnings" would be missing a library or a link. All or nothing.
            failOnWarnings: true,
          })
        } catch (err) {
          if (err instanceof ImportWarningsError) {
            return c.json(v2ErrorBody('buzz_import_warnings', { warnings: err.warnings }), 422)
          }
          if (err instanceof PackageImportError) return c.json(err.body, err.status)
          throw err
        }
        // Tell Buzz which draft this became. The draft is in Designer whatever Buzz answers.
        await tellBuzz(job.id, procedureId, outcome.rootSpecId)
        // The import gives the draft another name when the library already holds one of that name.
        const [made] = await rawQuery<{ name: string }>('SELECT "name" FROM "specification" WHERE "id" = $1', [
          outcome.rootSpecId,
        ])
        return c.json({ rootSpecId: outcome.rootSpecId, libraryId, name: made?.name ?? '' })
      } finally {
        creating.delete(key)
      }
    }),
  )

  return app
}

/** Mounts /api/buzz on `app` when Buzz is set up. Returns whether it did. */
export function mountBuzz(app: Hono, env: Record<string, string | undefined> = process.env): boolean {
  const settings = buzzSettings(env)
  if (!settings) return false
  app.route('/api/buzz', createBuzzRoutes(createBuzzClient(settings)))
  return true
}
