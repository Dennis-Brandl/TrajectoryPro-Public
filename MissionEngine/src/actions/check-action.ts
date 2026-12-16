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

// Commander's Why? button (spec 2026-12-15): ask a waiting step's action server how its action is
// doing, now. One read through the ordinary client, so the allowlist, trust mode and credentials
// apply. Never a command, and nothing is written.
import { and, eq } from 'drizzle-orm';
import type { ActionCheck } from 'mission-control-db/src/diagnosis/types';
import { stepInstance } from 'mission-control-db/src/db/schema/index';
import type { EngineDeps } from '../config.js';
import type { Db } from '../db.js';
import {
  ActionInstanceLost, ActionServerNotAllowed, ActionsKeyRejected, ActionStatusFailed, BrokerTokenRejected,
} from './client.js';

/** Commander waits 4 s for the whole answer, so a silent server is given up on before that. */
export const CHECK_TIMEOUT_MS = 3_000;
const MAX_MESSAGE = 500;

class NoAnswer extends Error {}

function within<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout;
  const limit = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new NoAnswer(`no answer within ${ms / 1000} seconds`)), ms);
  });
  return Promise.race([work, limit]).finally(() => clearTimeout(timer));
}

function messageOf(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  // Node's fetch says only "fetch failed"; the reason is in its cause.
  const cause = err.cause instanceof Error && err.cause.message ? `: ${err.cause.message}` : '';
  return `${err.message}${cause}`.slice(0, MAX_MESSAGE);
}

function failureOf(err: unknown): ActionCheck {
  const message = messageOf(err);
  if (err instanceof ActionInstanceLost) return { result: 'lost', message };
  if (err instanceof ActionServerNotAllowed || err instanceof BrokerTokenRejected || err instanceof ActionsKeyRejected) return { result: 'refused', message };
  if (err instanceof ActionStatusFailed) {
    if (err.status === 401 || err.status === 403) return { result: 'refused', message };
    // A gateway in front of the server answers these when the server itself does not.
    if (err.status < 502 || err.status > 504) return { result: 'failing', message };
  }
  return { result: 'unreachable', message };
}

/** null when the step does not belong to the run. */
export async function checkAction(
  db: Db, deps: EngineDeps, instanceId: string, stepInstanceId: string, timeoutMs = CHECK_TIMEOUT_MS,
): Promise<ActionCheck | null> {
  const read = async () => (await db.select({
    state: stepInstance.state, serverUri: stepInstance.actionServerUri, actionId: stepInstance.actionInstanceId,
  }).from(stepInstance).where(and(eq(stepInstance.id, stepInstanceId), eq(stepInstance.workflowInstanceId, instanceId))))[0];
  const step = await read();
  if (!step) return null;
  const { client } = deps.invoker;
  if (!client || !step.serverUri || !step.actionId) return { result: 'not_sent', message: 'the action has not been sent' };
  try {
    const { state } = await within(client.getInstance(step.serverUri, step.actionId), timeoutMs);
    return { result: 'answering', state };
  } catch (err) {
    const check = failureOf(err);
    // The engine removes a finished action from its server, so "unknown" may only mean "just done".
    if (check.result === 'lost' && (await read())?.state !== step.state) return { result: 'answering', state: 'COMPLETED' };
    return check;
  }
}
