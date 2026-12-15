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

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { BuzzConfig } from '../config.ts';
import type { JobQueue } from '../job/queue.ts';
import { readResult, STAGE_NAMES, type StageName } from '../job/run.ts';
import { buildPackage, draftNames } from '../job/stages.ts';
import type { Job, JobStore } from '../job/store.ts';
import { applyEdits, canonicalEdits, EditError, editsLostBy, EMPTY_EDITS, parseEdits, type Edits } from '../review/edits.ts';
import type { ExistingAction, JobResult } from '../types.ts';
import { checkModel } from '../model/client.ts';
import { SettingsChangedError, SettingsError, SettingsStore } from '../settings.ts';
import { auditJob, auditSettings } from './audit.ts';
import type { JobOwner, Review } from './types.ts';

/** `cfg` is what Buzz was started with; `settings` holds what an administrator may change while it runs. */
export interface AppDeps { store: JobStore; queue: JobQueue; cfg: BuzzConfig; settings?: SettingsStore }

/** Less than Designer waits for the answer. A model that is not loaded yet can take a minute to answer at all. */
const CHECK_TIMEOUT_MS = 110_000;

const INCOMING = 'incoming';
/** Room in an upload for everything that is not the PDF: the names of the actions the author already has. */
const FORM_EXTRA_BYTES = 8 * 1024 * 1024;
const MAX_EXISTING_ACTIONS = 5000;
const digest = (s: string): Buffer => createHash('sha256').update(s).digest();
const isStage = (s: unknown): s is StageName => typeof s === 'string' && (STAGE_NAMES as readonly string[]).includes(s);
const isStrings = (x: unknown): x is string[] => Array.isArray(x) && x.every((s) => typeof s === 'string');

function parseOwner(text: unknown): JobOwner | undefined {
  try {
    const o = JSON.parse(String(text)) as Record<string, unknown>;
    const { userId, userName, teamId, libraryId } = o;
    if (typeof userId !== 'string' || userId === '' || typeof userName !== 'string' || typeof teamId !== 'string' || typeof libraryId !== 'string') return undefined;
    return { userId, userName, teamId, libraryId };
  } catch {
    return undefined;
  }
}

function parseExisting(text: unknown): ExistingAction[] | undefined {
  try {
    const list = JSON.parse(String(text)) as unknown;
    if (!Array.isArray(list) || list.length > MAX_EXISTING_ACTIONS) return undefined;
    const out: ExistingAction[] = [];
    for (const a of list as Record<string, unknown>[]) {
      if (!a || typeof a.library !== 'string' || typeof a.name !== 'string' || a.name.trim() === '' || typeof a.description !== 'string') return undefined;
      if (!isStrings(a.inputs) || !isStrings(a.outputs) || (a.oid !== undefined && typeof a.oid !== 'string')) return undefined;
      out.push({ library: a.library, name: a.name, description: a.description, inputs: a.inputs, outputs: a.outputs, ...(a.oid ? { oid: a.oid } : {}) });
    }
    return out;
  } catch {
    return undefined;
  }
}

/** The document's own name: no folders, no control characters, not too long. */
function cleanFileName(name: string): string {
  // eslint-disable-next-line no-control-regex
  const base = (name.split(/[\\/]/).pop() ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 200);
  return base === '' || base === '.' || base === '..' ? 'document.pdf' : base;
}

/**
 * The Buzz HTTP service. Only Mission Designer calls it: every route but `/health` needs the shared secret.
 * Buzz has no accounts. Designer says who owns a job and decides who may ask about it.
 */
export function createApp({ store, queue, cfg, settings = new SettingsStore(cfg) }: AppDeps): Hono {
  if (!cfg.sharedSecret || cfg.sharedSecret.length < 32) throw new Error('BUZZ_SHARED_SECRET must be set, to at least 32 characters.');
  const wanted = digest(cfg.sharedSecret);
  const app = new Hono();

  app.get('/health', (c) => c.json({ ok: true }));
  app.use('*', async (c, next) => {
    // Both sides are hashed first, so the comparison takes the same time whatever was sent.
    if (!timingSafeEqual(digest(c.req.header('x-buzz-secret') ?? ''), wanted)) return c.json({ code: 'unauthenticated' }, 401);
    await next();
  });
  app.notFound((c) => c.json({ code: 'not_found' }, 404));
  // An error's message may carry words of a document, so it is neither sent nor logged.
  app.onError((_err, c) => c.json({ code: 'internal' }, 500));

  const find = (id: string): Job | undefined => {
    try {
      const job = store.get(id);
      return job && !store.status(id).deleted ? job : undefined;
    } catch {
      return undefined;
    }
  };
  const notFound = (c: Context) => c.json({ code: 'not_found' }, 404);
  const notReady = (c: Context) => c.json({ code: 'not_ready' }, 409);
  const isDone = (job: Job): boolean => store.status(job.id).status === 'done';
  const readEdits = (id: string): Edits => ({ ...EMPTY_EDITS, ...(store.readStage<Partial<Edits>>(id, 'edits') ?? {}) });
  const edited = (job: Job): JobResult => applyEdits(readResult(store, job.id), readEdits(job.id));
  const review = (job: Job): Review => {
    const assembled = store.readStage<{ packages: Review['packages']; problems: string[] }>(job.id, 'assemble');
    return { job: store.summary(job.id, settings.current().model), result: edited(job), edits: readEdits(job.id), packages: assembled?.packages ?? [], problems: assembled?.problems ?? [] };
  };

  // Designer lets only administrators call these. The key goes in and never comes out.
  const badSettings = (c: Context, e: unknown) => {
    if (e instanceof SettingsError) return c.json({ code: 'bad_settings', fields: e.fields }, 422);
    if (e instanceof SettingsChangedError) return c.json({ code: 'settings_changed' }, 409);
    throw e;
  };
  const userOf = (x: unknown): string => (typeof x === 'string' ? x.slice(0, 200) : '');
  app.get('/settings', (c) => c.json(settings.view()));
  app.put('/settings', async (c) => {
    const body = await c.req.json().catch(() => undefined) as { settings?: unknown; userId?: unknown } | undefined;
    try {
      const changed = settings.save(body?.settings);
      if (changed.length > 0) auditSettings(cfg.dataDir, 'settings', userOf(body?.userId), changed);
    } catch (e) {
      return badSettings(c, e);
    }
    return c.json(settings.view());
  });
  app.delete('/settings', (c) => {
    auditSettings(cfg.dataDir, 'settings-reset', userOf(c.req.query('userId')), settings.reset());
    return c.json(settings.view());
  });
  app.post('/settings/test', async (c) => {
    const body = await c.req.json().catch(() => undefined) as { settings?: unknown } | undefined;
    let candidate: BuzzConfig;
    try {
      candidate = settings.candidate(body?.settings);
    } catch (e) {
      return badSettings(c, e);
    }
    return c.json(await checkModel(candidate, CHECK_TIMEOUT_MS));
  });

  app.post('/jobs', bodyLimit({ maxSize: cfg.maxBytes + FORM_EXTRA_BYTES, onError: (c) => c.json({ code: 'too_large' }, 413) }), async (c) => {
    const bad = () => c.json({ code: 'bad_request' }, 422);
    let form: Record<string, string | File>;
    try {
      form = await c.req.parseBody();
    } catch {
      return bad();
    }
    const file = form.file;
    if (!(file instanceof File)) return bad();
    if (file.size > cfg.maxBytes) return c.json({ code: 'too_large' }, 413);
    const draftName = typeof form.draftName === 'string' ? form.draftName.trim() : '';
    const owner = parseOwner(form.owner);
    const existingActions = parseExisting(form.existingActions);
    if (draftName === '' || draftName.length > 100 || !owner || !existingActions) return bad();
    const bytes = Buffer.from(await file.arrayBuffer());
    if (!bytes.subarray(0, 1024).includes('%PDF-')) return c.json({ code: 'not_a_pdf' }, 422);

    const incoming = path.join(cfg.dataDir, INCOMING);
    fs.mkdirSync(incoming, { recursive: true });
    const pdfPath = path.join(incoming, `${randomBytes(12).toString('hex')}.pdf`);
    let job: Job;
    try {
      fs.writeFileSync(pdfPath, bytes);
      job = store.create({ pdfPath, fileName: cleanFileName(file.name), draftName, existingActions, owner });
    } finally {
      fs.rmSync(pdfPath, { force: true });
    }
    // Designer stops waiting for a slow upload and tells the author it failed. A job that turned up
    // later in their list, from a document they think was not taken, would be a surprise.
    // (One turn of the event loop first, so that a caller who left while the files were written is seen.)
    await new Promise((r) => setImmediate(r));
    if (c.req.raw.signal.aborted) {
      store.delete(job.id);
      return c.json({ code: 'bad_request' }, 422);
    }
    auditJob(store, settings.current(), 'created', job.id);
    queue.enqueue(job.id);
    return c.json({ id: job.id }, 201);
  });

  app.get('/jobs', (c) => {
    const userId = c.req.query('userId');
    const jobs = store.list(settings.current().model);
    return c.json({ jobs: userId === undefined ? jobs : jobs.filter((j) => j.owner.userId === userId) });
  });

  app.get('/jobs/:id', (c) => {
    const job = find(c.req.param('id'));
    return job ? c.json(store.summary(job.id, settings.current().model)) : notFound(c);
  });

  app.get('/jobs/:id/result', (c) => {
    const job = find(c.req.param('id'));
    if (!job) return notFound(c);
    return isDone(job) ? c.json(review(job)) : notReady(c);
  });

  app.put('/jobs/:id/edits', async (c) => {
    const job = find(c.req.param('id'));
    if (!job) return notFound(c);
    if (!isDone(job)) return notReady(c);
    let edits: Edits;
    try {
      const result = readResult(store, job.id);
      // The author names actions as the screen shows them; they are stored by the names Buzz first gave them.
      edits = canonicalEdits(result, readEdits(job.id), parseEdits(await c.req.json().catch(() => undefined)));
      // Applying them is the check: a name already in use, or an existing action renamed, is refused here.
      applyEdits(result, edits);
    } catch (e) {
      if (e instanceof EditError) return c.json({ code: 'bad_edits', message: e.message }, 422);
      throw e;
    }
    store.writeStage(job.id, 'edits', edits);
    return c.json(review(job));
  });

  app.get('/jobs/:id/rerun-check', (c) => {
    const job = find(c.req.param('id'));
    if (!job) return notFound(c);
    const from = c.req.query('from');
    if (!isStage(from)) return c.json({ code: 'bad_request' }, 422);
    return c.json({ editsLost: editsLostBy(readEdits(job.id), from) });
  });

  app.post('/jobs/:id/rerun', async (c) => {
    const job = find(c.req.param('id'));
    if (!job) return notFound(c);
    const body = await c.req.json().catch(() => undefined) as { from?: unknown } | undefined;
    if (!isStage(body?.from)) return c.json({ code: 'bad_request' }, 422);
    const { status } = store.status(job.id);
    if (status === 'queued' || status === 'running') return c.json({ code: 'busy' }, 409);
    queue.rerun(job.id, body.from);
    return c.json(store.summary(job.id, settings.current().model), 202);
  });

  app.post('/jobs/:id/cancel', (c) => {
    const job = find(c.req.param('id'));
    if (!job) return notFound(c);
    queue.cancel(job.id);
    return c.json(store.summary(job.id, settings.current().model));
  });

  app.delete('/jobs/:id', (c) => {
    const job = find(c.req.param('id'));
    if (!job) return notFound(c);
    auditJob(store, settings.current(), 'deleted', job.id);
    queue.remove(job.id);
    return c.body(null, 204);
  });

  app.get('/jobs/:id/packages/:procedureId', async (c) => {
    const job = find(c.req.param('id'));
    if (!job) return notFound(c);
    if (!isDone(job)) return notReady(c);
    let built: Awaited<ReturnType<typeof buildPackage>>;
    try {
      built = await buildPackage(job, edited(job), c.req.param('procedureId'), store.status(job.id).libraries ?? []);
    } catch {
      return c.json({ code: 'package_invalid', problems: ['Buzz could not build this draft.'] }, 422);
    }
    if (!built) return notFound(c);
    if (built.problems.length > 0) return c.json({ code: 'package_invalid', problems: built.problems }, 422);
    store.setStatus(job.id, { offered: { ...(store.status(job.id).offered ?? {}), [c.req.param('procedureId')]: built.library } });
    return new Response(Buffer.from(built.zip), { status: 200, headers: { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="${built.fileName}"` } });
  });

  app.post('/jobs/:id/drafts/:procedureId', async (c) => {
    const job = find(c.req.param('id'));
    if (!job) return notFound(c);
    if (!isDone(job)) return notReady(c);
    const procedureId = c.req.param('procedureId');
    if (!draftNames(job, readResult(store, job.id).procedures).has(procedureId)) return notFound(c);
    const body = await c.req.json().catch(() => undefined) as { ref?: unknown } | undefined;
    const status = store.status(job.id);
    // The package Designer has just imported is the one last handed out: its library is now in Designer.
    const library = status.offered?.[procedureId];
    const libraries = status.libraries ?? [];
    store.setStatus(job.id, {
      draftsCreated: status.draftsCreated.includes(procedureId) ? status.draftsCreated : [...status.draftsCreated, procedureId],
      draftRefs: typeof body?.ref === 'string' && body.ref.length <= 200 ? { ...status.draftRefs, [procedureId]: body.ref } : status.draftRefs,
      libraries: library && !libraries.some((l) => l.name === library.name) ? [...libraries, library] : libraries,
    });
    auditJob(store, settings.current(), 'draft', job.id);
    return c.body(null, 204);
  });

  return app;
}

/** Removes what an interrupted upload left behind. Call once when the service starts. */
export function clearIncoming(dataDir: string): void {
  fs.rmSync(path.join(dataDir, INCOMING), { recursive: true, force: true });
}
