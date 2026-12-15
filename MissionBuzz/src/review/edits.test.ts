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
import type { DraftAction, DraftStep, JobResult, StepValue } from '../types.ts';
import { applyEdits, canonicalEdits, editsLostBy, EMPTY_EDITS, keepEditsFor, parseEdits, type Edits } from './edits.ts';

const v = (kind: StepValue['kind'], value: string): StepValue => ({ kind, name: kind, value });
const step = (proc: string, n: number, over: Partial<DraftStep> = {}): DraftStep => ({
  id: `${proc}-${n}`, procedureId: proc, paragraphId: 'p1-1', order: n, sourceQuote: 'q', verb: 'heat', label: `Step ${n}`,
  equipment: '', materials: [], values: [], endCondition: '', precondition: '', marks: [], ...over,
});
const act = (name: string, inputs: StepValue['kind'][], isNew = true): DraftAction => ({
  name, description: `${name}.`, isNew, library: isNew ? 'Buzz - Job' : 'Plant Actions', marks: [],
  inputs: inputs.map((k) => ({ name: k, kind: k, description: '' })), outputs: [{ name: 'Result', kind: 'Other', description: '' }],
});
const result = (): JobResult => ({
  document: { fileName: 'a.pdf', pageCount: 1, sections: [], setAside: [] },
  procedures: [
    { id: 'proc1', name: 'One', sectionIds: [], relations: [], structureNotResolved: false, steps: [
      step('proc1', 1, { values: [v('TargetTemperature', '105°C')] }),
      step('proc1', 2, { values: [v('Duration', '10 min')] }),
      step('proc1', 3, { materials: [{ name: 'RM6', amount: '5%' }], marks: ['new_action'] }),
    ] },
    { id: 'proc2', name: 'Two', sectionIds: [], relations: [], structureNotResolved: false, steps: [step('proc2', 1, { values: [v('Speed', 'high')] })] },
  ],
  actions: [act('Heat', ['TargetTemperature']), act('Hold', ['Duration']), act('Charge', ['Material', 'Amount'], false), act('Agitate', ['Speed'])],
  assignments: [['proc1-1', 'Heat'], ['proc1-2', 'Hold'], ['proc1-3', 'Charge'], ['proc2-1', 'Agitate']].map(([stepId, actionName]) => ({ stepId, actionName })),
  resources: [{ name: 'Weigh Tank', rule: 'binary exclusive use', sourceQuote: 's', page: 1 }, { name: 'Cooling Room', rule: 'binary exclusive use', sourceQuote: 's', page: 2 }],
  failures: [], timings: {},
});
const edits = (over: Partial<Edits>): Edits => ({ ...EMPTY_EDITS, ...over });
const names = (r: JobResult): string[] => r.actions.map((a) => a.name);
const actionOf = (r: JobResult, stepId: string): string => r.assignments.find((a) => a.stepId === stepId)!.actionName;
const stepOf = (r: JobResult, id: string): DraftStep => r.procedures.flatMap((p) => p.steps).find((s) => s.id === id)!;

describe('applyEdits', () => {
  it('returns an equal result for no edits and never changes its argument', () => {
    const input = result();
    const frozen = JSON.stringify(input);
    expect(applyEdits(input, EMPTY_EDITS)).toEqual(input);
    applyEdits(input, edits({ stepAction: { 'proc1-2': 'Heat' }, actionRename: { Agitate: 'Stir' }, resourcesDropped: ['Weigh Tank'] }));
    expect(JSON.stringify(input)).toBe(frozen);
  });

  it('moves a step to another action, recomputes its marks and drops a new action nothing uses', () => {
    const r = applyEdits(result(), edits({ stepAction: { 'proc1-2': 'Heat' } }));
    expect(actionOf(r, 'proc1-2')).toBe('Heat');
    expect(names(r)).toEqual(['Heat', 'Charge', 'Agitate']);
    // Heat is new: its inputs are rebuilt from both of its steps.
    expect(r.actions[0].inputs.map((i) => i.kind)).toEqual(['TargetTemperature', 'Duration']);
    expect(stepOf(r, 'proc1-2').marks).toEqual([]);
  });

  it('marks a value that the chosen existing action has no input for, keeps an unused existing action, and clears the guessed-action mark', () => {
    const r = applyEdits(result(), edits({ stepAction: { 'proc1-1': 'Charge', 'proc1-3': 'Heat' } }));
    expect(stepOf(r, 'proc1-1').marks).toEqual(['not_placed']);
    expect(r.actions.find((a) => a.name === 'Charge')!.inputs.map((i) => i.kind)).toEqual(['Material', 'Amount']);
    expect(stepOf(r, 'proc1-3').marks).toEqual([]);
    expect(names(r)).toContain('Charge');
  });

  it('renames a new action everywhere', () => {
    const r = applyEdits(result(), edits({ actionRename: { Agitate: 'Stir Slowly' } }));
    expect(names(r)).toEqual(['Heat', 'Hold', 'Charge', 'StirSlowly']);
    expect(actionOf(r, 'proc2-1')).toBe('StirSlowly');
  });

  it('refuses a rename to a name in use and a rename of an existing action', () => {
    expect(() => applyEdits(result(), edits({ actionRename: { Agitate: 'heat' } }))).toThrow('"Heat" is already an action.');
    expect(() => applyEdits(result(), edits({ actionRename: { Charge: 'Add' } }))).toThrow('Only a new action can be renamed.');
    expect(() => applyEdits(result(), edits({ actionRename: { Agitate: '  ' } }))).toThrow('An action needs a name.');
  });

  it('merges a new action into another new one and rebuilds its inputs from all its steps', () => {
    const r = applyEdits(result(), edits({ actionMerge: { Hold: 'Heat' } }));
    expect(names(r)).toEqual(['Heat', 'Charge', 'Agitate']);
    expect(actionOf(r, 'proc1-2')).toBe('Heat');
    expect(r.actions[0].inputs.map((i) => i.kind)).toEqual(['TargetTemperature', 'Duration']);
  });

  it('merges a new action into an existing one without touching its inputs, and refuses to merge an existing action away', () => {
    const r = applyEdits(result(), edits({ actionMerge: { Agitate: 'Charge' } }));
    expect(actionOf(r, 'proc2-1')).toBe('Charge');
    expect(r.actions.find((a) => a.name === 'Charge')!.inputs.map((i) => i.kind)).toEqual(['Material', 'Amount']);
    expect(stepOf(r, 'proc2-1').marks).toEqual(['not_placed']);
    expect(() => applyEdits(result(), edits({ actionMerge: { Charge: 'Heat' } }))).toThrow('Only a new action can be merged into another.');
  });

  it('understands names as the author sees them after a rename', () => {
    const r = applyEdits(result(), edits({ actionRename: { Heat: 'Warm' }, stepAction: { 'proc1-2': 'Warm' }, actionMerge: { Agitate: 'Warm' } }));
    expect(names(r)).toEqual(['Warm', 'Charge']);
    expect(actionOf(r, 'proc1-2')).toBe('Warm');
    expect(actionOf(r, 'proc2-1')).toBe('Warm');
  });

  it('drops the named resources and no others', () => {
    expect(applyEdits(result(), edits({ resourcesDropped: ['Weigh Tank', 'Nothing'] })).resources.map((x) => x.name)).toEqual(['Cooling Room']);
  });

  it('ignores an edit that names something that is not in the result, and section classes', () => {
    const r = applyEdits(result(), edits({ stepAction: { 'proc9-1': 'Heat', 'proc1-1': 'Bake' }, actionRename: { Gone: 'X' }, actionMerge: { Gone: 'Heat', Hold: 'Gone' }, sectionClass: { s1: 'procedure' } }));
    expect(r).toEqual(result());
  });
});

describe('parseEdits', () => {
  it('accepts a full set and fills in missing groups', () => {
    expect(parseEdits({ stepAction: { a: 'b' } })).toEqual(edits({ stepAction: { a: 'b' } }));
  });
  it.each([null, 'x', [], { stepAction: [] }, { stepAction: { a: 1 } }, { sectionClass: { s1: 'recipe' } }, { resourcesDropped: 'x' }, { resourcesDropped: [1] }, { other: {} }])('refuses %j', (bad) => {
    expect(() => parseEdits(bad)).toThrow('Not a valid set of edits.');
  });
});

describe('edits and re-runs', () => {
  const all = edits({ sectionClass: { s1: 'rules' }, stepAction: { a: 'b', c: 'd' }, actionRename: { e: 'f' }, actionMerge: { g: 'h' }, resourcesDropped: ['i'] });
  it('counts what a re-run from each stage discards', () => {
    expect(editsLostBy(all, 'extract')).toBe(6);
    expect(editsLostBy(all, 'classify')).toBe(5);
    expect(editsLostBy(all, 'steps')).toBe(5);
    expect(editsLostBy(all, 'structure')).toBe(5);
    expect(editsLostBy(all, 'actions')).toBe(5);
    expect(editsLostBy(all, 'resources')).toBe(1);
    expect(editsLostBy(all, 'assemble')).toBe(0);
  });
  it('keeps the rest', () => {
    expect(keepEditsFor(all, 'assemble')).toEqual(all);
    expect(keepEditsFor(all, 'resources')).toEqual({ ...all, resourcesDropped: [] });
    expect(keepEditsFor(all, 'classify')).toEqual(edits({ sectionClass: { s1: 'rules' } }));
    expect(keepEditsFor(all, 'extract')).toEqual(EMPTY_EDITS);
  });
});

describe('edits made one after another', () => {
  /** Saves `next` over `prev` the way the service does, and returns what is stored. */
  const save = (prev: Edits, next: Partial<Edits>): Edits => {
    const stored = canonicalEdits(result(), prev, edits({ ...prev, ...next }));
    applyEdits(result(), stored);
    return stored;
  };

  it('renames an action a second time by the name the author sees, spaces and all', () => {
    const first = save(EMPTY_EDITS, { actionRename: { Heat: 'Hot Pot' } });
    expect(names(applyEdits(result(), first))).toContain('HotPot');
    for (const shown of ['HotPot', 'Hot Pot', 'hotpot']) {
      const second = save(first, { actionRename: { ...first.actionRename, [shown]: 'Fill' } });
      expect(second.actionRename).toEqual({ Heat: 'Fill' });
      expect(names(applyEdits(result(), second))).toEqual(['Fill', 'Hold', 'Charge', 'Agitate']);
    }
  });

  it('keeps a step on the action the author chose when that action is renamed again', () => {
    let e = save(EMPTY_EDITS, { actionRename: { Heat: 'Hot' } });
    e = save(e, { stepAction: { 'proc1-2': 'Hot' } });
    expect(e.stepAction).toEqual({ 'proc1-2': 'Heat' });
    e = save(e, { actionRename: { ...e.actionRename, Hot: 'Warm' } });
    const r = applyEdits(result(), e);
    expect(actionOf(r, 'proc1-2')).toBe('Warm');
    expect(names(r)).toEqual(['Warm', 'Charge', 'Agitate']);
  });

  it('keeps a merge when the action merged into is renamed again', () => {
    let e = save(EMPTY_EDITS, { actionRename: { Hold: 'Chill' } });
    e = save(e, { actionMerge: { Heat: 'Chill' } });
    expect(e.actionMerge).toEqual({ Heat: 'Hold' });
    e = save(e, { actionRename: { ...e.actionRename, Chill: 'Chill2' } });
    const r = applyEdits(result(), e);
    expect(names(r)).toEqual(['Chill2', 'Charge', 'Agitate']);
    expect(actionOf(r, 'proc1-1')).toBe('Chill2');
  });

  it('merging an action takes the steps the author had moved to it as well', () => {
    let e = save(EMPTY_EDITS, { stepAction: { 'proc1-2': 'Heat' } });
    e = save(e, { actionMerge: { Heat: 'Agitate' } });
    const r = applyEdits(result(), e);
    expect(names(r)).toEqual(['Charge', 'Agitate']);
    expect([actionOf(r, 'proc1-1'), actionOf(r, 'proc1-2')]).toEqual(['Agitate', 'Agitate']);
  });

  it('refuses a new name that was the first name of another action, so a name always means one action', () => {
    const e = save(EMPTY_EDITS, { actionRename: { Heat: 'Hot' } });
    expect(() => save(e, { actionRename: { ...e.actionRename, Hold: 'Heat' } })).toThrow('"Hot" is already an action.');
  });

  it('leaves a name it does not know as it is', () => {
    expect(canonicalEdits(result(), EMPTY_EDITS, edits({ stepAction: { 'proc1-2': 'Nothing' }, actionRename: { Nothing: 'X' } })))
      .toEqual(edits({ stepAction: { 'proc1-2': 'Nothing' }, actionRename: { Nothing: 'X' } }));
  });
});
