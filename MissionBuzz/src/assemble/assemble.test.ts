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
// @ts-expect-error a plain script with no types
import { schemaDrift } from '../../scripts/sync-schemas.mjs';
import type { DraftAction, DraftStep, JobResult, Procedure, Relation, StepValue } from '../types.ts';
import { assemblePackage, type PackageNames } from './assemble.ts';
import { oid, safeName } from './ids.ts';
import { validatePackage } from './validate.ts';
import { unzipPackage, zipPackage } from './zip.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const golden = (rel: string): any => JSON.parse(fs.readFileSync(path.join(here, '..', '..', 'test', 'fixtures', 'golden', rel), 'utf8'));
const NAMES: PackageNames = { draftName: 'Kitchen Draft', actionLibrary: 'Buzz - Kitchen', environmentLibrary: 'Buzz - Kitchen', environment: 'Buzz - Kitchen' };

const val = (kind: StepValue['kind'], value: string, name = kind as string): StepValue => ({ kind, name, value });
const step = (n: number, over: Partial<DraftStep> = {}): DraftStep => ({
  id: `proc1-${n}`, procedureId: 'proc1', paragraphId: 'p3-1', order: n, sourceQuote: `quote ${n}`, verb: 'heat', label: `Step ${n}`,
  equipment: '', materials: [], values: [], endCondition: '', precondition: '', marks: [], ...over,
});
const action = (name: string, inputs: [string, StepValue['kind']][] = [], over: Partial<DraftAction> = {}): DraftAction => ({
  name, description: `${name} it.`, isNew: true, library: NAMES.actionLibrary, marks: [],
  inputs: inputs.map(([n, kind]) => ({ name: n, kind, description: `${n} of the step.` })),
  outputs: [{ name: 'Result', kind: 'Other', description: 'How the step ended.' }], ...over,
});
function resultOf(steps: DraftStep[], actions: DraftAction[], uses: string[], relations: Relation[] = [], extra: Partial<JobResult> = {}): JobResult {
  const procedure: Procedure = { id: 'proc1', name: 'Bake', sectionIds: ['s2'], steps, relations, structureNotResolved: false };
  return {
    document: { fileName: 'kitchen.pdf', pageCount: 3, setAside: [], sections: [{ id: 's2', heading: 'Bake', class: 'procedure', paragraphs: [{ id: 'p3-1', page: 3, text: 'x', fromTable: false }] }] },
    procedures: [procedure], actions, assignments: steps.map((s, i) => ({ stepId: s.id, actionName: uses[i] })),
    resources: [], failures: [], timings: {}, ...extra,
  };
}
async function build(result: JobResult, names: PackageNames = NAMES) {
  const pkg = await assemblePackage(result, 'proc1', names);
  const files = unzipPackage(pkg.zip);
  const json = (suffix: string): any => {
    const name = Object.keys(files).find((f) => f.endsWith(suffix));
    return name ? JSON.parse(new TextDecoder().decode(files[name])) : undefined;
  };
  return { pkg, files, workflow: json('.WFmaster'), actions: json('.WFaction'), environments: json('.WFenvir'), manifest: json('manifest.json') };
}
const typed = (workflow: any, type: string): any[] => workflow.steps.filter((s: any) => s.step_type === type);
const conns = (workflow: any): string[] => {
  const name = new Map(workflow.steps.map((s: any) => [s.oid, s.local_id]));
  return workflow.connections.map((c: any) => `${name.get(c.from_step_id)}>${name.get(c.to_step_id)}${c.source_handle_id ? `:${c.source_handle_id}` : ''}`).sort();
};

const HEAT = action('Heat', [['TargetTemperature', 'TargetTemperature'], ['Duration', 'Duration']]);
const CHARGE = action('Charge', [['Material', 'Material'], ['Amount', 'Amount']]);
const basic = (): JobResult => resultOf(
  [step(1, { label: 'Charge RM6 heel', verb: 'put', materials: [{ name: 'RM6', amount: '20%' }], sourceQuote: 'Put a heel charge of 20% of RM6 in the reactor' }),
    step(2, { label: 'Heat to 105°C', values: [val('TargetTemperature', '105°C')] })],
  [CHARGE, HEAT], ['Charge', 'Heat']);

describe('schemas', () => {
  it('are the same as Mission Designer publishes', () => {
    if (!fs.existsSync(path.join(here, '..', '..', '..', 'MissionDesigner', 'src', 'lib', 'schemas'))) return;
    expect(schemaDrift()).toEqual([]);
  });
});

describe('ids', () => {
  it('makes the same 18-digit id from the same seed and keeps file names safe', () => {
    expect(oid('a:b')).toBe(oid('a:b'));
    expect(oid('a:b')).not.toBe(oid('a:c'));
    expect(oid('a:b')).toMatch(/^\d{18}$/);
    expect(safeName('Quick Release Grease (draft) #2')).toBe('Quick_Release_Grease__draft___2');
    expect(safeName('x'.repeat(300))).toHaveLength(200);
  });
});

describe('assemblePackage: package layout', () => {
  it('writes the workflow, one environment library, one action library and a manifest', async () => {
    const { pkg, files, manifest } = await build(basic());
    expect(pkg.fileName).toBe('Kitchen_Draft(1.0.0).WFmasterX');
    expect(Object.keys(files).sort()).toEqual(['Kitchen_Draft.WFmaster', 'actions/Buzz - Kitchen.WFaction', 'environments/Buzz - Kitchen.WFenvir', 'manifest.json']);
    expect(manifest).toMatchObject({ packageVersion: '1.0', workflowName: 'Kitchen Draft', environmentLibraries: ['Buzz - Kitchen'], actionLibraries: ['Buzz - Kitchen'] });
    expect(manifest.files).toEqual([
      { path: 'Kitchen_Draft.WFmaster', type: 'workflow' },
      { path: 'environments/Buzz - Kitchen.WFenvir', type: 'environment' },
      { path: 'actions/Buzz - Kitchen.WFaction', type: 'action' },
    ]);
  });

  it('gives identical bytes for the same input', async () => {
    const a = await assemblePackage(basic(), 'proc1', NAMES);
    const b = await assemblePackage(basic(), 'proc1', NAMES);
    expect(Buffer.from(a.zip).equals(Buffer.from(b.zip))).toBe(true);
    const c = await assemblePackage(basic(), 'proc1', { ...NAMES, createdAt: '2026-12-14T10:00:00.000Z' });
    expect(Buffer.from(a.zip).equals(Buffer.from(c.zip))).toBe(false);
  });

  it('uses the same field sets as a package Mission Designer exported', async () => {
    const { workflow, actions, environments, manifest } = await build(basic());
    const g = golden('Test_of_Kitchen_Actions/Test_of_Kitchen_Actions.WFmaster');
    const gAct = golden('Test_of_Kitchen_Actions/actions/Kitchen Action Library.WFaction');
    const gEnv = golden('Test_of_Kitchen_Actions/environments/Kitchen Library.WFenvir');
    const keys = (o: object): string[] => Object.keys(o).sort();
    const gProxy = typed(g, 'ACTION PROXY')[0];
    const proxy = typed(workflow, 'ACTION PROXY')[1];
    // Buzz sets no resource commands, and adds the source quote as the step's description.
    expect(keys(proxy)).toEqual(keys(gProxy).filter((k) => k !== 'resource_command_specifications').concat('description').sort());
    expect(keys(proxy.input_parameter_specifications[0])).toEqual(keys(gProxy.input_parameter_specifications[0]));
    expect(keys(proxy.output_parameter_specifications[0])).toEqual(keys(gProxy.output_parameter_specifications[0]));
    expect(keys(proxy.action_proxy_config)).toEqual(keys(gProxy.action_proxy_config));
    expect(keys(typed(workflow, 'START')[0])).toEqual(keys(typed(g, 'START')[0]));
    expect(keys(typed(workflow, 'END')[0])).toEqual(keys(typed(g, 'END')[0]));
    expect(keys(workflow.connections[0])).toEqual(['from_step_id', 'to_step_id']);
    expect(keys(workflow)).toEqual(keys(g).filter((k) => !['library_oid', 'resource_property_specifications'].includes(k)));

    expect(keys(actions)).toEqual(keys(gAct));
    expect(keys(actions.action_specifications[0])).toEqual(keys(gAct.action_specifications[0]).concat('state').sort());
    expect(keys(actions.action_specifications[0].input_parameter_specifications[0])).toEqual(keys(gAct.action_specifications[0].input_parameter_specifications[0]));
    expect(keys(actions.action_specifications[0].output_parameter_specifications[0])).toEqual(keys(gAct.action_specifications[0].output_parameter_specifications[0]));

    const env = environments.environment_specifications[0];
    const gEnvSpec = gEnv.environment_specifications[0];
    expect(keys(environments)).toEqual(keys(gEnv));
    expect(keys(env)).toEqual(keys(gEnvSpec).filter((k) => k !== 'action_property_specifications'));
    expect(keys(env.included_actions[0])).toEqual(keys(gEnvSpec.included_actions[0]));
    expect(keys(workflow.environment_specifications[0])).toEqual(keys(env));
    expect(keys(manifest)).toEqual(keys(golden('Test_of_Kitchen_Actions/manifest.json')));
  });
});

describe('assemblePackage: the workflow', () => {
  it('is a Draft named for the draft, with one ACTION PROXY step per drafted step in order', async () => {
    const { workflow } = await build(basic());
    expect(workflow).toMatchObject({ local_id: 'Kitchen Draft', schemaVersion: '5.0', state: 'Draft', version: '1.0.0', display_style: 'flowchart' });
    expect(workflow.description).toContain('kitchen.pdf');
    expect(workflow.steps.map((s: any) => [s.step_type, s.local_id])).toEqual([['START', 'Start'], ['ACTION PROXY', 'Charge RM6 heel'], ['ACTION PROXY', 'Heat to 105°C'], ['END', 'End']]);
    expect(conns(workflow)).toEqual(['Charge RM6 heel>Heat to 105°C', 'Heat to 105°C>End', 'Start>Charge RM6 heel']);
    for (const s of workflow.steps) expect(s.position).toEqual({ x: expect.any(Number), y: expect.any(Number) });
    expect(new Set(workflow.steps.map((s: any) => s.position.y)).size).toBe(4);
  });

  it('sets each input of the action as literal text from the step and leaves the others empty', async () => {
    const { workflow, environments } = await build(basic());
    const [charge, heat] = typed(workflow, 'ACTION PROXY');
    expect(charge.input_parameter_specifications.map((p: any) => [p.id, p.default_value, p.value_type])).toEqual([['Material', 'RM6', 'literal'], ['Amount', '20%', 'literal']]);
    expect(heat.input_parameter_specifications.map((p: any) => [p.id, p.default_value])).toEqual([['TargetTemperature', '105°C'], ['Duration', '']]);
    expect(heat.output_parameter_specifications.map((p: any) => [p.id, p.target])).toEqual([['Result', 'Result']]);
    const env = environments.environment_specifications[0];
    const included = env.included_actions.find((a: any) => a.action_name === 'Heat');
    expect(heat.action_proxy_config).toEqual({ action_oid: included.oid, environment_oid: env.oid, action_name: 'Heat', environment_name: 'Buzz - Kitchen' });
  });

  it('puts the source words, the page and a line per mark in the step description', async () => {
    const r = resultOf([step(1, { sourceQuote: 'Heat it to 105°C', marks: ['check_wording', 'not_placed', 'new_action'], values: [val('Speed', 'high')] })], [action('Heat')], ['Heat']);
    const d = typed((await build(r)).workflow, 'ACTION PROXY')[0].description as string;
    expect(d.split('\n')[0]).toBe('"Heat it to 105°C" (page 3)');
    expect(d).toMatch(/wording/i);
    expect(d).toContain('Speed: high');
    expect(d).toMatch(/no action was chosen/i);
    const failed = resultOf([step(1, { marks: ['extract_failed'] })], [action('Unassigned')], ['Unassigned']);
    expect(typed((await build(failed)).workflow, 'ACTION PROXY')[0].description).toMatch(/could not read/i);
  });

  it('gives steps with the same label different names', async () => {
    const r = resultOf([step(1, { label: 'Rinse' }), step(2, { label: 'Rinse' }), step(3, { label: '  ' })], [action('Rinse')], ['Rinse', 'Rinse', 'Rinse']);
    expect(typed((await build(r)).workflow, 'ACTION PROXY').map((s: any) => s.local_id)).toEqual(['Rinse', 'Rinse (2)', 'Step']);
  });

  it('never gives two steps the same name, even when a label already ends in a number', async () => {
    const r = resultOf([step(1, { label: 'Mix' }), step(2, { label: 'Mix (2)' }), step(3, { label: 'Mix' }), step(4, { label: 'End' })], [action('Rinse')], ['Rinse', 'Rinse', 'Rinse', 'Rinse']);
    const { workflow, pkg } = await build(r);
    const names = workflow.steps.map((s: any) => s.local_id);
    expect(new Set(names).size).toBe(names.length);
    expect(await validatePackage(pkg.zip)).toEqual([]);
  });

  it('draws parallel steps between PARALLEL and WAIT ALL', async () => {
    const r = resultOf([step(1), step(2), step(3)], [action('Heat')], ['Heat', 'Heat', 'Heat'], [{ kind: 'parallel', stepId: 'proc1-2', withStepId: 'proc1-1' }]);
    const { workflow } = await build(r);
    expect(workflow.steps.map((s: any) => s.step_type)).toEqual(['START', 'PARALLEL', 'ACTION PROXY', 'ACTION PROXY', 'WAIT ALL', 'ACTION PROXY', 'END']);
    const par = typed(workflow, 'PARALLEL')[0].local_id;
    const wait = typed(workflow, 'WAIT ALL')[0].local_id;
    expect(conns(workflow)).toEqual([`${par}>Step 1`, `${par}>Step 2`, `Start>${par}`, `Step 1>${wait}`, `Step 2>${wait}`, `${wait}>Step 3`, 'Step 3>End'].sort());
  });

  it('draws a wait for an answer as a Yes/No whose No comes back through a WAIT ANY', async () => {
    const r = resultOf([step(1), step(2, { label: 'Transfer', precondition: "the lab OK's the product", sourceQuote: 'transferred if the lab OK’s the product' })], [action('Heat')], ['Heat', 'Heat'],
      [{ kind: 'decision', beforeStepId: 'proc1-2', question: "The lab OK's the product?", optional: false }]);
    const { workflow } = await build(r);
    expect(workflow.steps.map((s: any) => s.step_type)).toEqual(['START', 'ACTION PROXY', 'WAIT ANY', 'YES_NO', 'ACTION PROXY', 'END']);
    const yn = typed(workflow, 'YES_NO')[0];
    const join = typed(workflow, 'WAIT ANY')[0].local_id;
    expect(yn.local_id).toBe("The lab OK's the product?");
    expect(yn.yes_no_config).toEqual({ yes_label: 'Yes', no_label: 'No', yes_value: 'true', no_value: 'false' });
    expect(yn.ui_parameter_specifications).toEqual([{ oid: expect.any(String), type: 'YesNoButtons', value: 'Yes', value2: 'No' }]);
    expect(yn.button_bar).toEqual({ format: 'fixed' });
    expect(JSON.stringify(yn.form_document)).toContain("The lab OK's the product?");
    expect(yn.description).toContain('(page 3)');
    expect(conns(workflow)).toEqual(['Start>Step 1', `Step 1>${join}`, `${join}>${yn.local_id}`, `${yn.local_id}>Transfer:yes`, `${yn.local_id}>${join}:no`, 'Transfer>End'].sort());
  });

  it('draws an optional step as a Yes/No whose No rejoins after the step through a WAIT ANY', async () => {
    const r = resultOf([step(1, { label: 'Transfer', precondition: 'if desired' }), step(2)], [action('Heat')], ['Heat', 'Heat'], [{ kind: 'decision', beforeStepId: 'proc1-1', question: 'Transfer?', optional: true }]);
    const { workflow } = await build(r);
    expect(workflow.steps.map((s: any) => s.step_type)).toEqual(['START', 'YES_NO', 'ACTION PROXY', 'WAIT ANY', 'ACTION PROXY', 'END']);
    const join = typed(workflow, 'WAIT ANY')[0].local_id;
    expect(conns(workflow)).toEqual(['Start>Transfer?', 'Transfer?>Transfer:yes', `Transfer?>${join}:no`, `Transfer>${join}`, `${join}>Step 2`, 'Step 2>End'].sort());
  });

  it('says so in the description when the structure was not resolved', async () => {
    const r = basic();
    r.procedures[0].structureNotResolved = true;
    expect((await build(r)).workflow.description).toMatch(/order they were written/i);
  });
});

describe('assemblePackage: libraries', () => {
  const EXISTING = action('Add Layer', [['Height', 'Other']], { isNew: false, library: 'Workshop Actions', description: 'Add a layer.', outputs: [{ name: 'Surface', kind: 'Other', description: '' }] });
  const mixed = (): JobResult => resultOf([step(1, { values: [val('Other', '1 cm', 'height')] }), step(2)], [EXISTING, HEAT], ['Add Layer', 'Heat']);

  it('puts only new actions in the action library, as Draft interfaces with no code', async () => {
    const { actions } = await build(mixed());
    expect(actions.local_id).toBe('Buzz - Kitchen');
    expect(actions.action_specifications.map((a: any) => [a.local_id, a.state, a.action_visibility])).toEqual([['Heat', 'Draft', 'opaque']]);
    const heat = actions.action_specifications[0];
    expect(heat.input_parameter_specifications.map((p: any) => [p.id, p.default_value, p.description])).toEqual([['TargetTemperature', '', 'TargetTemperature of the step.'], ['Duration', '', 'Duration of the step.']]);
    expect(heat.output_parameter_specifications.map((p: any) => [p.id, p.target])).toEqual([['Result', 'Result']]);
    expect(Object.keys(heat).sort()).toEqual(['action_visibility', 'description', 'input_parameter_specifications', 'last_modified_date', 'local_id', 'oid', 'output_parameter_specifications', 'state', 'version']);
  });

  it('includes every action in the environment, each under its own library name', async () => {
    const { environments, workflow, manifest } = await build(mixed());
    const env = environments.environment_specifications[0];
    expect(env).toMatchObject({ local_id: 'Buzz - Kitchen', state: 'Draft', library_name: 'Buzz - Kitchen', library_oid: environments.oid });
    expect(env.included_actions.map((a: any) => [a.action_library, a.action_name])).toEqual([['Workshop Actions', 'Add Layer'], ['Buzz - Kitchen', 'Heat']]);
    expect(env.included_actions[0].input_parameter_specifications.map((p: any) => p.id)).toEqual(['Height']);
    expect(typed(workflow, 'ACTION PROXY')[0].input_parameter_specifications[0]).toMatchObject({ id: 'Height', default_value: '1 cm' });
    expect(manifest.actionLibraries).toEqual(['Buzz - Kitchen']);
  });

  it('keeps the oid of an existing action when it is known', async () => {
    const r = resultOf([step(1)], [{ ...EXISTING, oid: 'real-oid-123' } as DraftAction], ['Add Layer']);
    const { environments, workflow, files } = await build(r);
    expect(environments.environment_specifications[0].included_actions[0].oid).toBe('real-oid-123');
    expect(typed(workflow, 'ACTION PROXY')[0].action_proxy_config.action_oid).toBe('real-oid-123');
    expect(Object.keys(files).some((f) => f.startsWith('actions/'))).toBe(false);
  });

  it('carries the whole job in every package, so two drafts of one job share one library', async () => {
    const r = basic();
    r.procedures.push({ id: 'proc2', name: 'Cool', sectionIds: [], relations: [], structureNotResolved: false, steps: [{ ...step(1), id: 'proc2-1', procedureId: 'proc2', label: 'Cool it' }] });
    r.actions.push(action('Cool'));
    r.assignments.push({ stepId: 'proc2-1', actionName: 'Cool' });
    const one = await build(r);
    const two = await assemblePackage(r, 'proc2', { ...NAMES, draftName: 'Kitchen Draft - Cool' });
    const twoFiles = unzipPackage(two.zip);
    expect(one.actions.action_specifications.map((a: any) => a.local_id)).toEqual(['Charge', 'Heat', 'Cool']);
    expect(Buffer.from(twoFiles['actions/Buzz - Kitchen.WFaction']).equals(Buffer.from(one.files['actions/Buzz - Kitchen.WFaction']))).toBe(true);
    expect(Buffer.from(twoFiles['environments/Buzz - Kitchen.WFenvir']).equals(Buffer.from(one.files['environments/Buzz - Kitchen.WFenvir']))).toBe(true);
    expect(typed(one.workflow, 'ACTION PROXY')).toHaveLength(2);
  });

  it('lists found resources in the environment with their source sentence, and adds no acquire or release', async () => {
    const r = { ...basic(), resources: [
      { name: 'Weigh Tank', rule: 'binary exclusive use' as const, sourceQuote: 'Only one reactor at a time may use the weigh tank.', page: 2 },
      { name: 'Cooling Room', rule: 'countable use with pool limits' as const, limit: 2, sourceQuote: 'No more than two batches.', page: 4 },
    ] };
    const { environments, workflow } = await build(r);
    expect(environments.environment_specifications[0].resource_property_specifications).toEqual([
      { name: 'Weigh Tank', resource_type: 'binary exclusive use', description: '"Only one reactor at a time may use the weigh tank." (page 2)' },
      { name: 'Cooling Room', resource_type: 'countable use with pool limits', use_limit: 2, description: '"No more than two batches." (page 4)' },
    ]);
    expect(JSON.stringify(workflow.steps)).not.toContain('resource_command_specifications');
  });

  it('refuses a procedure that is not in the result', async () => {
    await expect(assemblePackage(basic(), 'proc9', NAMES)).rejects.toThrow(/no such procedure/i);
  });
});

describe('validatePackage', () => {
  const rebuilt = async (change: (files: Record<string, any>) => void): Promise<string[]> => {
    const { files } = await build(resultOf(
      [step(1, { values: [val('TargetTemperature', '105°C')] }), step(2, { precondition: 'approved' }), step(3)], [HEAT], ['Heat', 'Heat', 'Heat'],
      [{ kind: 'decision', beforeStepId: 'proc1-2', question: 'Approved?', optional: false }, { kind: 'parallel', stepId: 'proc1-3', withStepId: 'proc1-2' }]));
    const parsed: Record<string, any> = {};
    for (const [name, bytes] of Object.entries(files)) parsed[name] = JSON.parse(new TextDecoder().decode(bytes));
    change(parsed);
    const out: Record<string, Uint8Array> = {};
    for (const [name, value] of Object.entries(parsed)) out[name] = new TextEncoder().encode(JSON.stringify(value));
    return validatePackage(zipPackage(out));
  };
  const wf = (f: Record<string, any>): any => f['Kitchen_Draft.WFmaster'];

  it('accepts what assemblePackage makes, with decisions, parallel steps, existing actions and resources', async () => {
    expect(await rebuilt(() => {})).toEqual([]);
    expect(await validatePackage((await build(basic())).pkg.zip)).toEqual([]);
  });

  it('reports a schema violation in each kind of file', async () => {
    expect((await rebuilt((f) => { delete wf(f).steps[1].step_type; })).join('|')).toMatch(/WFmaster.*step_type/);
    expect((await rebuilt((f) => { wf(f).steps[1].step_type = 'BAKE'; })).join('|')).toMatch(/WFmaster/);
    expect((await rebuilt((f) => { delete f['actions/Buzz - Kitchen.WFaction'].action_specifications[0].oid; })).join('|')).toMatch(/WFaction.*oid/);
    expect((await rebuilt((f) => { f['environments/Buzz - Kitchen.WFenvir'].environment_specifications[0].resource_property_specifications = [{ name: 'X', resource_type: 'mine' }]; })).join('|')).toMatch(/WFenvir/);
    expect((await rebuilt((f) => { typedIn(wf(f), 'YES_NO')[0].form_document.sections[0].role = 'body'; })).join('|')).toMatch(/form/i);
  });

  it('reports an action reference that does not resolve', async () => {
    expect((await rebuilt((f) => { typedIn(wf(f), 'ACTION PROXY')[0].action_proxy_config.action_name = 'Bake'; })).join('|')).toMatch(/Bake/);
    expect((await rebuilt((f) => { typedIn(wf(f), 'ACTION PROXY')[0].action_proxy_config.environment_oid = 'other'; })).join('|')).toMatch(/environment/i);
    expect((await rebuilt((f) => { f['actions/Buzz - Kitchen.WFaction'].action_specifications = []; })).join('|')).toMatch(/Heat.*Buzz - Kitchen/);
  });

  it('reports an input the action does not have', async () => {
    const problems = await rebuilt((f) => { typedIn(wf(f), 'ACTION PROXY')[0].input_parameter_specifications.push({ id: 'Colour', default_value: 'red' }); });
    expect(problems.join('|')).toMatch(/Colour/);
  });

  it('reports a bad graph', async () => {
    expect((await rebuilt((f) => { wf(f).connections = wf(f).connections.filter((c: any) => c.to_step_id !== typedIn(wf(f), 'END')[0].oid); })).join('|')).toMatch(/cannot reach the end/i);
    expect((await rebuilt((f) => { wf(f).connections.push({ from_step_id: typedIn(wf(f), 'START')[0].oid, to_step_id: typedIn(wf(f), 'ACTION PROXY')[0].oid }); })).length).toBeGreaterThan(0);
    expect((await rebuilt((f) => { wf(f).connections = wf(f).connections.filter((c: any) => c.source_handle_id !== 'no'); })).join('|')).toMatch(/Yes and one No/i);
  });

  it('reports a package with no workflow, and bytes that are not a package', async () => {
    expect((await validatePackage(zipPackage({ 'manifest.json': new TextEncoder().encode('{}') }))).join('|')).toMatch(/exactly one/i);
    expect((await validatePackage(new Uint8Array([1, 2, 3]))).join('|')).toMatch(/not a ZIP/i);
    expect((await validatePackage(zipPackage({ 'a.WFmaster': new TextEncoder().encode('{nope') }))).join('|')).toMatch(/not valid JSON/i);
  });
});

function typedIn(workflow: any, type: string): any[] { return workflow.steps.filter((s: any) => s.step_type === type); }
