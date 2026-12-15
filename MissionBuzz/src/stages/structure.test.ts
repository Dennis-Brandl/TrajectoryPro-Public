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

import { describe, expect, it } from 'vitest';
import { loadConfig } from '../config.ts';
import { fakeModel } from '../model/fake.ts';
import type { DraftStep, Procedure } from '../types.ts';
import { findRelations, questionFor } from './structure.ts';

const cfg = loadConfig({});
const step = (n: number, over: Partial<DraftStep> = {}): DraftStep => ({
  id: `proc1-${n}`, procedureId: 'proc1', paragraphId: 'p1-1', order: n, sourceQuote: `quote ${n}`, verb: 'heat', label: `Step ${n}`,
  equipment: '', materials: [], values: [], endCondition: '', precondition: '', marks: [], ...over,
});
const proc = (steps: DraftStep[]): Procedure => ({ id: 'proc1', name: 'Grease', sectionIds: ['s1'], relations: [], structureNotResolved: false, steps });

describe('findRelations', () => {
  it('turns the numbers the model gives into relations between step ids', async () => {
    const model = fakeModel({ structure: [{ parallel: [{ step: 2, during: 1 }], decisions: [{ before_step: 3 }] }] });
    const p = proc([step(1), step(2), step(3, { precondition: "lab OK's the product" })]);
    const out = await findRelations(p, model, cfg);
    expect(out.failure).toBeUndefined();
    expect(out.relations).toEqual([
      { kind: 'parallel', stepId: 'proc1-2', withStepId: 'proc1-1' },
      { kind: 'decision', beforeStepId: 'proc1-3', question: "Lab OK's the product?", optional: false },
    ]);
  });

  it('shows the model each step with its label, words, end condition and precondition', async () => {
    const model = fakeModel({ structure: () => ({ parallel: [], decisions: [] }) });
    await findRelations(proc([step(1, { label: 'Add solution', sourceQuote: 'Add a solution of RM2', endCondition: 'addition complete' }), step(2, { label: 'Adjust agitation', sourceQuote: 'during the addition', precondition: 'if desired' })]), model, cfg);
    const user = model.calls[0].user;
    expect(user).toMatch(/1\. Add solution/);
    expect(user).toContain('Add a solution of RM2');
    expect(user).toContain('addition complete');
    expect(user).toMatch(/2\. Adjust agitation/);
    expect(user).toContain('if desired');
  });

  it('keeps a decision only where the step has a precondition', async () => {
    const model = fakeModel({ structure: [{ parallel: [], decisions: [{ before_step: 1 }, { before_step: 2 }] }] });
    const out = await findRelations(proc([step(1), step(2, { precondition: 'the batch is approved' })]), model, cfg);
    expect(out.relations).toEqual([{ kind: 'decision', beforeStepId: 'proc1-2', question: 'The batch is approved?', optional: false }]);
  });

  it.each(['if desired', 'optional', 'may be transferred for convenience'])('makes "%s" an optional step', async (precondition) => {
    const model = fakeModel({ structure: [{ parallel: [], decisions: [{ before_step: 1 }] }] });
    const out = await findRelations(proc([step(1, { precondition, label: 'Transfer to another vessel' })]), model, cfg);
    expect(out.relations[0]).toMatchObject({ kind: 'decision', optional: true });
  });

  it('drops numbers that name no step and repeats, and keeps a step parallel with itself for the graph to refuse', async () => {
    const model = fakeModel({ structure: [{ parallel: [{ step: 9, during: 1 }, { step: 2, during: 1 }, { step: 2, during: 1 }, { step: 1, during: 1 }], decisions: [{ before_step: 7 }] }] });
    const out = await findRelations(proc([step(1), step(2)]), model, cfg);
    expect(out.relations).toEqual([{ kind: 'parallel', stepId: 'proc1-2', withStepId: 'proc1-1' }, { kind: 'parallel', stepId: 'proc1-1', withStepId: 'proc1-1' }]);
  });

  it('gives no relations and a reason when the call fails, and makes no call for fewer than two steps', async () => {
    const bad = fakeModel({ structure: [{ fail: 'the answer was empty' }] });
    expect(await findRelations(proc([step(1), step(2)]), bad, cfg)).toEqual({ relations: [], failure: 'the answer was empty' });
    const none = fakeModel({});
    expect(await findRelations(proc([step(1)]), none, cfg)).toEqual({ relations: [] });
    expect(none.calls).toHaveLength(0);
  });

  it('still asks about one step when it has a precondition', async () => {
    const model = fakeModel({ structure: [{ parallel: [], decisions: [{ before_step: 1 }] }] });
    const out = await findRelations(proc([step(1, { precondition: 'the lab approves' })]), model, cfg);
    expect(out.relations).toHaveLength(1);
  });
});

describe('questionFor', () => {
  it.each([
    ["lab OK's the product", 'Sample', "Lab OK's the product?"],
    ["if the lab OK's the product.", 'Sample', "The lab OK's the product?"],
    ['only if the batch has been approved', 'Sample', 'The batch has been approved?'],
    ['if desired', 'Transfer to another vessel', 'Transfer to another vessel?'],
    ['optional', 'Rinse the line', 'Rinse the line?'],
    ['Is the tank empty?', 'Fill', 'Is the tank empty?'],
  ])('%s -> %s', (precondition, label, question) => {
    expect(questionFor(step(1, { precondition, label }))).toBe(question);
  });
});
