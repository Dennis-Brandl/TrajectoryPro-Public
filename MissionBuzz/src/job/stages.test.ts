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
import { validatePackage } from '../assemble/validate.ts';
import { unzipPackage } from '../assemble/zip.ts';
import { loadConfig } from '../config.ts';
import { fakeModel, type FakeScript } from '../model/fake.ts';
import type { ModelRequest } from '../model/client.ts';
import { runJob } from './run.ts';
import { libraryName } from './stages.ts';
import { JobStore } from './store.ts';

const fixture = (name: string): string => path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'test', 'fixtures', name);
const mstep = (quote: string, verb: string, summary: string, extra: Record<string, unknown> = {}) => ({
  source_quote: quote, verb, summary, equipment: '', materials: [], parameters: [], ends_when: '', only_if: '', ...extra,
});
/** Answers a careful model would give for test/fixtures/simple.pdf. */
const script = (): FakeScript => ({
  classify: (req: ModelRequest) => ({ class: /Simple Syrup/.test(req.user) ? 'procedure' : 'background' }),
  steps: (req: ModelRequest) => (/Put 20 kg/.test(req.user)
    ? { steps: [
      mstep('Put 20 kg of water in the kettle and heat it to 85°C', 'heat', 'Heat water to 85°C', { equipment: 'kettle', materials: [{ name: 'water', amount: '20 kg' }], parameters: [{ name: 'temperature', value: '85°C' }] }),
      mstep('Add 30 kg of sugar and agitate for at least 10 minutes', 'add', 'Add sugar', { materials: [{ name: 'sugar', amount: '30 kg' }], parameters: [{ name: 'time', value: '10 minutes' }] }),
    ] }
    : { steps: [
      mstep('Cool the syrup until the temperature drops below 40°C', 'cool', 'Cool the syrup', { ends_when: 'the temperature drops below 40°C' }),
      mstep('Transfer the syrup to the holding tank if the lab approves the sample', 'transfer', 'Transfer to holding tank', { only_if: 'the lab approves the sample' }),
    ] }),
  structure: [{ parallel: [], decisions: [{ before_step: 4 }] }],
  actions: [{
    actions: [{ name: 'Heat', description: 'Heat the contents.' }, { name: 'Add Material', description: 'Add a material.' }, { name: 'Cool', description: 'Cool the contents.' }, { name: 'Transfer', description: 'Move the contents.' }],
    assignments: [{ step: 1, action: 'Heat' }, { step: 2, action: 'Add Material' }, { step: 3, action: 'Cool' }, { step: 4, action: 'Transfer' }],
  }],
  resource: () => ({ restricts: false, name: '', rule: 'binary exclusive use', limit: null }),
});

let dir: string;
let store: JobStore;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'buzz-stages-')); store = new JobStore(dir); });
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));
const cfg = loadConfig({});
const lib = (job: { id: string; draftName: string }): string => `Buzz - ${job.draftName} (${job.id.slice(0, 6)})`;

describe('a whole job with the real stages', () => {
  it('turns a PDF into one package that passes validation', async () => {
    const job = store.create({ pdfPath: fixture('simple.pdf'), draftName: 'Syrup Draft', existingActions: [] });
    const result = await runJob(job.id, { store, cfg, model: fakeModel(script()) });
    expect(result.failures).toEqual([]);
    expect(result.procedures.map((p) => [p.name, p.steps.length])).toEqual([['Simple Syrup', 4]]);
    expect(result.procedures[0].relations).toEqual([expect.objectContaining({ kind: 'decision', beforeStepId: 'proc1-4', optional: false })]);

    const assembled = store.readStage<{ packages: { procedureId: string; fileName: string }[]; problems: string[] }>(job.id, 'assemble')!;
    expect(assembled).toEqual({ packages: [{ procedureId: 'proc1', fileName: 'Syrup_Draft(1.0.0).WFmasterX' }], problems: [] });
    const zip = new Uint8Array(fs.readFileSync(path.join(job.dir, 'packages', 'Syrup_Draft(1.0.0).WFmasterX')));
    expect(await validatePackage(zip)).toEqual([]);

    const files = unzipPackage(zip);
    expect(Object.keys(files).sort()).toEqual(['Syrup_Draft.WFmaster', `actions/${lib(job)}.WFaction`, `environments/${lib(job)}.WFenvir`, 'manifest.json']);
    const workflow = JSON.parse(new TextDecoder().decode(files['Syrup_Draft.WFmaster']));
    expect(workflow.steps.map((s: { step_type: string }) => s.step_type)).toEqual(['START', 'ACTION PROXY', 'ACTION PROXY', 'ACTION PROXY', 'WAIT ANY', 'YES_NO', 'ACTION PROXY', 'END']);
    expect(workflow.last_modified_date).toBe(job.createdAt);
    expect(workflow.steps[1].description).toBe('"Put 20 kg of water in the kettle and heat it to 85°C" (page 1)');
  });

  it('gives one package per procedure, all carrying the same libraries', async () => {
    const job = store.create({ pdfPath: fixture('simple.pdf'), draftName: 'Syrup', existingActions: [] });
    await runJob(job.id, { store, cfg, model: fakeModel(script()) });
    // A second procedure, as a document with two "Product:" sections gives.
    const classify = store.readStage<any>(job.id, 'classify');
    classify.procedures.push({ id: 'proc2', name: 'Again', sectionIds: classify.procedures[0].sectionIds });
    store.writeStage(job.id, 'classify', classify);
    const s = script();
    s.structure = [{ parallel: [], decisions: [] }, { parallel: [], decisions: [] }];
    (s.actions as any[])[0].assignments.push({ step: 5, action: 'Heat' }, { step: 6, action: 'Add Material' }, { step: 7, action: 'Cool' }, { step: 8, action: 'Transfer' });
    await runJob(job.id, { store, cfg, model: fakeModel(s), from: 'steps' });
    const assembled = store.readStage<any>(job.id, 'assemble');
    expect(assembled.problems).toEqual([]);
    expect(assembled.packages.map((p: any) => p.fileName)).toEqual(['Syrup_-_Simple_Syrup(1.0.0).WFmasterX', 'Syrup_-_Again(1.0.0).WFmasterX']);
    const [a, b] = assembled.packages.map((p: any) => unzipPackage(new Uint8Array(fs.readFileSync(path.join(job.dir, 'packages', p.fileName)))));
    expect(Buffer.from(a[`actions/${lib(job)}.WFaction`]).equals(Buffer.from(b[`actions/${lib(job)}.WFaction`]))).toBe(true);
  });

  it('removes the packages of an earlier run when the job runs again', async () => {
    const job = store.create({ pdfPath: fixture('simple.pdf'), draftName: 'Syrup Draft', existingActions: [] });
    await runJob(job.id, { store, cfg, model: fakeModel(script()) });
    fs.writeFileSync(path.join(job.dir, 'packages', 'old.WFmasterX'), 'x');
    await runJob(job.id, { store, cfg, model: fakeModel(script()), from: 'assemble' });
    expect(fs.readdirSync(path.join(job.dir, 'packages'))).toEqual(['Syrup_Draft(1.0.0).WFmasterX']);
  });

  it('says so, and writes no package, when no procedure is found', async () => {
    const job = store.create({ pdfPath: fixture('simple.pdf'), draftName: 'Syrup Draft', existingActions: [] });
    const model = fakeModel({ ...script(), classify: () => ({ class: 'background' }) });
    const result = await runJob(job.id, { store, cfg, model });
    expect(result.procedures).toEqual([]);
    expect(store.readStage(job.id, 'assemble')).toEqual({ packages: [], problems: ['No procedure was found in this document.'] });
    expect(model.calls.map((c) => c.schemaName).filter((n) => n !== 'classify' && n !== 'resource')).toEqual([]);
  });

  it('marks the procedure, keeps the written order and still makes a package when the structure call fails', async () => {
    const job = store.create({ pdfPath: fixture('simple.pdf'), draftName: 'Syrup Draft', existingActions: [] });
    const result = await runJob(job.id, { store, cfg, model: fakeModel({ ...script(), structure: [{ fail: 'the answer was empty' }] }) });
    expect(result.procedures[0].structureNotResolved).toBe(true);
    expect(result.failures).toEqual([{ stage: 'structure', pieceId: 'proc1', reason: 'the answer was empty' }]);
    expect(store.readStage<any>(job.id, 'assemble').packages).toHaveLength(1);
  });

  it('uses an existing action in place of a new one of the same name', async () => {
    const existing = [{ library: 'Kitchen Actions', name: 'Heat', description: 'Heat.', inputs: ['TargetTemperature'], outputs: ['Result'], oid: '700000000000000001' }];
    const job = store.create({ pdfPath: fixture('simple.pdf'), draftName: 'Syrup Draft', existingActions: existing });
    await runJob(job.id, { store, cfg, model: fakeModel(script()) });
    const p = store.readStage<any>(job.id, 'assemble');
    expect(p.problems).toEqual([]);
    const files = unzipPackage(new Uint8Array(fs.readFileSync(path.join(job.dir, 'packages', p.packages[0].fileName))));
    const actionLib = JSON.parse(new TextDecoder().decode(files[`actions/${lib(job)}.WFaction`]));
    expect(actionLib.action_specifications.map((a: any) => a.local_id)).toEqual(['AddMaterial', 'Cool', 'Transfer']);
    const wf = JSON.parse(new TextDecoder().decode(files['Syrup_Draft.WFmaster']));
    expect(wf.steps[1].action_proxy_config).toMatchObject({ action_name: 'Heat', action_oid: '700000000000000001' });
  });

  it('names the libraries of two jobs of the same draft differently, so Designer does not reuse the first job\'s', async () => {
    const one = store.create({ pdfPath: fixture('simple.pdf'), draftName: 'Syrup Draft', existingActions: [] });
    const two = store.create({ pdfPath: fixture('simple.pdf'), draftName: 'Syrup Draft', existingActions: [] });
    expect(libraryName(one)).toBe(`Buzz - Syrup Draft (${one.id.slice(0, 6)})`);
    expect(libraryName(two)).not.toBe(libraryName(one));
  });

  it('writes a package for each of two procedures whose names differ only in characters a file name cannot hold', async () => {
    const job = store.create({ pdfPath: fixture('simple.pdf'), draftName: 'Doc', existingActions: [] });
    await runJob(job.id, { store, cfg, model: fakeModel(script()) });
    const classify = store.readStage<any>(job.id, 'classify');
    classify.procedures[0].name = 'Mix A/B';
    classify.procedures.push({ id: 'proc2', name: 'Mix A:B', sectionIds: classify.procedures[0].sectionIds });
    store.writeStage(job.id, 'classify', classify);
    const s = script();
    s.structure = [{ parallel: [], decisions: [] }, { parallel: [], decisions: [] }];
    (s.actions as any[])[0].assignments.push({ step: 5, action: 'Heat' }, { step: 6, action: 'Add Material' }, { step: 7, action: 'Cool' }, { step: 8, action: 'Transfer' });
    await runJob(job.id, { store, cfg, model: fakeModel(s), from: 'steps' });
    const assembled = store.readStage<any>(job.id, 'assemble');
    const names = assembled.packages.map((p: any) => p.fileName);
    expect(names).toHaveLength(2);
    expect(new Set(names.map((n: string) => n.toLowerCase())).size).toBe(2);
    expect(fs.readdirSync(path.join(job.dir, 'packages')).sort()).toEqual([...names].sort());
  });
});
