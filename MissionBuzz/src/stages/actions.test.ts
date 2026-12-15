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
import type { DraftStep, ExistingAction, Procedure, StepValue } from '../types.ts';
import { buildActions, mapActions, normaliseName } from './actions.ts';
import { placeValues } from './parameters.ts';
import { valueKind } from './steps.ts';

const cfg = loadConfig({});
const NEW_LIB = 'Buzz - Grease';
const step = (n: number, over: Partial<DraftStep> = {}, proc = 'proc1'): DraftStep => ({
  id: `${proc}-${n}`, procedureId: proc, paragraphId: 'p1-1', order: n, sourceQuote: `quote ${n}`, verb: 'heat', label: `Step ${n}`,
  equipment: '', materials: [], values: [], endCondition: '', precondition: '', marks: [], ...over,
});
const proc = (steps: DraftStep[], id = 'proc1', name = 'Grease'): Procedure => ({ id, name, sectionIds: ['s1'], relations: [], structureNotResolved: false, steps });
const val = (kind: StepValue['kind'], value: string, name = kind as string): StepValue => ({ kind, name, value });
const HEAT: ExistingAction = { library: 'Plant Standard', name: 'Heat', description: 'Heat the vessel.', inputs: ['Temperature'], outputs: ['Done'] };
const ADD_LAYER: ExistingAction = { library: 'Workshop', name: 'Add Layer', description: 'Add a layer of one ingredient.', inputs: ['Height'], outputs: ['Surface'] };

describe('normaliseName', () => {
  it.each([['charge', 'Charge'], ['add layer', 'AddLayer'], ['Add-Layer', 'AddLayer'], ['heat & hold', 'HeatHold'], ['TargetTemperature', 'TargetTemperature'], ['2nd rinse', 'Action2ndRinse'], ['  ', 'Action']])('%s -> %s', (a, b) => {
    expect(normaliseName(a)).toBe(b);
  });
});

describe('mapActions', () => {
  it('asks once for all procedures and returns proposals and assignments by step id', async () => {
    const model = fakeModel({ actions: [{ actions: [{ name: 'Charge', description: 'Put a material in.' }, { name: 'heat', description: 'Warm up.' }], assignments: [{ step: 1, action: 'Charge' }, { step: 2, action: 'Heat' }, { step: 3, action: 'charge' }, { step: 9, action: 'Charge' }] }] });
    const out = await mapActions([proc([step(1, { verb: 'put' }), step(2)]), proc([step(1, { verb: 'add' }, 'proc2')], 'proc2', 'Bleach')], [HEAT], NEW_LIB, model, cfg);
    expect(model.calls).toHaveLength(1);
    expect(out.failures).toEqual([]);
    expect(out.proposals).toEqual([
      { name: 'Charge', description: 'Put a material in.' },
      { name: 'Heat', description: 'Heat the vessel.', existing: { library: 'Plant Standard', name: 'Heat' } },
    ]);
    expect(out.assignments).toEqual([{ stepId: 'proc1-1', actionName: 'Charge' }, { stepId: 'proc1-2', actionName: 'Heat' }, { stepId: 'proc2-1', actionName: 'Charge' }]);
  });

  it('takes a name the model assigned but did not list as a new action of its own', async () => {
    const model = fakeModel({ actions: [{ actions: [], assignments: [{ step: 1, action: 'Rinse' }, { step: 2, action: 'rinse' }] }] });
    const out = await mapActions([proc([step(1), step(2)])], [], NEW_LIB, model, cfg);
    expect(out.proposals).toEqual([{ name: 'Rinse', description: '' }]);
    expect(out.assignments.map((a) => a.actionName)).toEqual(['Rinse', 'Rinse']);
  });

  it('lists existing actions first with their parameters, then the numbered steps, and asks for no parameter lists', async () => {
    const model = fakeModel({ actions: () => ({ actions: [], assignments: [] }) });
    await mapActions([proc([step(1, { label: 'Charge RM6 heel', verb: 'put' })])], [HEAT, ADD_LAYER], NEW_LIB, model, cfg);
    const { user, schema } = model.calls[0];
    expect(user.indexOf('Heat')).toBeLessThan(user.indexOf('1. [Grease] Charge RM6 heel (verb: put)'));
    expect(user).toContain('Add Layer');
    expect(user).toContain('Temperature');
    expect(JSON.stringify(schema)).not.toMatch(/inputs|outputs/);
  });

  it('asks in batches of 40 from 60 steps up, passing on the actions found so far', async () => {
    const model = fakeModel({ actions: (req) => {
      const numbers = [...req.user.matchAll(/^(\d+)\. \[/gm)].map((m) => Number(m[1]));
      return { actions: [{ name: `Act${numbers[0]}`, description: 'd' }], assignments: numbers.map((n) => ({ step: n, action: `Act${numbers[0]}` })) };
    } });
    const out = await mapActions([proc(Array.from({ length: 90 }, (_, i) => step(i + 1)))], [], NEW_LIB, model, cfg);
    expect(model.calls).toHaveLength(3);
    expect(model.calls[1].user).toContain('Act1');
    expect(model.calls[2].user).toContain('Act41');
    expect(out.assignments).toHaveLength(90);
    expect(out.proposals.map((p) => p.name)).toEqual(['Act1', 'Act41', 'Act81']);
    const small = fakeModel({ actions: () => ({ actions: [], assignments: [] }) });
    await mapActions([proc(Array.from({ length: 59 }, (_, i) => step(i + 1)))], [], NEW_LIB, small, cfg);
    expect(small.calls).toHaveLength(1);
  });

  it('records a failed call and leaves its steps unassigned', async () => {
    const model = fakeModel({ actions: [{ fail: 'the answer was cut off at the length limit' }] });
    const out = await mapActions([proc([step(1)])], [], NEW_LIB, model, cfg);
    expect(out).toEqual({ proposals: [], assignments: [], failures: [{ stage: 'actions', pieceId: 'steps 1-1', reason: 'the answer was cut off at the length limit' }] });
  });

  it('makes no call when there are no steps', async () => {
    const model = fakeModel({});
    expect(await mapActions([proc([])], [], NEW_LIB, model, cfg)).toEqual({ proposals: [], assignments: [], failures: [] });
    expect(model.calls).toHaveLength(0);
  });
});

describe('buildActions', () => {
  const build = (steps: DraftStep[], proposals: Parameters<typeof buildActions>[0], assignments: [number, string][], existing: ExistingAction[] = []) =>
    buildActions(proposals, assignments.map(([n, actionName]) => ({ stepId: `proc1-${n}`, actionName })), [proc(steps)], existing, NEW_LIB);

  it('builds the inputs of a new action from the kinds of value its steps carry', () => {
    const out = build([
      step(1, { materials: [{ name: 'RM6', amount: '20%' }] }),
      step(2, { values: [val('TargetTemperature', '105°C', 'temperature'), val('Duration', '57 minutes', 'time')] }),
      step(3, { values: [val('TargetTemperature', '135°C', 'temp'), val('Speed', 'high', 'speed')], endCondition: 'at least 15 minutes' }),
    ], [{ name: 'Process', description: 'Do it.' }], [[1, 'Process'], [2, 'Process'], [3, 'Process']]);
    expect(out.actions).toHaveLength(1);
    const a = out.actions[0];
    expect(a).toMatchObject({ name: 'Process', description: 'Do it.', isNew: true, library: NEW_LIB, marks: [] });
    expect(a.inputs.map((p) => [p.name, p.kind])).toEqual([['Material', 'Material'], ['Amount', 'Amount'], ['TargetTemperature', 'TargetTemperature'], ['Duration', 'Duration'], ['Speed', 'Speed'], ['EndCondition', 'EndCondition']]);
    expect(a.outputs.map((p) => p.name)).toEqual(['Result', 'ActualAmount', 'FinalTemperature', 'ActualDuration']);
    expect(a.inputs.every((p) => p.description !== '')).toBe(true);
    expect(out.steps.every((s) => s.marks.length === 0)).toBe(true);
  });

  it('gives every new action a Result output, and FinalPressure for a pressure input', () => {
    const out = build([step(1), step(2, { values: [val('Pressure', '35psi')] })], [{ name: 'Wait', description: '' }, { name: 'Vent', description: '' }], [[1, 'Wait'], [2, 'Vent']]);
    expect(out.actions.map((a) => [a.name, a.inputs.map((p) => p.name), a.outputs.map((p) => p.name)])).toEqual([['Wait', [], ['Result']], ['Vent', ['Pressure'], ['Result', 'FinalPressure']]]);
  });

  it('makes each value of no known kind its own input and marks the action for review', () => {
    const out = build([step(1, { values: [val('Other', 'just barely', 'vortex condition'), val('Other', 'slow', 'vortex condition'), val('Other', '3', 'number of holes')] })], [{ name: 'Adjust', description: '' }], [[1, 'Adjust']]);
    expect(out.actions[0].inputs.map((p) => [p.name, p.kind])).toEqual([['VortexCondition', 'Other'], ['NumberOfHoles', 'Other']]);
    expect(out.actions[0].marks).toEqual(['review_params']);
  });

  it('treats proposals whose names are the same after normalising as one action', () => {
    const out = build([step(1), step(2)], [{ name: 'Add Layer', description: 'first' }, { name: 'add-layer', description: 'second' }], [[1, 'Add Layer'], [2, 'add-layer']]);
    expect(out.actions.map((a) => a.name)).toEqual(['AddLayer']);
    expect(out.assignments).toEqual([{ stepId: 'proc1-1', actionName: 'AddLayer' }, { stepId: 'proc1-2', actionName: 'AddLayer' }]);
  });

  it('turns a new name that matches an existing action into that existing action, whatever its shape', () => {
    const out = build([step(1, { values: [val('TargetTemperature', '105°C'), val('Duration', '57 minutes')], materials: [{ name: 'RM6', amount: '5%' }], endCondition: 'done' })], [{ name: 'heat', description: 'new idea of heat' }], [[1, 'heat']], [HEAT]);
    expect(out.actions).toEqual([{ name: 'Heat', description: 'Heat the vessel.', isNew: false, library: 'Plant Standard', marks: [], inputs: [{ name: 'Temperature', kind: 'TargetTemperature', description: '' }], outputs: [{ name: 'Done', kind: 'Other', description: '' }] }]);
    expect(out.assignments).toEqual([{ stepId: 'proc1-1', actionName: 'Heat' }]);
    expect(out.steps[0].marks).toEqual(['not_placed']);
  });

  it('keeps an existing action with a space in its name as it is, and does not mark a step whose values all fit', () => {
    const out = build([step(1, { values: [val('Other', '1 cm', 'height')] })], [{ name: 'Add Layer', description: 'x', existing: { library: 'Workshop', name: 'Add Layer' } }], [[1, 'Add Layer']], [ADD_LAYER]);
    expect(out.actions[0]).toMatchObject({ name: 'Add Layer', isNew: false, library: 'Workshop' });
    expect(out.steps[0].marks).toEqual([]);
  });

  it('gives a step with no action, or an unknown one, a new action named from its verb, and marks the step', () => {
    const out = build([step(1, { verb: 'rinse' }), step(2, { verb: 'flush out' }), step(3, { verb: '' }), step(4, { verb: 'rinse' })], [{ name: 'Rinse', description: 'Rinse it.' }], [[2, 'Nothing'], [4, 'Rinse']]);
    expect(out.actions.map((a) => a.name)).toEqual(['Rinse', 'FlushOut', 'Unassigned']);
    expect(out.assignments.map((a) => a.actionName)).toEqual(['Rinse', 'FlushOut', 'Unassigned', 'Rinse']);
    expect(out.steps.map((s) => s.marks)).toEqual([['new_action'], ['new_action'], ['new_action'], []]);
  });

  it('renames a new action whose name cannot be used as it is, and marks it', () => {
    const out = build([step(1)], [{ name: '2nd rinse', description: '' }], [[1, '2nd rinse']]);
    expect(out.actions[0]).toMatchObject({ name: 'Action2ndRinse', marks: ['renamed'] });
  });

  it('leaves out proposals no step uses, and keeps earlier marks on a step', () => {
    const out = build([step(1, { marks: ['check_wording'] })], [{ name: 'Heat', description: '' }, { name: 'Unused', description: '' }], [[1, 'Heat']]);
    expect(out.actions.map((a) => a.name)).toEqual(['Heat']);
    expect(out.steps[0].marks).toEqual(['check_wording']);
  });

  it('maps put, add and charge steps of the recorded memo answers to one action', async () => {
    const rec = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'test', 'fixtures', 'answers', 'actions-memo.json'), 'utf8'));
    const names = [...new Set(rec.steps.map((s: any) => s.procedure))] as string[];
    const procedures = names.map((name, pi) => proc(rec.steps.filter((s: any) => s.procedure === name).map((s: any, i: number) => step(i + 1, {
      verb: s.verb, label: s.summary, sourceQuote: s.source_quote, materials: s.materials, endCondition: s.ends_when, precondition: s.only_if,
      values: s.parameters.map((p: any) => ({ kind: valueKind(p.name, p.value), ...p })),
    }, `proc${pi + 1}`)), `proc${pi + 1}`, name));
    const mapped = await mapActions(procedures, [], NEW_LIB, fakeModel({ actions: [rec.answer] }), cfg);
    expect(mapped.assignments).toHaveLength(33);
    const out = buildActions(mapped.proposals, mapped.assignments, procedures, [], NEW_LIB);
    const steps = procedures.flatMap((p) => p.steps);
    const charging = steps.filter((s) => ['put', 'add', 'charge'].includes(s.verb)).map((s) => out.assignments.find((a) => a.stepId === s.id)!.actionName);
    expect(charging.length).toBeGreaterThanOrEqual(9);
    expect(new Set(charging)).toEqual(new Set(['Charge']));
    const charge = out.actions.find((a) => a.name === 'Charge')!;
    expect(charge.inputs.slice(0, 2).map((p) => p.name)).toEqual(['Material', 'Amount']);
    expect(charge.outputs.map((p) => p.name)).toContain('ActualAmount');
    expect(out.actions).toHaveLength(10);
  });
});

describe('placeValues', () => {
  const action = (inputs: [string, StepValue['kind']][]) => ({ name: 'A', description: '', isNew: true, library: NEW_LIB, marks: [], outputs: [], inputs: inputs.map(([name, kind]) => ({ name, kind, description: '' })) });

  it('joins the materials of a mixture with " + "', () => {
    const s = step(1, { materials: [{ name: 'RM2', amount: '40%' }, { name: 'RM4', amount: '20%' }] });
    expect(placeValues(s, action([['Material', 'Material'], ['Amount', 'Amount']]))).toEqual({ placed: { Material: 'RM2 + RM4', Amount: '40% + 20%' }, notPlaced: [] });
  });

  it('places values by kind, the end condition, and other values by name', () => {
    const s = step(1, { values: [val('TargetTemperature', '135°C +/- 3°C'), val('Other', 'just barely', 'vortex condition')], endCondition: 'for 57 minutes' });
    expect(placeValues(s, action([['TargetTemperature', 'TargetTemperature'], ['VortexCondition', 'Other'], ['EndCondition', 'EndCondition']])).placed)
      .toEqual({ TargetTemperature: '135°C +/- 3°C', VortexCondition: 'just barely', EndCondition: 'for 57 minutes' });
  });

  it('joins two values of the same kind and lists what has no input', () => {
    const s = step(1, { values: [val('TargetTemperature', 'above 100°C'), val('TargetTemperature', 'below 110°C'), val('Speed', 'high')], materials: [{ name: 'RM1', amount: '' }], endCondition: 'done' });
    expect(placeValues(s, action([['TargetTemperature', 'TargetTemperature']]))).toEqual({ placed: { TargetTemperature: 'above 100°C; below 110°C' }, notPlaced: ['Material: RM1', 'Speed: high', 'EndCondition: done'] });
  });
});
