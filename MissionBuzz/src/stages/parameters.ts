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

import type { ActionParam, DraftAction, DraftStep, ValueKind } from '../types.ts';

/** Letters and digits only, each word capitalised: "add layer" -> "AddLayer". A name that would start with a digit, or be empty, gets "Action" in front. */
export function normaliseName(name: string): string {
  const joined = name.split(/[^A-Za-z0-9]+/).filter(Boolean).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join('');
  return /^[A-Za-z]/.test(joined) ? joined : `Action${joined}`;
}
export const nameKey = (name: string): string => normaliseName(name).toLowerCase();

const KIND_BY_NAME: Record<string, ValueKind> = {
  material: 'Material', amount: 'Amount', targettemperature: 'TargetTemperature', temperature: 'TargetTemperature',
  duration: 'Duration', time: 'Duration', rate: 'Rate', speed: 'Speed', pressure: 'Pressure', destination: 'Destination',
  endcondition: 'EndCondition',
};
/** The kind an existing action's parameter stands for, judged by its name. */
export const kindOfName = (name: string): ValueKind => KIND_BY_NAME[nameKey(name)] ?? 'Other';

const INPUT_TEXT: Partial<Record<ValueKind, string>> = {
  Material: 'The material, or the materials of a mixture.',
  Amount: 'How much of the material, as the document writes it.',
  TargetTemperature: 'The temperature to reach or hold, with any tolerance.',
  Duration: 'How long the step lasts.',
  Rate: 'The rate of the feed or flow.',
  Speed: 'The agitation or running speed.',
  Pressure: 'The pressure to reach or the pressure limit.',
  Destination: 'Where the material goes.',
  EndCondition: 'The condition that ends the step.',
};
const MEASURED: [ValueKind, string, string][] = [
  ['Amount', 'ActualAmount', 'The amount actually used.'],
  ['TargetTemperature', 'FinalTemperature', 'The temperature at the end of the step.'],
  ['Duration', 'ActualDuration', 'How long the step actually took.'],
  ['Pressure', 'FinalPressure', 'The pressure at the end of the step.'],
];
const KIND_ORDER: ValueKind[] = ['TargetTemperature', 'Duration', 'Rate', 'Speed', 'Pressure', 'Destination'];

/** The parameters of a new action: the kinds of value its steps carry, from a fixed vocabulary, plus the standard outputs. */
export function newActionParams(steps: DraftStep[]): { inputs: ActionParam[]; outputs: ActionParam[]; review: boolean } {
  const inputs: ActionParam[] = [];
  const add = (name: string, kind: ValueKind, description: string): void => {
    if (!inputs.some((p) => p.name.toLowerCase() === name.toLowerCase())) inputs.push({ name, kind, description });
  };
  if (steps.some((s) => s.materials.length > 0)) {
    add('Material', 'Material', INPUT_TEXT.Material!);
    add('Amount', 'Amount', INPUT_TEXT.Amount!);
  }
  const kinds = new Set(steps.flatMap((s) => s.values.map((v) => v.kind)));
  for (const kind of KIND_ORDER) if (kinds.has(kind)) add(kind, kind, INPUT_TEXT[kind]!);
  let review = false;
  for (const v of steps.flatMap((s) => s.values)) {
    if (v.kind !== 'Other') continue;
    review = true;
    add(normaliseName(v.name), 'Other', `From the text: "${v.name}".`);
  }
  if (steps.some((s) => s.endCondition !== '')) add('EndCondition', 'EndCondition', INPUT_TEXT.EndCondition!);

  const outputs: ActionParam[] = [{ name: 'Result', kind: 'Other', description: 'How the step ended.' }];
  for (const [kind, name, description] of MEASURED) if (inputs.some((p) => p.kind === kind)) outputs.push({ name, kind, description });
  return { inputs, outputs, review };
}

/** The text each input of the step's action gets, and the values of the step that have no input to go in. */
export function placeValues(step: DraftStep, action: Pick<DraftAction, 'inputs'>): { placed: Record<string, string>; notPlaced: string[] } {
  const placed: Record<string, string> = {};
  const notPlaced: string[] = [];
  const put = (input: ActionParam | undefined, label: string, value: string): void => {
    if (value === '') return;
    if (!input) { notPlaced.push(`${label}: ${value}`); return; }
    placed[input.name] = placed[input.name] ? `${placed[input.name]}; ${value}` : value;
  };
  const ofKind = (kind: ValueKind): ActionParam | undefined => action.inputs.find((p) => p.kind === kind);

  // A mixture is one step: its materials and their amounts are joined.
  put(ofKind('Material'), 'Material', step.materials.map((m) => m.name).join(' + '));
  put(ofKind('Amount'), 'Amount', step.materials.map((m) => m.amount).filter((a) => a !== '').join(' + '));
  for (const v of step.values) {
    const input = v.kind === 'Other' ? action.inputs.find((p) => nameKey(p.name) === nameKey(v.name)) : ofKind(v.kind);
    put(input, v.kind === 'Other' ? v.name : v.kind, v.value);
  }
  put(ofKind('EndCondition'), 'EndCondition', step.endCondition);
  return { placed, notPlaced };
}
