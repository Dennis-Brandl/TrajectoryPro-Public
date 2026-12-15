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
import { fakeModel } from '../model/fake.ts';
import type { ExtractedDocument, Procedure } from '../types.ts';
import { runJob, STAGE_NAMES, type StageName, type StageTable } from './run.ts';
import { JobStore } from './store.ts';

const pdf = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'test', 'fixtures', 'simple.pdf');
const document: ExtractedDocument = { fileName: 'simple.pdf', pageCount: 1, sections: [], setAside: [] };
const procedure: Procedure = { id: 'proc1', name: 'Syrup', sectionIds: ['s1'], steps: [], relations: [], structureNotResolved: false };

let dir: string;
let store: JobStore;
let calls: StageName[];
let stages: StageTable;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'buzz-run-'));
  store = new JobStore(dir);
  calls = [];
  stages = {
    extract: async () => { calls.push('extract'); return document; },
    classify: async (ctx) => { calls.push('classify'); ctx.progress(1, 1); return { document: ctx.read('extract'), procedures: [{ id: 'proc1', name: 'Syrup', sectionIds: ['s1'] }], failures: [{ stage: 'classify', pieceId: 's9', reason: 'r' }] }; },
    steps: async () => { calls.push('steps'); return { procedures: [procedure], failures: [] }; },
    structure: async (ctx) => { calls.push('structure'); return { procedures: ctx.read('steps').procedures, failures: [] }; },
    actions: async (ctx) => { calls.push('actions'); return { procedures: ctx.read('structure').procedures, actions: [], assignments: [], failures: [{ stage: 'actions', pieceId: 'all', reason: 'q' }] }; },
    resources: async () => { calls.push('resources'); return { resources: [], failures: [] }; },
    assemble: async () => { calls.push('assemble'); return { packages: [], problems: [] }; },
  };
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const opts = () => ({ store, cfg: loadConfig({}), model: fakeModel({}), stages });

describe('runJob', () => {
  it('runs every stage in order, stores each result and returns the whole result', async () => {
    const job = store.create({ pdfPath: pdf, draftName: 'x', existingActions: [] });
    const seen: string[] = [];
    const result = await runJob(job.id, { ...opts(), onProgress: (p) => seen.push(`${p.stage} ${p.done}/${p.total}`) });
    expect(calls).toEqual([...STAGE_NAMES]);
    expect(result.document).toEqual(document);
    expect(result.procedures).toEqual([procedure]);
    expect(result.failures.map((f) => f.stage)).toEqual(['classify', 'actions']);
    expect(Object.keys(result.timings)).toEqual([...STAGE_NAMES]);
    expect(seen).toContain('classify 1/1');
    for (const s of STAGE_NAMES) expect(store.readStage(job.id, s)).toBeDefined();
  });

  it('run from a stage reuses earlier results and replaces later ones', async () => {
    const job = store.create({ pdfPath: pdf, draftName: 'x', existingActions: [] });
    await runJob(job.id, opts());
    calls = [];
    store.writeStage(job.id, 'actions', { marker: 'stale' });
    await runJob(job.id, { ...opts(), from: 'structure' });
    expect(calls).toEqual(['structure', 'actions', 'resources', 'assemble']);
    expect(store.readStage(job.id, 'actions')).not.toHaveProperty('marker');
  });

  it('removes later results before running, so a stage that throws leaves nothing stale behind', async () => {
    const job = store.create({ pdfPath: pdf, draftName: 'x', existingActions: [] });
    await runJob(job.id, opts());
    stages.structure = async () => { throw new Error('broken stage'); };
    await expect(runJob(job.id, { ...opts(), from: 'structure' })).rejects.toThrow('broken stage');
    expect(store.readStage(job.id, 'steps')).toBeDefined();
    expect(store.readStage(job.id, 'actions')).toBeUndefined();
    expect(store.readStage(job.id, 'assemble')).toBeUndefined();
  });

  it('runs an earlier stage again when its result is missing', async () => {
    const job = store.create({ pdfPath: pdf, draftName: 'x', existingActions: [] });
    await runJob(job.id, opts());
    calls = [];
    store.deleteStage(job.id, 'steps');
    await runJob(job.id, { ...opts(), from: 'actions' });
    expect(calls).toEqual(['steps', 'structure', 'actions', 'resources', 'assemble']);
  });

  it('refuses an unknown job', async () => {
    await expect(runJob('aaaaaaaaaaaaaaaaaaaaaaaa', opts())).rejects.toThrow(/no such job/i);
  });
});
