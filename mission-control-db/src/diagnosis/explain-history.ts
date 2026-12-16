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

// Why a finished run ended as it did (Commander's Why? button), from its history record. Pure.
import type { RuntimeHistoryDetail } from '../dao/runtime-history.js';
import { failedFinding } from './explain-error.js';
import { finding, requestText } from './finding.js';
import type { Finding } from './types.js';

/** One finding for a run that failed, or was stopped or aborted; none for a completed run. */
export function explainHistory(d: RuntimeHistoryDetail): Finding[] {
  if (d.finalState === 'stopped' || d.finalState === 'aborted') {
    const request = requestText(d.controlEvents, d.finalState === 'stopped' ? 'stop' : 'abort');
    return [finding(d.finalState, `This run was ${d.finalState}.`, { details: [request ?? 'No request by a person is recorded for it.'] })];
  }
  if (d.finalState !== 'errored') return [];
  const failed = d.stepRuns.filter((r) => r.result === 'failed');
  // A child workflow's failure also fails the step that started it: the step inside is the cause.
  const inside = failed.filter((r) => r.stepType !== 'WORKFLOW PROXY');
  const last = (inside.length > 0 ? inside : failed)
    .reduce<(typeof failed)[number] | null>((a, b) => (a && a.finishedAt > b.finishedAt ? a : b), null);
  return last
    ? [failedFinding(last.stepName, last.error, { since: last.finishedAt.toISOString(), stepInstanceId: last.stepInstanceId })]
    : [finding('failed', 'This run failed.', { details: ['No failed step is recorded for it.'], suggestions: ['Look at the trace of this run.'] })];
}
