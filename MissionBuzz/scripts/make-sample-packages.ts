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

// Writes sample packages (no model needed) into a folder, for scripts/import-check.cts.
//   npx tsx scripts/make-sample-packages.ts <folder>
import fs from 'node:fs';
import path from 'node:path';
import { assemblePackage } from '../src/assemble/assemble.ts';
import { validatePackage } from '../src/assemble/validate.ts';
import { kindOfName } from '../src/stages/parameters.ts';
import type { DraftAction, DraftStep, JobResult } from '../src/types.ts';

const out = path.resolve(process.argv[2] ?? 'out');
fs.mkdirSync(out, { recursive: true });

const step = (n: number, label: string, quote: string, over: Partial<DraftStep> = {}): DraftStep => ({
  id: `proc1-${n}`, procedureId: 'proc1', paragraphId: 'p1-1', order: n, sourceQuote: quote, verb: label.split(' ')[0].toLowerCase(), label,
  equipment: '', materials: [], values: [], endCondition: '', precondition: '', marks: [], ...over,
});
const action = (name: string, inputs: string[], over: Partial<DraftAction> = {}): DraftAction => ({
  name, description: `${name}.`, isNew: true, library: 'Buzz - Sample', marks: [],
  inputs: inputs.map((i) => ({ name: i, kind: kindOfName(i), description: `${i}.` })),
  outputs: [{ name: 'Result', kind: 'Other', description: 'How the step ended.' }], ...over,
});
const steps = [
  step(1, 'Heat water to 85°C', 'Put 20 kg of water in the kettle and heat it to 85°C', { values: [{ kind: 'TargetTemperature', name: 'TargetTemperature', value: '85°C' }] }),
  step(2, 'Add sugar', 'Add 30 kg of sugar', { materials: [{ name: 'sugar', amount: '30 kg' }] }),
  step(3, 'Agitate', 'agitate for at least 10 minutes', { marks: ['check_wording'] }),
  step(4, 'Cool the syrup', 'Cool the syrup until the temperature drops below 40°C'),
  step(5, 'Add flavour', 'Add flavour if desired', { precondition: 'if desired' }),
  step(6, 'Transfer to holding tank', 'Transfer the syrup to the holding tank if the lab approves the sample', { precondition: 'the lab approves the sample' }),
];
const result: JobResult = {
  document: { fileName: 'sample.pdf', pageCount: 1, setAside: [], sections: [{ id: 's1', heading: 'Syrup', class: 'procedure', paragraphs: [{ id: 'p1-1', page: 1, text: '', fromTable: false }] }] },
  procedures: [{ id: 'proc1', name: 'Syrup', sectionIds: ['s1'], steps, structureNotResolved: false, relations: [
    { kind: 'parallel', stepId: 'proc1-3', withStepId: 'proc1-2' },
    { kind: 'decision', beforeStepId: 'proc1-5', question: 'Add flavour?', optional: true },
    { kind: 'decision', beforeStepId: 'proc1-6', question: 'The lab approves the sample?', optional: false },
  ] }],
  actions: [action('Heat', ['TargetTemperature']), action('AddMaterial', ['Material', 'Amount']), action('Agitate', []), action('Cool', []),
    action('Transfer', [], { isNew: false, library: 'Kitchen Action Library' })],
  assignments: [['proc1-1', 'Heat'], ['proc1-2', 'AddMaterial'], ['proc1-3', 'Agitate'], ['proc1-4', 'Cool'], ['proc1-5', 'AddMaterial'], ['proc1-6', 'Transfer']].map(([stepId, actionName]) => ({ stepId, actionName })),
  resources: [{ name: 'Kettle', rule: 'binary exclusive use', sourceQuote: 'Only one batch may use the kettle at a time.', page: 1 }, { name: 'Cooling Room', rule: 'countable use with pool limits', limit: 2, sourceQuote: 'No more than two batches in the cooling room.', page: 1 }],
  failures: [], timings: {},
};
const names = { actionLibrary: 'Buzz - Sample', environmentLibrary: 'Buzz - Sample', environment: 'Buzz - Sample' };
for (const draftName of ['Buzz Sample Syrup']) {
  const { zip, fileName } = await assemblePackage(result, 'proc1', { ...names, draftName });
  const problems = await validatePackage(zip);
  if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
  fs.writeFileSync(path.join(out, fileName), zip);
  console.log(path.join(out, fileName));
}
