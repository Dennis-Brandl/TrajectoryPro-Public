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

// Measurement for the plan's Task 1 step 3: with an existing action list supplied, how many steps of the
// recorded memo reuse it and how many new actions are proposed. Needs the model server running.
//   npx tsx scripts/measure-reuse.ts [model]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../src/config.ts';
import { askModel } from '../src/model/client.ts';
import { buildActions, mapActions } from '../src/stages/actions.ts';
import { valueKind } from '../src/stages/steps.ts';
import type { ExistingAction, Procedure } from '../src/types.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const rec = JSON.parse(fs.readFileSync(path.join(here, '..', 'test', 'fixtures', 'answers', 'actions-memo.json'), 'utf8'));
const cfg = loadConfig({ ...process.env, BUZZ_MODEL: process.argv[2] ?? process.env.BUZZ_MODEL });
const names = [...new Set(rec.steps.map((s: any) => s.procedure))] as string[];
const procedures: Procedure[] = names.map((name, pi) => ({
  id: `proc${pi + 1}`, name, sectionIds: [], relations: [], structureNotResolved: false,
  steps: rec.steps.filter((s: any) => s.procedure === name).map((s: any, i: number) => ({
    id: `proc${pi + 1}-${i + 1}`, procedureId: `proc${pi + 1}`, paragraphId: '', order: i + 1, sourceQuote: s.source_quote, verb: s.verb, label: s.summary,
    equipment: s.equipment, materials: s.materials, values: s.parameters.map((p: any) => ({ kind: valueKind(p.name, p.value), ...p })),
    endCondition: s.ends_when, precondition: s.only_if, marks: [],
  })),
}));
const existing: ExistingAction[] = [
  { library: 'Plant Standard', name: 'Charge', description: 'Add a material to a vessel.', inputs: ['Material', 'Amount'], outputs: ['ActualAmount'] },
  { library: 'Plant Standard', name: 'Heat', description: 'Heat a vessel to a temperature.', inputs: ['TargetTemperature'], outputs: ['FinalTemperature'] },
  { library: 'Plant Standard', name: 'Hold', description: 'Hold a vessel at its conditions for a time.', inputs: ['Duration'], outputs: ['ActualDuration'] },
  { library: 'Plant Standard', name: 'Transfer', description: 'Move the contents of one vessel to another.', inputs: ['Destination'], outputs: ['Result'] },
];
const started = Date.now();
const mapped = await mapActions(procedures, existing, 'Buzz - Memo', askModel, cfg);
const built = buildActions(mapped.proposals, mapped.assignments, procedures, existing, 'Buzz - Memo');
const reused = built.assignments.filter((a) => built.actions.find((x) => x.name === a.actionName && !x.isNew));
console.log(`model ${cfg.model}: ${Math.round((Date.now() - started) / 1000)} s, failures ${JSON.stringify(mapped.failures)}`);
console.log(`steps ${built.steps.length}, assigned by the model ${mapped.assignments.length}, on existing actions ${reused.length}`);
for (const a of built.actions) console.log(`  ${a.isNew ? 'new     ' : 'existing'} ${a.name} x${built.assignments.filter((x) => x.actionName === a.name).length} inputs: ${a.inputs.map((p) => p.name).join(', ')}`);
console.log(`steps marked: new_action ${built.steps.filter((s) => s.marks.includes('new_action')).length}, not_placed ${built.steps.filter((s) => s.marks.includes('not_placed')).length}`);
