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
import { explainError, failedFinding } from './explain-error.js';

describe('explainError', () => {
  test.each([
    ['No action server is bound for environment "Plant" in this work center. Set it in Mission Commander under the work center\'s environment bindings.', /no action server/i],
    ['Action server is not in the allowlist: "http://x". Add its origin under Mission Commander → Settings.', /allowed/i],
    ['Mission Broker refused the call: the engine\'s MISSION_BROKER_TOKEN does not match', /token/i],
    ['Mission Autopilot refused the call: the engine\'s ACTIONS_API_KEY does not match', /key/i],
    ['http://x has no action "Heat" for environment "Plant". Check this environment\'s binding in this work center.', /does not have this action/i],
    ['loose match: no environment named "Plant" on the action server. Check this environment\'s binding in this work center.', /by name/i],
    ['loose match: action "Heat" is missing input parameter(s): Temp', /by name/i],
    ['action aborted', /aborted on its action server/i],
    ['action timed out', /time limit/i],
    ['Script time limit (30 s) reached', /time limit/i],
    ['Error: Script execution timed out after 5000ms', /time limit/i],
  ])('%s', (text, cause) => {
    const e = explainError(text);
    expect(e?.cause).toMatch(cause);
    expect(e!.suggestions.length).toBeGreaterThan(0);
  });
  test('an error of the script itself is said to be the script\'s, whatever words it uses', () => {
    expect(explainError('RUNTIME_ERROR: ActionFailed: No lot \'NO-SUCH-LOT\'')?.cause).toBe('The script or action reported this error itself.');
    expect(explainError('RUNTIME_ERROR: loose match: action timed out')?.cause).toBe('The script or action reported this error itself.');
  });
  test('a failure inside child workflows is explained by the step it happened in', () => {
    const inner = 'Uncaught TIMEOUT in child workflow \'Reduce\' at step \'Heat\': action timed out';
    const text = `Uncaught TIMEOUT in child workflow 'Cook's Sauce' at step 'Boil': ${inner}`;
    expect(explainError(text)?.cause).toMatch(/time limit/i);
    expect(failedFinding('Make Sauce', text, {})).toMatchObject({ title: 'Make Sauce failed.', errorText: text });
    expect(failedFinding('Make Sauce', text, {}).details[0]).toBe('It failed at step Heat of the child workflow Reduce.');
    expect(explainError('Uncaught ERROR in child workflow \'A\' at step \'B\'')).toBeNull();
  });
  test('anything else is not explained', () => {
    expect(explainError('something else')).toBeNull();
    expect(explainError('')).toBeNull();
  });
});
