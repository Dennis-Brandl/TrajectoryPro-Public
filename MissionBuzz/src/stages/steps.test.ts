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
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../config.ts';
import { fakeModel } from '../model/fake.ts';
import type { ExtractedDocument } from '../types.ts';
import { extractSteps, valueKind } from './steps.ts';

const cfg = loadConfig({});
const grease = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'test', 'fixtures', 'answers', 'steps-grease.json'), 'utf8')) as { procedure: string; paragraphs: string[]; answers: unknown[] };

function docOf(paragraphs: string[], note?: string): ExtractedDocument {
  const all = note ? [note, ...paragraphs] : paragraphs;
  return {
    fileName: 'memo.pdf', pageCount: 3, setAside: [],
    sections: [
      { id: 's1', heading: 'MEMO', class: 'background', paragraphs: [{ id: 'p1-1', page: 1, text: 'We bought a plant.', fromTable: false }] },
      { id: 's2', heading: 'Product: Quick Release Grease', class: 'procedure', paragraphs: all.map((text, i) => ({ id: `p3-${i + 1}`, page: 3, text, fromTable: false })) },
    ],
  };
}
const procs = [{ id: 'proc1', name: 'Quick Release Grease', sectionIds: ['s2'] }];
const step = (over: Record<string, unknown>) => ({ source_quote: '', verb: 'heat', summary: 'Heat', equipment: '', materials: [], parameters: [], ends_when: '', only_if: '', ...over });

describe('extractSteps', () => {
  it('turns the recorded answers for the grease recipe into ordered steps', async () => {
    const model = fakeModel({ steps: grease.answers });
    const seen: string[] = [];
    const out = await extractSteps(docOf(grease.paragraphs), procs, model, cfg, (d, t) => seen.push(`${d}/${t}`));
    expect(out.failures).toEqual([]);
    expect(out.procedures).toHaveLength(1);
    const p = out.procedures[0];
    expect(p).toMatchObject({ id: 'proc1', name: 'Quick Release Grease', sectionIds: ['s2'], relations: [], structureNotResolved: false });
    expect(p.steps).toHaveLength(14);
    expect(p.steps.map((s) => s.id)).toEqual(Array.from({ length: 14 }, (_, i) => `proc1-${i + 1}`));
    expect(p.steps.map((s) => s.order)).toEqual(Array.from({ length: 14 }, (_, i) => i + 1));
    expect(p.steps.map((s) => s.paragraphId)).toEqual([...Array(4).fill('p3-1'), ...Array(4).fill('p3-2'), ...Array(6).fill('p3-3')]);
    expect(p.steps[0]).toMatchObject({ procedureId: 'proc1', label: 'Charge RM6 heel', verb: 'charge', equipment: 'reactor', materials: [{ name: 'RM6', amount: '20%' }], marks: [] });
    expect(p.steps[1].materials).toEqual([{ name: 'SuperCat', amount: 'five grams' }]);
    expect(p.steps[1].values).toEqual([{ kind: 'Speed', name: 'speed', value: 'high' }, { kind: 'Duration', name: 'time', value: 'at least 15 minutes' }]);
    expect(p.steps[5].values[0]).toEqual({ kind: 'TargetTemperature', name: 'temperature', value: '135°C +/- 3°C' });
    expect(p.steps[13]).toMatchObject({ precondition: "lab OK's the product" });
    expect(p.steps.every((s) => s.marks.length === 0)).toBe(true);
    expect(seen).toEqual(['1/3', '2/3', '3/3']);
    expect(model.calls).toHaveLength(3);
  });

  it('only reads procedure sections, and gives the model the procedure name and any note', async () => {
    const model = fakeModel({ steps: () => ({ steps: [] }) });
    await extractSteps(docOf(['Heat it to 105°C.'], 'Note: all material quantities are in % of total batch weight.'), procs, model, cfg);
    expect(model.calls).toHaveLength(1);
    expect(model.calls[0].user).toContain('Quick Release Grease');
    expect(model.calls[0].user).toContain('all material quantities are in % of total batch weight');
    expect(model.calls[0].user).toContain('Heat it to 105°C.');
    expect(model.calls[0].user).not.toContain('We bought a plant');
  });

  it('marks a step whose quote is not in the paragraph, and keeps it', async () => {
    const model = fakeModel({ steps: [{ steps: [step({ source_quote: 'Heat it to 105°C' }), step({ source_quote: 'Stir it for an hour', summary: 'Stir' })] }] });
    const out = await extractSteps(docOf(['Heat it to 105°C.']), procs, model, cfg);
    expect(out.procedures[0].steps.map((s) => s.marks)).toEqual([[], ['check_wording']]);
  });

  it('keeps the text of a paragraph the model failed on as one marked step', async () => {
    const model = fakeModel({ steps: [{ fail: 'the answer was not valid JSON' }, { steps: [step({ source_quote: 'Cool it.', summary: 'Cool' })] }] });
    const first = 'Put a heel charge of 20% of RM6 in the reactor and heat it.';
    const out = await extractSteps(docOf([first, 'Cool it.']), procs, model, cfg);
    const steps = out.procedures[0].steps;
    expect(steps).toHaveLength(2);
    expect(steps[0]).toMatchObject({ id: 'proc1-1', label: 'Put a heel charge of 20% of RM6', sourceQuote: first, marks: ['extract_failed'], paragraphId: 'p3-1' });
    expect(steps[1]).toMatchObject({ id: 'proc1-2', label: 'Cool' });
    expect(out.failures).toEqual([{ stage: 'steps', pieceId: 'p3-1', reason: 'the answer was not valid JSON' }]);
  });

  it('asks about a long paragraph in pieces and numbers the steps through', async () => {
    const model = fakeModel({ steps: (req) => ({ steps: [step({ source_quote: req.user.includes('Cool it') ? 'Cool it down slowly now' : 'Heat it up slowly now', summary: 'x' })] }) });
    const out = await extractSteps(docOf(['Heat it up slowly now. Cool it down slowly now.']), procs, model, loadConfig({ BUZZ_CHUNK_WORDS: '5' }));
    expect(model.calls).toHaveLength(2);
    expect(out.procedures[0].steps.map((s) => [s.id, s.paragraphId, s.marks.length])).toEqual([['proc1-1', 'p3-1', 0], ['proc1-2', 'p3-1', 0]]);
  });

  it('gives a step with no summary a label from its verb and quote', async () => {
    const model = fakeModel({ steps: [{ steps: [step({ source_quote: 'Heat it to 105°C', summary: ' ' })] }] });
    const out = await extractSteps(docOf(['Heat it to 105°C.']), procs, model, cfg);
    expect(out.procedures[0].steps[0].label).toBe('Heat it to 105°C');
  });
});

describe('valueKind', () => {
  it.each([
    ['temperature', '105°C', 'TargetTemperature'],
    ['Temp setpoint', '40', 'TargetTemperature'],
    ['setpoint', '85 °C', 'TargetTemperature'],
    ['time', 'at least 15 minutes', 'Duration'],
    ['hold duration', '57', 'Duration'],
    ['hold', '2 hours', 'Duration'],
    ['feed rate', 'fastest possible', 'Rate'],
    ['feed', '5 kg per minute', 'Rate'],
    ['speed', 'high', 'Speed'],
    ['agitation', 'slow', 'Speed'],
    ['agitator', '120 RPM', 'Speed'],
    ['pressure', 'full vacuum', 'Pressure'],
    ['limit', '35psi', 'Pressure'],
    ['limit', '2 bar', 'Pressure'],
    ['destination', 'tank T3', 'Destination'],
    ['vortex condition', 'just barely', 'Other'],
  ])('%s = %s is %s', (name, value, kind) => {
    expect(valueKind(name, value)).toBe(kind);
  });

  it('treats a sentence that starts with the verb Note as a step, and only "Note:" as a note', async () => {
    const model = fakeModel({ steps: () => ({ steps: [] }) });
    await extractSteps(docOf(['Note the batch weight and the time on the batch sheet.', 'Heat it to 105°C.'], 'NOTE - quantities are in % of batch weight.'), procs, model, cfg);
    expect(model.calls).toHaveLength(2);
    expect(model.calls[0].user).toContain('Note the batch weight');
  });
});
