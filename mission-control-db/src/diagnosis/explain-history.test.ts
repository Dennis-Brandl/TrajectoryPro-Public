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

import { describe, expect, test } from 'vitest';
import { explainHistory } from './explain-history.js';
import type { RuntimeHistoryDetail } from '../dao/runtime-history.js';

const AT = '2026-12-15T10:00:00.000Z';
const ran = (stepName: string, over: object = {}) => ({
  id: `r-${stepName}`, stepInstanceId: `id-${stepName}`, stepName, stepType: 'ACTION PROXY', result: 'failed', error: `${stepName} broke`, finishedAt: new Date(AT), ...over,
});
const detail = (over: object) => ({ finalState: 'errored', finishedAt: new Date(AT), stepRuns: [], controlEvents: [], ...over }) as unknown as RuntimeHistoryDetail;

describe('explainHistory', () => {
  test('a failed run names its last failed step and keeps the error text', () => {
    const out = explainHistory(detail({ stepRuns: [ran('Mix', { finishedAt: new Date('2026-12-15T09:00:00Z') }), ran('Heat', { error: 'action aborted' }), ran('Rest', { result: 'completed', error: null })] }));
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ code: 'failed', title: 'Heat failed.', stepName: 'Heat', errorText: 'action aborted', since: AT });
    expect(out[0]!.details[0]).toMatch(/aborted on its action server/i);
  });
  test('a failed child workflow names the step inside it', () => {
    const out = explainHistory(detail({ stepRuns: [ran('Stir'), ran('Make Sauce', { stepType: 'WORKFLOW PROXY', finishedAt: new Date('2026-12-15T11:00:00Z') })] }));
    expect(out[0]!.stepName).toBe('Stir');
  });
  test('a failed run without a step record says so', () => {
    expect(explainHistory(detail({}))[0]).toMatchObject({ code: 'failed', title: 'This run failed.', errorText: null });
  });
  test.each([['stopped', 'stop'], ['aborted', 'abort']])('a run that was %s names who asked', (finalState, verb) => {
    const controlEvents = [{ at: AT, verb, effect: 'request', actorName: 'Ann', stepName: 'Mix' }];
    expect(explainHistory(detail({ finalState, controlEvents }))[0]).toMatchObject({ code: finalState, title: `This run was ${finalState}.`, details: [`Ann asked for the ${verb}, in step Mix.`] });
  });
  test('an ended run with no recorded request says so', () => {
    expect(explainHistory(detail({ finalState: 'aborted' }))[0]!.details).toEqual(['No request by a person is recorded for it.']);
  });
  test('a completed run needs no explanation', () => {
    expect(explainHistory(detail({ finalState: 'completed' }))).toEqual([]);
  });
});
