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
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../config.ts';
import { NoTextLayerError } from '../extract/pdf-text.ts';
import { fakeModel } from '../model/fake.ts';
import { ModelUnavailable } from '../model/client.ts';
import type { Model, ModelRequest } from '../model/client.ts';
import { EMPTY_EDITS } from '../review/edits.ts';
import { JobQueue } from './queue.ts';
import type { StageTable } from './run.ts';
import { STAGES } from './stages.ts';
import { JobStore } from './store.ts';

const pdf = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'test', 'fixtures', 'simple.pdf');
const owner = { userId: 'u1', userName: 'Ann', teamId: 't1', libraryId: 'l1' };
const cfg = loadConfig({});
const mstep = (quote: string) => ({ source_quote: quote, verb: 'heat', summary: quote, equipment: '', materials: [], parameters: [], ends_when: '', only_if: '' });
const script = () => ({
  classify: (req: ModelRequest) => ({ class: /Simple Syrup/.test(req.user) ? 'procedure' : 'background' }),
  steps: (req: ModelRequest) => ({ steps: [mstep(/Put 20 kg/.test(req.user) ? 'Put 20 kg of water in the kettle' : 'Cool the syrup')] }),
  structure: () => ({ parallel: [], decisions: [] }),
  actions: () => ({ actions: [{ name: 'Heat', description: 'Heat.' }], assignments: [{ step: 1, action: 'Heat' }, { step: 2, action: 'Heat' }] }),
  resource: () => ({ restricts: false, name: '', rule: 'binary exclusive use', limit: null }),
});

let dir: string;
let store: JobStore;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'buzz-queue-')); store = new JobStore(dir); });
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));
const newJob = (name = 'Draft') => store.create({ pdfPath: pdf, draftName: name, existingActions: [], owner });
/** A model that waits at its first call until released, so a test can look at a job while it runs. */
function gated(): { model: Model; reached: Promise<void>; release: () => void } {
  const inner = fakeModel(script());
  let release = (): void => {};
  let reachedDone = (): void => {};
  const gate = new Promise<void>((r) => { release = r; });
  const reached = new Promise<void>((r) => { reachedDone = r; });
  let first = true;
  const model: Model = async (req, c) => { if (first) { first = false; reachedDone(); await gate; } return inner(req, c); };
  return { model, reached, release };
}

describe('JobStore: owners and status', () => {
  it('keeps the owner and the size, and starts a job as queued', () => {
    const job = newJob();
    expect(store.get(job.id)).toMatchObject({ owner, fileBytes: fs.statSync(pdf).size, fileName: 'simple.pdf' });
    expect(store.summary(job.id, 'm')).toMatchObject({ id: job.id, owner, draftName: 'Draft', status: 'queued', draftsCreated: [], model: 'm' });
    expect(store.list('m').map((j) => j.id)).toEqual([job.id]);
  });
  it('uses the given file name in place of the upload path, and a stand-in owner for the command line', () => {
    const job = store.create({ pdfPath: pdf, draftName: 'x', existingActions: [], fileName: 'Plant Memo.pdf' });
    expect(job.fileName).toBe('Plant Memo.pdf');
    expect(job.owner).toEqual({ userId: 'cli', userName: 'command line', teamId: '', libraryId: '' });
  });
  it('does not let a stored input change where the job lives', () => {
    const job = newJob();
    const file = path.join(dir, job.id, 'input.json');
    fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), dir: os.tmpdir(), id: 'other' }));
    expect(store.get(job.id)).toMatchObject({ id: job.id, dir: path.join(dir, job.id) });
  });
  it('purges by the day a job finished, and never a job that is queued or running', () => {
    const old = new Date(Date.now() - 8 * 86400_000).toISOString();
    const backdate = (id: string): void => {
      const file = path.join(dir, id, 'input.json');
      fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), createdAt: old }));
    };
    const finishedLongAgo = newJob(); backdate(finishedLongAgo.id); store.setStatus(finishedLongAgo.id, { status: 'done', finishedAt: old });
    const finishedToday = newJob(); backdate(finishedToday.id); store.setStatus(finishedToday.id, { status: 'done', finishedAt: new Date().toISOString() });
    const stillQueued = newJob(); backdate(stillQueued.id);
    const running = newJob(); backdate(running.id); store.setStatus(running.id, { status: 'running' });
    expect(store.purgeOlderThan(7)).toBe(1);
    expect(store.list('m').map((j) => j.id).sort()).toEqual([finishedToday.id, stillQueued.id, running.id].sort());
  });
});

describe('JobQueue', () => {
  it('runs one job at a time and reports the stage while running', async () => {
    const g = gated();
    const queue = new JobQueue({ store, cfg, model: g.model });
    const a = newJob('A');
    const b = newJob('B');
    queue.enqueue(a.id);
    queue.enqueue(b.id);
    await g.reached;
    expect(store.summary(a.id, 'm')).toMatchObject({ status: 'running', stage: 'classify' });
    expect(store.summary(b.id, 'm').status).toBe('queued');
    g.release();
    await queue.idle();
    for (const id of [a.id, b.id]) {
      const s = store.summary(id, 'm');
      expect(s.status).toBe('done');
      expect(Date.parse(s.finishedAt!)).toBeGreaterThan(0);
      expect(s.stage).toBeUndefined();
    }
    expect(store.readStage<{ packages: unknown[] }>(a.id, 'assemble')!.packages).toHaveLength(1);
  });

  it('cancels a queued job without running it, and the running job before its next model call', async () => {
    const g = gated();
    const queue = new JobQueue({ store, cfg, model: g.model });
    const a = newJob('A');
    const b = newJob('B');
    const c = newJob('C');
    queue.enqueue(a.id); queue.enqueue(b.id); queue.enqueue(c.id);
    await g.reached;
    expect(queue.cancel(b.id)).toBe(true);
    expect(queue.cancel(a.id)).toBe(true);
    g.release();
    await queue.idle();
    expect(store.summary(a.id, 'm').status).toBe('cancelled');
    expect(store.readStage(a.id, 'steps')).toBeUndefined();
    expect(store.summary(b.id, 'm').status).toBe('cancelled');
    expect(store.readStage(b.id, 'extract')).toBeUndefined();
    expect(store.summary(c.id, 'm').status).toBe('done');
    expect(queue.cancel(c.id)).toBe(false);
  });

  it('stores a fixed sentence when a stage fails, never the error text', async () => {
    const failing = (error: Error): StageTable => ({ ...STAGES, steps: async () => { throw error; } });
    const run = async (error: Error): Promise<string | undefined> => {
      const queue = new JobQueue({ store, cfg, model: fakeModel(script()), stages: failing(error) });
      const job = newJob();
      queue.enqueue(job.id);
      await queue.idle();
      const s = store.summary(job.id, 'm');
      expect(s.status).toBe('failed');
      expect(s.finishedAt).toBeDefined();
      return s.error;
    };
    expect(await run(new Error('Put 20 kg of water in the kettle went wrong'))).toBe('Buzz stopped with an error in the "Reading steps" stage.');
    expect(await run(new NoTextLayerError([2, 3]))).toMatch(/page 2, 3/);
    expect(await run(new ModelUnavailable('missing', 'm:1'))).toBe('The model server does not have the model "m:1". Ask your administrator to download it.');
  });

  it('after a restart, fails the job that was running and starts the queued ones in order', async () => {
    const a = newJob('A');
    const b = newJob('B');
    const c = newJob('C');
    store.setStatus(a.id, { status: 'running', stage: 'steps' });
    store.setStatus(c.id, { status: 'done', finishedAt: new Date().toISOString() });
    const queue = new JobQueue({ store, cfg, model: fakeModel(script()) });
    queue.recover();
    expect(store.summary(a.id, 'm')).toMatchObject({ status: 'failed', error: 'The Buzz service restarted. Run the job again.' });
    await queue.idle();
    expect(store.summary(b.id, 'm').status).toBe('done');
    expect(store.readStage(c.id, 'extract')).toBeUndefined();
  });

  it('leaves alone a job that has no status file (made by the command line before the service existed)', async () => {
    const old = newJob('Old');
    fs.rmSync(path.join(dir, old.id, 'status.json'));
    let calls = 0;
    const inner = fakeModel(script());
    const queue = new JobQueue({ store, cfg, model: async (req, c) => { calls++; return inner(req, c); } });
    queue.recover();
    await queue.idle();
    expect(calls).toBe(0);
    expect(store.readStage(old.id, 'extract')).toBeUndefined();
    expect(store.summary(old.id, 'm').status).toBe('done');
  });

  it('runs a job that stopped early again from "classify": the classes the author gave are kept and missing stages run', async () => {
    const queue = new JobQueue({ store, cfg, model: fakeModel(script()) });
    const job = newJob();
    store.writeStage(job.id, 'edits', { ...EMPTY_EDITS, sectionClass: { s1: 'procedure' }, stepAction: { 'proc1-1': 'Heat' } });
    store.setStatus(job.id, { status: 'cancelled', finishedAt: new Date().toISOString() });
    queue.rerun(job.id, 'classify');
    await queue.idle();
    expect(store.summary(job.id, 'm').status).toBe('done');
    expect(store.readStage(job.id, 'extract')).toBeDefined();
    expect(store.readStage(job.id, 'edits')).toEqual({ ...EMPTY_EDITS, sectionClass: { s1: 'procedure' } });
  });

  it('runs a finished job again from a stage and keeps only the edits that still apply', async () => {
    const queue = new JobQueue({ store, cfg, model: fakeModel(script()) });
    const job = newJob();
    queue.enqueue(job.id);
    await queue.idle();
    store.writeStage(job.id, 'edits', { ...EMPTY_EDITS, sectionClass: { s1: 'procedure' }, stepAction: { 'proc1-1': 'Heat' }, resourcesDropped: ['X'] });
    const before = fs.statSync(path.join(dir, job.id, 'steps.json')).mtimeMs;
    queue.rerun(job.id, 'actions');
    expect(store.summary(job.id, 'm').status).toBe('queued');
    await queue.idle();
    expect(store.summary(job.id, 'm').status).toBe('done');
    expect(store.readStage(job.id, 'edits')).toEqual({ ...EMPTY_EDITS, sectionClass: { s1: 'procedure' } });
    expect(fs.statSync(path.join(dir, job.id, 'steps.json')).mtimeMs).toBe(before);
    expect(() => queue.rerun(job.id, 'bake' as never)).toThrow(/stage/i);
  });

  it('uses the class the author gave a section when the job is read again, with no model call for it', async () => {
    const first = fakeModel(script());
    const queue = new JobQueue({ store, cfg, model: first });
    const job = newJob();
    queue.enqueue(job.id);
    await queue.idle();
    type Classified = { document: { sections: { id: string; class: string }[] } };
    const background = store.readStage<Classified>(job.id, 'classify')!.document.sections.find((s) => s.class === 'background')!;
    store.writeStage(job.id, 'edits', { ...EMPTY_EDITS, sectionClass: { [background.id]: 'rules' } });
    const model = fakeModel(script());
    const again = new JobQueue({ store, cfg, model });
    again.rerun(job.id, 'classify');
    await again.idle();
    expect(store.readStage<Classified>(job.id, 'classify')!.document.sections.find((s) => s.id === background.id)!.class).toBe('rules');
    const calls = (m: typeof model): number => m.calls.filter((c) => c.schemaName === 'classify').length;
    expect(calls(model)).toBe(calls(first) - 1);
  });
});
