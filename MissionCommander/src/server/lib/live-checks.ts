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

// The Why? button's live checks: whether the engine answers, and how the waiting actions are doing
// on their servers. All at once, each bounded by engine-client.
import type { ActionCheck, LiveChecks, RunFacts } from 'mission-control-db';
import { engineCheckAction, engineHealthy } from './engine-client';

/** More waiting actions than this are shown as "not checked". */
const MAX_ACTION_CHECKS = 5;
/** The engine has nothing to do for these, so its health explains nothing. */
const ENGINE_NOT_NEEDED = new Set(['pending', 'completed', 'stopped', 'aborted', 'errored']);

/** With a step id, only that step's action is checked. */
export async function liveChecksFor(facts: RunFacts, stepInstanceId?: string): Promise<LiveChecks> {
  if (ENGINE_NOT_NEEDED.has(facts.summary.status)) return { engine: 'unchecked', actions: {} };
  const waiting = facts.steps.filter((s) => s.state === 'WAITING_ACTION' && s.actionDispatched
    && (stepInstanceId === undefined || s.id === stepInstanceId)).slice(0, MAX_ACTION_CHECKS);
  const [healthy, checks] = await Promise.all([
    engineHealthy(),
    Promise.all(waiting.map((s) => engineCheckAction(facts.summary.id, s.id))),
  ]);
  const actions: Record<string, ActionCheck> = {};
  waiting.forEach((s, i) => {
    const check = checks[i];
    if (check) actions[s.id] = check;
  });
  return { engine: healthy ? 'ok' : 'down', actions };
}
