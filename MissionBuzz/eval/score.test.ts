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
import type { DraftAction, DraftStep, JobResult } from '../src/types.ts';
import { scoreItem, type Expected } from './score.ts';

const step = (proc: string, n: number, marks: DraftStep['marks'] = []): DraftStep => ({
  id: `${proc}-${n}`, procedureId: proc, paragraphId: 'p1-1', order: n, sourceQuote: 'q', verb: 'v', label: 'l', equipment: '', materials: [], values: [], endCondition: '', precondition: '', marks,
});
const action = (name: string, isNew = true): DraftAction => ({ name, description: '', isNew, library: isNew ? 'New' : 'Old', inputs: [], outputs: [], marks: [] });
const result = (): JobResult => ({
  document: { fileName: 'x.pdf', pageCount: 1, sections: [], setAside: [] },
  procedures: [
    { id: 'proc1', name: 'Quick Release Grease', sectionIds: [], structureNotResolved: false,
      steps: [step('proc1', 1), step('proc1', 2, ['check_wording']), step('proc1', 3), step('proc1', 4, ['extract_failed'])],
      relations: [{ kind: 'decision', beforeStepId: 'proc1-4', question: 'OK?', optional: false }, { kind: 'parallel', stepId: 'proc1-3', withStepId: 'proc1-2' }, { kind: 'parallel', stepId: 'proc1-2', withStepId: 'proc1-1' }] },
    { id: 'proc2', name: 'Other', sectionIds: [], structureNotResolved: false, steps: [step('proc2', 1)], relations: [] },
  ],
  actions: [action('AddMaterial'), action('HeatReactor'), action('Mix', false), action('Polish'), action('Unused', false)],
  assignments: [['proc1-1', 'AddMaterial'], ['proc1-2', 'HeatReactor'], ['proc1-3', 'Mix'], ['proc1-4', 'Polish'], ['proc2-1', 'Mix']].map(([stepId, actionName]) => ({ stepId, actionName })),
  resources: [{ name: 'Weigh Tank', rule: 'binary exclusive use', sourceQuote: '', page: 1 }, { name: 'Forklift', rule: 'binary exclusive use', sourceQuote: '', page: 1 }],
  failures: [], timings: { extract: 500, steps: 61_400, assemble: 100 },
});
const expected: Expected = {
  procedures: [{ name: 'quick release', steps: [3, 6], phases: ['Charge', 'Heat', 'Agitate', 'Transfer'], decisions: 1, parallel: 1 }, { name: 'Missing One', steps: [1, 2], phases: [], decisions: 0, parallel: 0 }],
  resources: ['weigh tank', 'Reactor'], reuse: ['Mix', 'Add Layer'],
};

describe('scoreItem', () => {
  const s = scoreItem(result(), expected, 'memo');
  it('matches procedures by name and counts steps against the range', () => {
    expect(s.item).toBe('memo');
    expect(s.procedures[0]).toMatchObject({ name: 'quick release', found: true, stepsFound: 4, stepsInRange: true });
    expect(s.procedures[1]).toMatchObject({ name: 'Missing One', found: false, stepsFound: 0, stepsInRange: false, phasesMissing: [] });
  });
  it('gives the share of steps whose words were found in the document', () => {
    expect(s.procedures[0].quotesVerbatimPct).toBe(50);
  });
  it('matches phases without regard to case, with synonyms, and lists missing and extra ones', () => {
    expect(s.procedures[0].phasesMatched).toEqual(['Charge', 'Heat', 'Agitate']);
    expect(s.procedures[0].phasesMissing).toEqual(['Transfer']);
    expect(s.procedures[0].phasesExtra).toEqual(['Polish']);
  });
  it('counts decisions and parallel activities found', () => {
    expect(s.procedures[0]).toMatchObject({ decisionsFound: 1, parallelFound: 2, decisionsExpected: 1, parallelExpected: 1 });
  });
  it('matches resources and reused actions, and adds up the time', () => {
    expect(s.resourcesMatched).toEqual(['weigh tank']);
    expect(s.resourcesMissing).toEqual(['Reactor']);
    expect(s.resourcesExtra).toEqual(['Forklift']);
    expect(s.reuseMatched).toEqual(['Mix']);
    expect(s.reuseMissing).toEqual(['Add Layer']);
    expect(s.seconds).toBe(62);
  });
  it('treats a multi-word phase as matched only when every word is in the action name', () => {
    const r = result();
    r.actions.push(action('Add Layer', false));
    r.assignments[0].actionName = 'Add Layer';
    const got = scoreItem(r, { procedures: [{ name: 'quick', steps: [1, 9], phases: ['Add Layer', 'Add Inclusion'], decisions: 0, parallel: 0 }], resources: [] });
    expect(got.procedures[0].phasesMatched).toEqual(['Add Layer']);
    expect(got.procedures[0].phasesMissing).toEqual(['Add Inclusion']);
    expect(got.reuseMatched).toEqual([]);
  });
});
