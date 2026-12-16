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

// Commander's Why? button (spec 2026-12-15): what a run or step is waiting on, or why it failed.
// Wire shape, types only. Instants are ISO strings; the browser formats them.

export type FindingCode =
  | 'finished' | 'unknown' | 'running'
  | 'no_eligible_member' | 'eligible_offline' | 'unclaimed' | 'claimant_absent' | 'with_operator'
  | 'resource_held' | 'resource_queue' | 'sync_partner'
  | 'gate_timer' | 'gate_condition' | 'gate_stopping_action' | 'script_repeating' | 'properties_pending'
  | 'action_sending' | 'action_running' | 'action_unreachable' | 'action_refused' | 'action_lost'
  | 'child_running' | 'join_waiting'
  | 'not_started' | 'queued' | 'engine_down' | 'pausing' | 'paused' | 'resuming' | 'stopping' | 'cleanup'
  | 'failed' | 'stopped' | 'aborted';

export type Finding = {
  code: FindingCode;
  stepInstanceId: string | null;
  stepName: string | null;
  /** One sentence: the cause. */
  title: string;
  /** The facts behind it. */
  details: string[];
  /** What the user can do; buttons are named exactly as labelled. */
  suggestions: string[];
  since: string | null;
  until: string | null;
  /** The input values a gate used at its last check. */
  values: { name: string; value: string }[];
  /** The original error, unchanged. */
  errorText: string | null;
  /** Other runs named above, for links. */
  runs: { id: string; label: string }[];
};

export type Diagnosis = { checkedAt: string; findings: Finding[] };

/** What the engine found when it asked a step's action server just now. */
export type ActionCheck =
  | { result: 'answering'; state: string }
  | { result: 'unreachable' | 'failing' | 'refused' | 'lost' | 'not_sent'; message: string };

export type LiveChecks = {
  engine: 'ok' | 'down' | 'unchecked';
  /** By step instance id. A missing entry means the server was not checked. */
  actions: Record<string, ActionCheck>;
};
