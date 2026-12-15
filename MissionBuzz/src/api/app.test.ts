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

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Hono } from 'hono';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { simpleScript } from '../../test/simple-script.ts';
import { unzipPackage } from '../assemble/zip.ts';
import { loadConfig, type BuzzConfig } from '../config.ts';
import { JobQueue } from '../job/queue.ts';
import { JobStore } from '../job/store.ts';
import type { Model } from '../model/client.ts';
import { fakeModel } from '../model/fake.ts';
import { EMPTY_EDITS } from '../review/edits.ts';
import { createApp } from './app.ts';
import { auditJob } from './audit.ts';
import type { JobSummary, Review } from './types.ts';

const fixture = (name: string): string => path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'test', 'fixtures', name);
const SECRET = 'a-shared-secret-of-more-than-32-characters';
const ann = { userId: 'u-ann', userName: 'Ann', teamId: 't1', libraryId: 'l1' };
const bob = { userId: 'u-bob', userName: 'Bob', teamId: 't1', libraryId: 'l1' };

let dir: string;
let store: JobStore;
let queue: JobQueue;
let app: Hono;
let cfg: BuzzConfig;
function build(model: Model = fakeModel(simpleScript())): void {
  cfg = { ...loadConfig({ BUZZ_SHARED_SECRET: SECRET }), dataDir: dir };
  store = new JobStore(dir);
  queue = new JobQueue({ store, cfg, model, onFinished: (id) => auditJob(store, cfg, 'finished', id) });
  app = createApp({ store, queue, cfg });
}
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'buzz-api-')); build(); });
afterEach(async () => { await queue.idle(); fs.rmSync(dir, { recursive: true, force: true }); });

const call = (method: string, url: string, body?: unknown, secret: string | null = SECRET): Promise<Response> => {
  const headers: Record<string, string> = {};
  if (secret !== null) headers['X-Buzz-Secret'] = secret;
  let payload: BodyInit | undefined;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) { payload = JSON.stringify(body); headers['Content-Type'] = 'application/json'; }
  return Promise.resolve(app.request(url, { method, headers, body: payload }));
};
function upload(over: { file?: Blob | null; fileName?: string; draftName?: string; owner?: unknown; existingActions?: unknown } = {}): FormData {
  const form = new FormData();
  const file = over.file === undefined ? new Blob([fs.readFileSync(fixture('simple.pdf'))], { type: 'application/pdf' }) : over.file;
  if (file) form.set('file', file, over.fileName ?? 'Syrup SOP.pdf');
  form.set('draftName', over.draftName ?? 'Syrup Draft');
  form.set('owner', typeof over.owner === 'string' ? over.owner : JSON.stringify(over.owner ?? ann));
  form.set('existingActions', typeof over.existingActions === 'string' ? over.existingActions : JSON.stringify(over.existingActions ?? []));
  return form;
}
async function finishedJob(owner = ann): Promise<string> {
  const res = await call('POST', '/jobs', upload({ owner }));
  expect(res.status).toBe(201);
  const { id } = await res.json() as { id: string };
  await queue.idle();
  return id;
}
const jobFolders = (): string[] => fs.readdirSync(dir).filter((n) => /^[a-f0-9]{24}$/.test(n));

describe('the shared secret', () => {
  it('refuses to build a service without a secret of at least 32 characters', () => {
    for (const sharedSecret of [undefined, '', 'short', 'x'.repeat(31)]) {
      expect(() => createApp({ store, queue, cfg: { ...cfg, sharedSecret } })).toThrow(/BUZZ_SHARED_SECRET/);
    }
  });
  it('answers health without it and nothing else', async () => {
    expect(await (await call('GET', '/health', undefined, null)).json()).toEqual({ ok: true });
    for (const secret of [null, 'wrong', SECRET.slice(0, -1), `${SECRET}x`]) {
      for (const [method, url] of [['GET', '/jobs'], ['POST', '/jobs'], ['GET', '/jobs/0123456789abcdef01234567'], ['DELETE', '/jobs/0123456789abcdef01234567']]) {
        const res = await call(method, url, undefined, secret);
        expect([res.status, await res.json()]).toEqual([401, { code: 'unauthenticated' }]);
      }
    }
    expect((await call('GET', '/jobs')).status).toBe(200);
  });
});

describe('POST /jobs', () => {
  it('stores the upload, queues the job and runs it', async () => {
    const existing = [{ library: 'Plant', name: 'Heat', description: 'Heats.', inputs: ['TargetTemperature'], outputs: ['Result'], oid: '900000000000000001' }];
    const res = await call('POST', '/jobs', upload({ existingActions: existing }));
    expect(res.status).toBe(201);
    const { id } = await res.json() as { id: string };
    const queued = await (await call('GET', `/jobs/${id}`)).json() as JobSummary;
    expect(queued).toMatchObject({ id, owner: ann, draftName: 'Syrup Draft', fileName: 'Syrup SOP.pdf', fileBytes: fs.statSync(fixture('simple.pdf')).size, model: cfg.model, draftsCreated: [] });
    expect(['queued', 'running']).toContain(queued.status);
    await queue.idle();
    expect((await (await call('GET', `/jobs/${id}`)).json() as JobSummary).status).toBe('done');
    expect(store.get(id)!.existingActions).toEqual(existing);
    // Nothing of the upload is left outside the job's own folder.
    expect(fs.readdirSync(dir).filter((n) => !/^[a-f0-9]{24}$/.test(n) && n !== 'audit.log').flatMap((n) => fs.readdirSync(path.join(dir, n)))).toEqual([]);
  });

  it('starts no job for a caller that has stopped waiting', async () => {
    // Designer gives up on a slow upload and tells the author so: no job may turn up after that.
    const gone = new AbortController();
    const create = store.create.bind(store);
    store.create = (input) => { const job = create(input); gone.abort(); return job; };
    await app.request(new Request('http://buzz/jobs', { method: 'POST', headers: { 'X-Buzz-Secret': SECRET }, body: upload(), signal: gone.signal }));
    await queue.idle();
    expect(store.list(cfg.model)).toEqual([]);
    expect(fs.readdirSync(dir).filter((n) => /^[a-f0-9]{24}$/.test(n))).toEqual([]);
  });

  it('refuses a file that is not a PDF and leaves no job behind', async () => {
    const res = await call('POST', '/jobs', upload({ file: new Blob(['PK\u0003\u0004 not a pdf']) }));
    expect([res.status, (await res.json() as { code: string }).code]).toEqual([422, 'not_a_pdf']);
    expect(jobFolders()).toEqual([]);
  });

  it('refuses a file over the size limit', async () => {
    cfg = { ...cfg, maxBytes: 1000 };
    app = createApp({ store, queue, cfg });
    const res = await call('POST', '/jobs', upload());
    expect([res.status, (await res.json() as { code: string }).code]).toEqual([413, 'too_large']);
    expect(jobFolders()).toEqual([]);
  });

  it.each([
    ['no file', { file: null }],
    ['an empty draft name', { draftName: '   ' }],
    ['a draft name over 100 characters', { draftName: 'x'.repeat(101) }],
    ['an owner that is not JSON', { owner: '{' }],
    ['an owner with no user', { owner: { ...ann, userId: '' } }],
    ['an owner with a field missing', { owner: { userId: 'u', userName: 'n', teamId: 't' } }],
    ['existing actions that are not a list', { existingActions: { name: 'Heat' } }],
    ['an existing action with no name', { existingActions: [{ library: 'L', description: '', inputs: [], outputs: [] }] }],
    ['an existing action whose inputs are not names', { existingActions: [{ library: 'L', name: 'Heat', description: '', inputs: [1], outputs: [] }] }],
  ])('refuses %s', async (_what, over) => {
    const res = await call('POST', '/jobs', upload(over));
    expect([res.status, (await res.json() as { code: string }).code]).toEqual([422, 'bad_request']);
    expect(jobFolders()).toEqual([]);
  });

  it('keeps only the name of the file, whatever path the upload claims', async () => {
    const res = await call('POST', '/jobs', upload({ fileName: '..\\..\\secret/Plant Memo.pdf' }));
    const { id } = await res.json() as { id: string };
    expect(store.get(id)!.fileName).toBe('Plant Memo.pdf');
  });
});

describe('reading jobs', () => {
  it('lists every job, or one owner\'s', async () => {
    const a = await finishedJob(ann);
    const b = await finishedJob(bob);
    const ids = async (url: string): Promise<string[]> => (await (await call('GET', url)).json() as { jobs: JobSummary[] }).jobs.map((j) => j.id);
    expect((await ids('/jobs')).sort()).toEqual([a, b].sort());
    expect(await ids('/jobs?userId=u-ann')).toEqual([a]);
    expect(await ids('/jobs?userId=nobody')).toEqual([]);
  });

  it('answers 404 for a job that does not exist and for something that is not a job id', async () => {
    for (const id of ['0123456789abcdef01234567', 'nope', '..%2F..%2Fetc']) {
      for (const [method, url] of [['GET', `/jobs/${id}`], ['GET', `/jobs/${id}/result`], ['PUT', `/jobs/${id}/edits`], ['GET', `/jobs/${id}/rerun-check?from=steps`],
        ['POST', `/jobs/${id}/rerun`], ['POST', `/jobs/${id}/cancel`], ['GET', `/jobs/${id}/packages/proc1`], ['POST', `/jobs/${id}/drafts/proc1`]]) {
        const res = await call(method, url, method === 'GET' ? undefined : {});
        expect([method, url, res.status, await res.json()]).toEqual([method, url, 404, { code: 'not_found' }]);
      }
    }
  });

  it('gives the review of a finished job, and says so when a job is not finished', async () => {
    const id = await finishedJob();
    const review = await (await call('GET', `/jobs/${id}/result`)).json() as Review;
    expect(review.job).toMatchObject({ id, status: 'done' });
    expect(review.edits).toEqual(EMPTY_EDITS);
    expect(review.result.procedures.map((p) => p.steps.length)).toEqual([4]);
    expect(review.result.actions.map((a) => a.name)).toEqual(['Heat', 'AddMaterial', 'Cool', 'Transfer']);
    expect(review.packages).toEqual([{ procedureId: 'proc1', fileName: 'Syrup_Draft(1.0.0).WFmasterX' }]);
    expect(review.problems).toEqual([]);

    store.setStatus(id, { status: 'failed', error: 'x' });
    for (const [method, url] of [['GET', `/jobs/${id}/result`], ['PUT', `/jobs/${id}/edits`], ['GET', `/jobs/${id}/packages/proc1`], ['POST', `/jobs/${id}/drafts/proc1`]]) {
      const res = await call(method, url, method === 'GET' ? undefined : EMPTY_EDITS);
      expect([url, res.status, (await res.json() as { code: string }).code]).toEqual([url, 409, 'not_ready']);
    }
  });
});

describe('edits', () => {
  it('stores them, returns the review with them applied, and builds the next package from them', async () => {
    const id = await finishedJob();
    const edits = { ...EMPTY_EDITS, stepAction: { 'proc1-3': 'Heat' } };
    const res = await call('PUT', `/jobs/${id}/edits`, edits);
    expect(res.status).toBe(200);
    const review = await res.json() as Review;
    expect(review.edits).toEqual(edits);
    expect(review.result.assignments.find((a) => a.stepId === 'proc1-3')!.actionName).toBe('Heat');
    expect(review.result.actions.map((a) => a.name)).toEqual(['Heat', 'AddMaterial', 'Transfer']);
    expect(await (await call('GET', `/jobs/${id}/result`)).json()).toEqual(review);
    // The stage results themselves are untouched.
    expect(store.readStage<{ actions: unknown[] }>(id, 'actions')!.actions).toHaveLength(4);

    const pkg = await call('GET', `/jobs/${id}/packages/proc1`);
    expect(pkg.status).toBe(200);
    expect(pkg.headers.get('content-disposition')).toContain('Syrup_Draft(1.0.0).WFmasterX');
    const files = unzipPackage(new Uint8Array(await pkg.arrayBuffer()));
    const workflow = JSON.parse(new TextDecoder().decode(files['Syrup_Draft.WFmaster'])) as { steps: { action_proxy_config?: { action_name: string } }[] };
    const called = workflow.steps.filter((s) => s.action_proxy_config).map((s) => s.action_proxy_config!.action_name);
    expect(called).toEqual(['Heat', 'AddMaterial', 'Heat', 'Transfer']);
    const lib = Object.keys(files).find((n) => n.startsWith('actions/'))!;
    expect(new TextDecoder().decode(files[lib])).not.toContain('"Cool"');
  });

  it('refuses edits that are not edits, and edits that cannot be made, with a sentence for the author', async () => {
    const id = await finishedJob();
    const bad = await call('PUT', `/jobs/${id}/edits`, { stepAction: [] });
    expect([bad.status, await bad.json()]).toEqual([422, { code: 'bad_edits', message: 'Not a valid set of edits.' }]);
    const clash = await call('PUT', `/jobs/${id}/edits`, { ...EMPTY_EDITS, actionRename: { Cool: 'heat' } });
    expect([clash.status, await clash.json()]).toEqual([422, { code: 'bad_edits', message: '"Heat" is already an action.' }]);
    const notJson = await app.request(`/jobs/${id}/edits`, { method: 'PUT', headers: { 'X-Buzz-Secret': SECRET, 'Content-Type': 'application/json' }, body: '{' });
    expect(notJson.status).toBe(422);
    expect(store.readStage(id, 'edits')).toBeUndefined();
  });
});

describe('packages', () => {
  it('answers 404 for a procedure the job does not have', async () => {
    const id = await finishedJob();
    const res = await call('GET', `/jobs/${id}/packages/proc9`);
    expect([res.status, await res.json()]).toEqual([404, { code: 'not_found' }]);
  });

  it('refuses to hand out a package that cannot be built or fails its checks', async () => {
    const id = await finishedJob();
    const actions = store.readStage<{ assignments: { stepId: string; actionName: string }[] }>(id, 'actions')!;
    actions.assignments[0].actionName = 'NoSuchAction';
    store.writeStage(id, 'actions', actions);
    const res = await call('GET', `/jobs/${id}/packages/proc1`);
    const body = await res.json() as { code: string; problems: string[] };
    expect([res.status, body.code]).toEqual([422, 'package_invalid']);
    expect(body.problems.length).toBeGreaterThan(0);
  });
});

describe('running again, cancelling and deleting', () => {
  it('says how many edits a re-run discards, and runs again from a stage', async () => {
    const id = await finishedJob();
    await call('PUT', `/jobs/${id}/edits`, { ...EMPTY_EDITS, sectionClass: { s1: 'procedure' }, stepAction: { 'proc1-3': 'Heat' }, actionRename: { Transfer: 'Move' } });
    expect(await (await call('GET', `/jobs/${id}/rerun-check?from=classify`)).json()).toEqual({ editsLost: 2 });
    expect(await (await call('GET', `/jobs/${id}/rerun-check?from=assemble`)).json()).toEqual({ editsLost: 0 });
    expect((await call('GET', `/jobs/${id}/rerun-check?from=bake`)).status).toBe(422);
    expect((await call('GET', `/jobs/${id}/rerun-check`)).status).toBe(422);

    expect((await call('POST', `/jobs/${id}/rerun`, { from: 'bake' })).status).toBe(422);
    const res = await call('POST', `/jobs/${id}/rerun`, { from: 'classify' });
    expect(res.status).toBe(202);
    expect((await res.json() as JobSummary).status).toBe('queued');
    const again = await call('POST', `/jobs/${id}/rerun`, { from: 'classify' });
    expect([again.status, (await again.json() as { code: string }).code]).toEqual([409, 'busy']);
    await queue.idle();
    const review = await (await call('GET', `/jobs/${id}/result`)).json() as Review;
    expect(review.edits).toEqual({ ...EMPTY_EDITS, sectionClass: { s1: 'procedure' } });
  });

  it('cancels a job that is waiting', async () => {
    let release = (): void => {};
    const gate = new Promise<void>((r) => { release = r; });
    const inner = fakeModel(simpleScript());
    build(async (req, c) => { await gate; return inner(req, c); });
    const first = (await (await call('POST', '/jobs', upload())).json() as { id: string }).id;
    const second = (await (await call('POST', '/jobs', upload())).json() as { id: string }).id;
    const res = await call('POST', `/jobs/${second}/cancel`);
    expect((await res.json() as JobSummary).status).toBe('cancelled');
    release();
    await queue.idle();
    expect(store.summary(first, 'm').status).toBe('done');
    // Cancelling a finished job changes nothing.
    expect((await (await call('POST', `/jobs/${first}/cancel`)).json() as JobSummary).status).toBe('done');
  });

  it('deletes a finished job and everything kept for it', async () => {
    const id = await finishedJob();
    expect((await call('DELETE', `/jobs/${id}`)).status).toBe(204);
    expect(jobFolders()).toEqual([]);
    expect((await call('GET', `/jobs/${id}`)).status).toBe(404);
    expect((await call('DELETE', `/jobs/${id}`)).status).toBe(404);
  });

  it('hides a running job at once when it is deleted, and removes it when its current model call returns', async () => {
    let release = (): void => {};
    let reached = (): void => {};
    const gate = new Promise<void>((r) => { release = r; });
    const atModel = new Promise<void>((r) => { reached = r; });
    const inner = fakeModel(simpleScript());
    build(async (req, c) => { reached(); await gate; return inner(req, c); });
    const id = (await (await call('POST', '/jobs', upload())).json() as { id: string }).id;
    await atModel;
    expect((await call('DELETE', `/jobs/${id}`)).status).toBe(204);
    expect((await call('GET', `/jobs/${id}`)).status).toBe(404);
    expect((await (await call('GET', '/jobs')).json() as { jobs: unknown[] }).jobs).toEqual([]);
    release();
    await queue.idle();
    expect(jobFolders()).toEqual([]);
  });

  it('removes a job that was being deleted when the service stopped', async () => {
    const id = await finishedJob();
    store.setStatus(id, { status: 'running', deleted: true });
    build();
    queue.recover();
    expect(jobFolders()).toEqual([]);
  });
});

describe('drafts and the audit log', () => {
  it('gives a later draft a new library name once the actions have changed since a draft was created', async () => {
    const id = await finishedJob();
    const libraryOf = async (): Promise<string> => {
      const res = await call('GET', `/jobs/${id}/packages/proc1`);
      if (res.status !== 200) throw new Error(`${res.status} ${await res.text()}`);
      const files = unzipPackage(new Uint8Array(await res.arrayBuffer()));
      return Object.keys(files).find((n) => n.startsWith('environments/'))!.slice('environments/'.length, -'.WFenvir'.length);
    };
    const rename = (to: string): Promise<Response> => call('PUT', `/jobs/${id}/edits`, { ...EMPTY_EDITS, actionRename: { Cool: to } });
    const first = `Buzz - Syrup Draft (${id.slice(0, 6)})`;
    expect(await libraryOf()).toBe(first);
    // Before any draft exists Designer holds no library of this job, so an edit changes nothing about the name.
    await rename('Chill');
    expect(await libraryOf()).toBe(first);
    expect((await call('POST', `/jobs/${id}/drafts/proc1`, { ref: 'spec-1' })).status).toBe(204);
    expect(await libraryOf()).toBe(first);
    // Designer reuses a library it already holds by name and does not update it: a draft built on changed
    // actions needs a library of its own, or its steps would point at actions that are not there.
    await rename('Chill Down');
    expect(await libraryOf()).toBe(`${first} 2`);
    await rename('Chill');
    expect(await libraryOf()).toBe(first);
    await rename('Chill Down');
    await libraryOf();
    await call('POST', `/jobs/${id}/drafts/proc1`, { ref: 'spec-2' });
    await rename('Chill Right Down');
    expect(await libraryOf()).toBe(`${first} 3`);
    expect((await (await call('GET', `/jobs/${id}`)).json() as JobSummary).draftRefs).toEqual({ proc1: 'spec-2' });
  });

  it('records which procedures became drafts', async () => {
    const id = await finishedJob();
    expect((await call('POST', `/jobs/${id}/drafts/proc1`)).status).toBe(204);
    expect((await call('POST', `/jobs/${id}/drafts/proc1`)).status).toBe(204);
    expect((await (await call('GET', `/jobs/${id}`)).json() as JobSummary).draftsCreated).toEqual(['proc1']);
    expect((await call('POST', `/jobs/${id}/drafts/proc9`)).status).toBe(404);
  });

  it('writes one line per event, with no word of the document', async () => {
    const id = await finishedJob();
    await call('PUT', `/jobs/${id}/edits`, { ...EMPTY_EDITS, actionRename: { Transfer: 'Move Syrup' } });
    await call('POST', `/jobs/${id}/drafts/proc1`);
    await call('DELETE', `/jobs/${id}`);
    const text = fs.readFileSync(path.join(dir, 'audit.log'), 'utf8');
    const lines = text.trim().split('\n').map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(lines.map((l) => l.event)).toEqual(['created', 'finished', 'draft', 'deleted']);
    for (const l of lines) expect(l).toMatchObject({ job: id, userId: 'u-ann', fileName: 'Syrup SOP.pdf', fileBytes: fs.statSync(fixture('simple.pdf')).size, model: cfg.model });
    expect(lines[1]).toMatchObject({ status: 'done' });
    expect(Object.keys(lines[1].timings as object)).toContain('steps');
    expect(Date.parse(lines[0].at as string)).toBeGreaterThan(0);
    for (const word of ['kettle', 'sugar', 'water', 'Heat', 'Transfer', 'Move', 'Syrup Draft', 'Simple', 'Ann']) expect(text).not.toContain(word);
  });
});
