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

// What a recorded failure means and what to do about it (Commander's Why? button). Failures are
// recognized by the wording the Mission Engine writes; MissionEngine/test/error-explanations.test.ts
// fails when that wording changes.
import type { Finding } from './types.js';
import { finding } from './finding.js';

export type ErrorExplanation = { cause: string; suggestions: string[] };

const BINDING = 'Check the environment\'s binding: the environment\'s Overview, under Action server (Mission System Commander).';

const RULES: { pattern: RegExp; explanation: ErrorExplanation }[] = [
  // First: a script's own message may contain any words.
  { pattern: /^RUNTIME_ERROR:/, explanation: {
    cause: 'The script or action reported this error itself.',
    suggestions: ['Read the message: it comes from the author of the script or action.', 'Check the values the step was given, then start a new run.'],
  } },
  { pattern: /^No action server is bound for environment /, explanation: {
    cause: 'This work center has no action server for the environment the step uses.',
    suggestions: ['Set one on the environment\'s Overview, under Action server (Mission System Commander). Then start a new run.'],
  } },
  { pattern: /^Action server is not in the allowlist/, explanation: {
    cause: 'The action server is not on the list of allowed servers.',
    suggestions: ['Ask an administrator to add it in Settings, under Action server trust. Then start a new run.'],
  } },
  { pattern: /^Mission Broker refused the call/, explanation: {
    cause: 'The engine and Mission Broker do not share the same token.',
    suggestions: ['Ask whoever looks after the server to set the same MISSION_BROKER_TOKEN for both and restart them.', BINDING],
  } },
  { pattern: /^Mission Autopilot refused the call/, explanation: {
    cause: 'The engine and Mission Autopilot do not share the same key.',
    suggestions: ['Ask whoever looks after the server to set the same ACTIONS_API_KEY for both and restart them.', BINDING],
  } },
  { pattern: /^loose match: /, explanation: {
    cause: 'The engine looks actions up by name here, and the action server has no single action that fits.',
    suggestions: ['Compare the environment, action and input names in the workflow with those on the action server.', BINDING],
  } },
  { pattern: /^\S+ has no action "/, explanation: {
    cause: 'The action server does not have this action.',
    suggestions: ['Check that the action is on that server, in the version the workflow uses.', BINDING],
  } },
  { pattern: /^action aborted$/, explanation: {
    cause: 'The action was aborted on its action server.',
    suggestions: ['Look at the action on its server, such as Mission Autopilot, to see who or what aborted it.'],
  } },
  { pattern: /^(action timed out|Script time limit \(|Error: Script execution timed out after )/, explanation: {
    cause: 'It did not finish within its time limit.',
    suggestions: ['Check why it took so long.', 'If it needs more time, ask the workflow\'s author to raise the limit.'],
  } },
];

/** What the engine puts before a failure it passes up from a child workflow; once per level. */
const FROM_CHILD = /^Uncaught \S+ in child workflow '(.*?)' at step '(.*?)'(?:: |$)/;

/** The failure itself, and the innermost child workflow and step it happened in. */
function unwrap(text: string): { text: string; workflow: string | null; step: string | null } {
  const out: ReturnType<typeof unwrap> = { text, workflow: null, step: null };
  for (let m = FROM_CHILD.exec(out.text); m; m = FROM_CHILD.exec(out.text)) {
    out.workflow = m[1]!;
    out.step = m[2]!;
    out.text = out.text.slice(m[0].length);
  }
  return out;
}

/** The cause of a recorded failure; null when its wording is not known. */
export function explainError(text: string): ErrorExplanation | null {
  const inner = unwrap(text).text;
  return RULES.find((r) => r.pattern.test(inner))?.explanation ?? null;
}

/** A failed step, with its cause when that is known and the original text always. */
export function failedFinding(stepName: string, error: string | null, over: Partial<Finding>): Finding {
  const known = error ? explainError(error) : null;
  const from = error ? unwrap(error) : null;
  const where = from?.step ? [`It failed at step ${from.step} of the child workflow ${from.workflow}.`] : [];
  return finding('failed', `${stepName} failed.`, {
    details: [...where, ...(known ? [known.cause] : [])], suggestions: known?.suggestions ?? [], errorText: error, stepName, ...over,
  });
}
