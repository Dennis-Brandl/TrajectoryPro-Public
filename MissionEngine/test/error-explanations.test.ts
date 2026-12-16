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

// Commander's Why? button recognizes these failures by their wording. If one of these tests fails,
// a message changed here: change mission-control-db/src/diagnosis/explain-error.ts with it.
import { expect, test, vi } from 'vitest';
import { explainError, failedFinding } from 'mission-control-db/src/diagnosis/explain-error';
import { childFailureMessage } from '../src/core/transition.js';
import { httpActionInvoker } from '../src/actions/invoker.js';
import {
  ActionInvokeFailed, ActionServerNotAllowed, ACTIONS_KEY_REJECTED_MESSAGE, BROKER_TOKEN_REJECTED_MESSAGE, type ActionClient,
} from '../src/actions/client.js';

const ctx = {
  workCenterId: 'wc-1', environmentOid: 'env', actionOid: 'act', workflowInstanceId: 'wi-1', stepInstanceId: 'si-1', stepOid: 's-1',
  inputParameters: [], matching: 'strict', environmentName: 'Plant', actionName: 'Heat',
};
async function beginError(client: object, server: string | null, over: object = {}): Promise<string> {
  const r = await httpActionInvoker(client as unknown as ActionClient, async () => server).begin({ ...ctx, ...over } as never);
  if (r.ok) throw new Error('expected a failure');
  return r.error;
}
const rejecting = (err: Error) => ({ invoke: vi.fn(async () => { throw err; }) });

test('refused tokens and keys are explained', () => {
  expect(explainError(BROKER_TOKEN_REJECTED_MESSAGE)).not.toBeNull();
  expect(explainError(ACTIONS_KEY_REJECTED_MESSAGE)).not.toBeNull();
});
test('an unbound environment is explained', async () => {
  expect(explainError(await beginError({}, null))).not.toBeNull();
});
test('a server outside the allowlist is explained', async () => {
  expect(explainError(await beginError(rejecting(new ActionServerNotAllowed('http://x')), 'http://x'))).not.toBeNull();
});
test('an unknown action is explained', async () => {
  expect(explainError(await beginError(rejecting(new ActionInvokeFailed(404, 'no')), 'http://x'))).not.toBeNull();
});
test('a failed match by name is explained', async () => {
  const client = { capabilities: async () => ({ environments: [] }), invalidateCapabilities: () => {} };
  expect(explainError(await beginError(client, 'http://x', { matching: 'loose' }))).not.toBeNull();
});
test('a failure passed up from a child workflow is explained', () => {
  const text = childFailureMessage('ERROR', 'Sauce', 'Heat', 'action aborted');
  expect(explainError(text)).not.toBeNull();
  expect(failedFinding('Make Sauce', text, {}).details[0]).toBe('It failed at step Heat of the child workflow Sauce.');
});
