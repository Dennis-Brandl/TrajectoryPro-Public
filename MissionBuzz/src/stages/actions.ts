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

import type { BuzzConfig } from '../config.ts';
import type { Model } from '../model/client.ts';
import type { Assignment, DraftAction, DraftStep, ExistingAction, Failure, Procedure, StepMark } from '../types.ts';
import { kindOfName, nameKey, newActionParams, normaliseName, placeValues } from './parameters.ts';

export { normaliseName };

export interface Proposal { name: string; description: string; existing?: { library: string; name: string } }

const TEXT = { type: 'string' };
export const ACT_SCHEMA = {
  type: 'object', required: ['actions', 'assignments'], additionalProperties: false,
  properties: {
    actions: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['name', 'description'], properties: { name: TEXT, description: TEXT } } },
    assignments: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['step', 'action'], properties: { step: { type: 'integer' }, action: TEXT } } },
  },
};

export const ACT_SYS = `You are choosing the equipment phases (ISA 88) that a set of procedure steps needs. A phase is a reusable function of the equipment: the procedure says when to run it and with what values; the phase itself is the same every time.
You get a numbered list of steps, perhaps from several procedures. Different words often mean the same phase: "put", "add", "charge", "pour" are all one Charge phase.
If a list of existing actions is given, use one of them, by its exact name, for every step it fits. Add a new action only for steps that no existing action fits.
Produce:
- actions: the NEW actions you add, as the SMALLEST set that covers the remaining steps. Each has a PascalCase name (e.g. Charge, Heat, Hold, Agitate, Transfer, Rinse, Sample) and a one-sentence description. Do not list parameters.
- assignments: for EVERY step number, the name of the one action it uses: an existing action or one of your new ones.
Do not make one action per step. Do not put a material name or a number in an action name.`;

const SINGLE_CALL_BELOW = 60;
const BATCH = 40;

/** Asks the model for the smallest set of actions that covers every step, reusing existing actions where they fit. */
export async function mapActions(
  procedures: Procedure[], existing: ExistingAction[], _newLibraryName: string, model: Model, cfg: BuzzConfig,
  onProgress?: (done: number, total: number) => void,
): Promise<{ proposals: Proposal[]; assignments: Assignment[]; failures: Failure[] }> {
  const numbered = procedures.flatMap((p) => [...p.steps].sort((a, b) => a.order - b.order).map((s) => ({ step: s, procedure: p.name })));
  const proposals: Proposal[] = [];
  const assignments: Assignment[] = [];
  const failures: Failure[] = [];
  if (numbered.length === 0) return { proposals, assignments, failures };

  const existingByKey = new Map<string, ExistingAction>();
  for (const e of existing) if (!existingByKey.has(nameKey(e.name))) existingByKey.set(nameKey(e.name), e);
  const proposalByKey = new Map<string, Proposal>();
  const propose = (name: string, description: string): Proposal => {
    const key = nameKey(name);
    let p = proposalByKey.get(key);
    if (!p) {
      const e = existingByKey.get(key);
      p = e ? { name: e.name, description: e.description, existing: { library: e.library, name: e.name } } : { name: name.trim(), description: description.trim() };
      proposalByKey.set(key, p);
      proposals.push(p);
    }
    return p;
  };

  const size = numbered.length < SINGLE_CALL_BELOW ? numbered.length : BATCH;
  const batches = Math.ceil(numbered.length / size);
  for (let b = 0; b < batches; b++) {
    const from = b * size;
    const slice = numbered.slice(from, from + size);
    const blocks: string[] = [];
    if (existing.length) {
      blocks.push(`Existing actions (use these when they fit):\n${existing.map((e) => `- ${e.name}: ${e.description} Inputs: ${e.inputs.join(', ') || 'none'}. Outputs: ${e.outputs.join(', ') || 'none'}.`).join('\n')}`);
    }
    const found = proposals.filter((p) => !p.existing);
    if (found.length) blocks.push(`Actions already added for this document (use these too):\n${found.map((p) => `- ${p.name}: ${p.description}`).join('\n')}`);
    blocks.push(`Steps:\n${slice.map((x, i) => `${from + i + 1}. [${x.procedure}] ${x.step.label} (verb: ${x.step.verb || 'none'})`).join('\n')}`);

    const answer = await model<{ actions: { name: string; description: string }[]; assignments: { step: number; action: string }[] }>(
      { system: ACT_SYS, user: blocks.join('\n\n'), schema: ACT_SCHEMA, schemaName: 'actions' }, cfg);
    if (!answer.ok) {
      failures.push({ stage: 'actions', pieceId: `steps ${from + 1}-${from + slice.length}`, reason: answer.reason });
    } else {
      for (const a of answer.value.actions) if (a.name.trim() !== '') propose(a.name, a.description);
      const seen = new Set<number>();
      for (const a of answer.value.assignments) {
        const x = numbered[a.step - 1];
        if (!x || a.step <= from || a.step > from + slice.length || seen.has(a.step) || a.action.trim() === '') continue;
        seen.add(a.step);
        // A name the model used without listing it is still its choice: it becomes an action of its own.
        assignments.push({ stepId: x.step.id, actionName: propose(a.action, '').name });
      }
    }
    onProgress?.(b + 1, batches);
  }
  return { proposals, assignments, failures };
}

/**
 * Builds the draft's actions in code. Existing actions keep their own parameters; a new action's inputs are
 * the kinds of value its steps carry. A step nothing was chosen for gets an action named from its verb.
 */
export function buildActions(
  proposals: Proposal[], assignments: Assignment[], procedures: Procedure[], existing: ExistingAction[], newLibraryName: string,
): { actions: DraftAction[]; steps: DraftStep[]; assignments: Assignment[] } {
  const existingByKey = new Map<string, ExistingAction>();
  for (const e of existing) if (!existingByKey.has(nameKey(e.name))) existingByKey.set(nameKey(e.name), e);
  const proposalByKey = new Map<string, Proposal>();
  for (const p of proposals) if (!proposalByKey.has(nameKey(p.name))) proposalByKey.set(nameKey(p.name), p);
  const assigned = new Map(assignments.map((a) => [a.stepId, a.actionName]));

  const allSteps = procedures.flatMap((p) => [...p.steps].sort((a, b) => a.order - b.order));
  const use = new Map<string, { rawName: string; steps: DraftStep[] }>();
  const keyOfStep = new Map<string, string>();
  const invented = new Set<string>();
  for (const s of allSteps) {
    const name = assigned.get(s.id);
    let key = name === undefined ? undefined : nameKey(name);
    let rawName = name ?? '';
    if (key === undefined || !(existingByKey.has(key) || proposalByKey.has(key))) {
      rawName = s.verb.trim() || 'Unassigned';
      key = nameKey(rawName);
      invented.add(s.id);
    }
    if (!use.has(key)) use.set(key, { rawName: proposalByKey.get(key)?.name ?? rawName, steps: [] });
    use.get(key)!.steps.push(s);
    keyOfStep.set(s.id, key);
  }

  const actions = new Map<string, DraftAction>();
  for (const [key, { rawName, steps }] of use) {
    const e = existingByKey.get(key);
    if (e) {
      actions.set(key, {
        name: e.name, description: e.description, isNew: false, library: e.library, marks: [], ...(e.oid ? { oid: e.oid } : {}),
        inputs: e.inputs.map((name) => ({ name, kind: kindOfName(name), description: '' })),
        outputs: e.outputs.map((name) => ({ name, kind: kindOfName(name), description: '' })),
      });
      continue;
    }
    const name = normaliseName(rawName);
    const { inputs, outputs, review } = newActionParams(steps);
    const marks: DraftAction['marks'] = [];
    if (name.toLowerCase() !== rawName.replace(/[^A-Za-z0-9]+/g, '').toLowerCase()) marks.push('renamed');
    if (review) marks.push('review_params');
    actions.set(key, { name, description: proposalByKey.get(key)?.description ?? '', isNew: true, library: newLibraryName, inputs, outputs, marks });
  }

  const outSteps = allSteps.map((s) => {
    const action = actions.get(keyOfStep.get(s.id)!)!;
    const marks: StepMark[] = s.marks.filter((m) => m !== 'new_action' && m !== 'not_placed');
    if (invented.has(s.id)) marks.push('new_action');
    if (placeValues(s, action).notPlaced.length > 0) marks.push('not_placed');
    return { ...s, marks };
  });
  return {
    actions: [...actions.values()],
    steps: outSteps,
    assignments: allSteps.map((s) => ({ stepId: s.id, actionName: actions.get(keyOfStep.get(s.id)!)!.name })),
  };
}
