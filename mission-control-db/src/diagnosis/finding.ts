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

// Shared by the rules of Commander's Why? button.
import type { ControlEventView } from '../dao/control-events.js';
import type { Finding, FindingCode } from './types.js';

export function finding(code: FindingCode, title: string, over: Partial<Finding> = {}): Finding {
  return {
    code, title, stepInstanceId: null, stepName: null, details: [], suggestions: [], since: null, until: null,
    values: [], errorText: null, runs: [], ...over,
  };
}

/** Who asked for the latest stop or abort; null when none is recorded. */
export function requestText(events: ControlEventView[], verb: 'stop' | 'abort'): string | null {
  const e = [...events].reverse().find((x) => x.verb === verb && x.effect !== 'skip_cleanup');
  return e ? `${e.actorName} asked for the ${verb}${e.stepName ? `, in step ${e.stepName}` : ''}.` : null;
}
