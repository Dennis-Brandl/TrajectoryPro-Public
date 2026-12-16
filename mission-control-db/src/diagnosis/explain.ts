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

// Commander's Why? button (spec 2026-12-15): from the facts of a run to the cause of a wait, in
// words. Pure: no database, no clock of its own. A cause is stated only from a recorded fact or a
// check made just now; anything else is `unknown`.
import { failedFinding } from './explain-error.js';
import type { RunFacts, StepFacts } from './facts.js';
import { finding, requestText } from './finding.js';
import type { ActionCheck, Finding, LiveChecks } from './types.js';

/** A queued run is normally picked up within a second or two. */
const QUEUED_LONG_MS = 30_000;
const ENDED = new Set(['COMPLETED', 'ABORTED', 'CANCELLED']);
const SERVER_ENDED = new Set(['COMPLETED', 'ABORTED', 'STOPPED', 'ERRORED']);
const COMMANDER = '(Mission System Commander)';
const RUN_ENDED = new Set(['completed', 'stopped', 'aborted', 'errored']);
/** The engine starts nothing new in these, so a step's own cause is only half the answer. */
const HELD: Record<string, string> = {
  paused: 'while the run is paused', pausing: 'while the run is paused', resuming: 'while the run is paused',
  stopping: 'while the run is ending', aborting: 'while the run is ending',
};

/** Where a commander frees a resource: shared ones per work center, a run's own ones on the run. */
const ENV_RESOURCES = `on the work center's Env Resources tab ${COMMANDER}`;
const RUN_RESOURCES = `under the run's Resources in the Runtime area ${COMMANDER}`;

/** Monitor and Control has no Assign… of its own. */
const ASSIGN = `use Assign… in the Runtime area or in Mission XO to give it to one of them ${COMMANDER}`;

const iso = (d: Date | null | undefined): string | null => (d ? new Date(d).toISOString() : null);
const nameOf = (s: Pick<StepFacts, 'stepName' | 'stepOid'>): string => s.stepName ?? s.stepOid;
const list = (names: string[], word: 'and' | 'or'): string =>
  names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} ${word} ${names[names.length - 1]}`;
const unfinished = (s: StepFacts): boolean => !ENDED.has(s.state) && s.state !== 'ERRORED';

const engineDown = (): Finding => finding('engine_down', 'The Mission Engine does not answer.', {
  details: ['The engine carries out every run. Nothing moves until it is back.'],
  suggestions: ['Start the Mission Engine, or ask whoever looks after the server. The run continues by itself afterwards.'],
});

/** The unfinished steps a join still waits for: from each branch that has not arrived, back along
 *  the connections to the first step that is active. */
export function blockersOf(f: RunFacts, joinOid: string): StepFacts[] {
  const track = f.waitAll[joinOid];
  if (!track) return [];
  const active = new Map(f.steps.filter(unfinished).map((s) => [s.stepOid, s]));
  const seen = new Set([joinOid]);
  const found: StepFacts[] = [];
  const queue = track.expected.filter((oid) => !track.completed.includes(oid));
  while (queue.length > 0) {
    const oid = queue.shift()!;
    if (seen.has(oid)) continue;
    seen.add(oid);
    const hit = active.get(oid);
    if (hit) found.push(hit);
    else for (const c of f.connections) if (c.to === oid) queue.push(c.from);
  }
  return found;
}

/** Whether a step is on a branch that has not arrived at the join yet. */
function leadsTo(f: RunFacts, oid: string, joinOid: string): boolean {
  const track = f.waitAll[joinOid];
  const seen = new Set([joinOid]);
  const queue = (track?.expected ?? []).filter((o) => !track!.completed.includes(o));
  while (queue.length > 0) {
    const at = queue.shift()!;
    if (at === oid) return true;
    if (seen.has(at)) continue;
    seen.add(at);
    for (const c of f.connections) if (c.to === at) queue.push(c.from);
  }
  return false;
}

/** The active steps inside the child workflow a WORKFLOW PROXY step started. */
function childSteps(f: RunFacts, s: StepFacts): StepFacts[] {
  const child = f.childActive[s.stepOid];
  return child ? f.steps.filter((x) => x.nodeOid === child && unfinished(x)) : [];
}

function syncFinding(s: StepFacts, name: string, kind: string, since: string | null, where: string): Finding {
  const what = kind === 'send' ? 'It is sending, and nobody has received yet.'
    : kind === 'receive' ? 'It is receiving, and nobody has sent yet.'
      : 'Not all the partners have arrived yet.';
  return finding('sync_partner', `${nameOf(s)} is waiting for its partner at ${name}.`, {
    details: [what], since,
    suggestions: [
      'Check that the partner is started and has reached its matching step.',
      `If the partner will not come, use Clear or Cancel ${where}. The step then fails.`,
    ],
  });
}

function resourceFinding(f: RunFacts, s: StepFacts): Finding | null {
  const env = s.envWaits[0];
  if (env) {
    const { resource: r, waiter, ahead } = env;
    const since = iso(waiter.enqueuedAt);
    if (waiter.kind !== 'acquire') return syncFinding(s, r.name, waiter.kind, since, ENV_RESOURCES);
    const details = r.holders.map((h) => {
      const what = h.heldName ?? (h.amount > 1 ? `${h.amount} of it` : 'it');
      const at = h.stepName ?? h.stepOid;
      return h.instanceId === f.summary.id
        ? `This run already holds ${what} itself, at step ${at}.`
        : `${h.runtimeLabel} holds ${what}, at step ${at}.`;
    });
    if ((r.unaccounted ?? 0) > 0) details.push(`${r.unaccounted} in use with no run recorded as the holder.`);
    if (waiter.amount !== null && waiter.amount > 1) details.push(`This step needs ${waiter.amount}. The resource is: ${r.summary.state}.`);
    else if (details.length === 0) details.push(`The resource is: ${r.summary.state}.`);
    const others = new Map(r.holders.filter((h) => h.instanceId !== f.summary.id).map((h) => [h.instanceId, h.runtimeLabel]));
    const behind = ahead > 0 ? `, and ${ahead} other ${ahead === 1 ? 'step is' : 'steps are'} ahead of it` : '';
    return finding(ahead > 0 ? 'resource_queue' : 'resource_held', `${nameOf(s)} is waiting for ${r.name}${behind}.`, {
      details, since, runs: [...others].map(([id, label]) => ({ id, label })),
      suggestions: [
        'Wait until it is released.',
        `If the hold is left over, use Release… ${ENV_RESOURCES}.`,
        `To give up the wait, use Cancel ${ENV_RESOURCES}. The step then fails.`,
      ],
    });
  }
  const own = s.ownWaits[0];
  if (!own) return null;
  const kind = own.queuedSteps.find((q) => q.stepOid === s.stepOid)?.kind ?? 'acquire';
  if (kind !== 'acquire') return syncFinding(s, own.name, kind, iso(s.startedAt), RUN_RESOURCES);
  return finding('resource_held', `${nameOf(s)} is waiting for ${own.name}.`, {
    details: [`The resource belongs to this run, so a step of this run took it. It is: ${own.summary.state}.`],
    suggestions: [
      'Wait until a step of this run releases it.',
      // Commander cannot release a single name of a run's own named pool.
      `If the hold is left over, use ${own.resourceType === 'named pool' ? 'Reset' : 'Release…'} ${RUN_RESOURCES}.`,
    ],
    since: iso(s.startedAt),
  });
}

function personFinding(s: StepFacts): Finding | null {
  const a = s.assignment;
  if (!a) return null;
  const name = nameOf(s);
  const since = iso(s.startedAt);
  if (a.status === 'claimed') {
    const who = a.claimant?.name ?? 'An operator';
    const presence = a.claimant?.presence ?? 'offline';
    return presence === 'online'
      ? finding('with_operator', `${who} is working on ${name}.`, {
        since, suggestions: [`Wait for ${who} to finish it.`, `To give it to someone else, use Force release ${COMMANDER}.`],
      })
      : finding('claimant_absent', `${who} has ${name} but is ${presence}.`, {
        since,
        suggestions: [`Use Force release ${COMMANDER} so that someone else can take it.`, `Or ask ${who} to come back to Mission Pilot.`],
      });
  }
  const roles = list(s.allowedRoleNames, 'or');
  if (s.candidates.length === 0) {
    return roles
      ? finding('no_eligible_member', `No member of this work center has the role ${roles}.`, {
        since, details: [`Only someone with that role may do ${name}.`],
        suggestions: [
          `Give the role to a member: Roles… on the work center's Users tab ${COMMANDER}.`,
          `Or change who may do the step: Roles… on the work center's Workflows tab ${COMMANDER}.`,
        ],
      })
      : finding('no_eligible_member', 'This work center has no members.', {
        since, suggestions: ['Add a member: Add User on the work center\'s Users tab.'],
      });
  }
  const who = s.candidates.map((c) => `${c.name ?? 'unknown'} (${c.presence})`);
  const more = who.length > 5 ? ` and ${who.length - 5} more` : '';
  const details = [`${roles ? `It needs the role ${roles}. ` : ''}Who may do it: ${who.slice(0, 5).join(', ')}${more}.`];
  if (!s.candidates.some((c) => c.presence === 'online')) {
    return finding('eligible_offline', `Nobody who may do ${name} is online.`, {
      since, details: [...details, 'Online means signed in to Mission Pilot at this work center.'],
      suggestions: [
        'Ask one of them to sign in to Mission Pilot at this work center.',
        `Or ${ASSIGN}.`,
      ],
    });
  }
  return finding('unclaimed', `${name} is waiting for someone to claim it.`, {
    since, details,
    suggestions: [`U${ASSIGN.slice(1)}.`, 'Or ask one of them to claim it in Mission Pilot.'],
  });
}

function gateFinding(f: RunFacts, s: StepFacts): Finding | null {
  const since = iso(s.startedAt);
  const name = nameOf(s);
  const held = HELD[f.summary.status];
  const force = `To go on without it, use Force complete ${COMMANDER}.`;
  const timer = s.gateTimer;
  const values = Object.entries(s.snapshotInputs).map(([n, value]) => ({ name: n, value }));
  if (s.state === 'WAITING_GATE') {
    if (s.armedGate?.open) {
      const prev = f.stepNames[s.armedGate.predecessorOid] ?? s.armedGate.predecessorOid;
      // stopSent only means "dealt with": an action that cannot be stopped early was never asked.
      return finding('gate_stopping_action', `${name} is open and waiting for ${prev} to end.`, {
        since,
        details: ['The engine stops its action early if that action can be stopped. Otherwise the gate waits until it has finished.'],
        suggestions: [`Use Why? on ${prev} to see what its action is doing.`],
      });
    }
    if (held) {
      return finding('gate_condition', `${name} is a gate. It is not checked ${held}.`, { since, until: timer?.deadline ?? null, values });
    }
    if (timer?.mode === 'timer') {
      return finding('gate_timer', `${name} is a timed gate and has not reached its time yet.`, {
        since, until: timer.deadline, suggestions: ['Wait until the time is reached.', force],
      });
    }
    const limited = timer?.mode === 'condition_or_timer';
    return finding('gate_condition', `The condition of ${name} is not true yet.`, {
      since, until: limited ? timer.deadline : null,
      values,
      details: [limited ? 'It opens when the condition is true or its time is up.' : 'The engine keeps checking it.'],
      suggestions: ['Compare the values of the last check with what the workflow\'s author expects.', force],
    });
  }
  if (s.state === 'WAITING_SCRIPT') {
    if (held) return finding('script_repeating', `${name} repeats its script. It does not run again ${held}.`, { since });
    return finding('script_repeating', `${name} repeats its script until it is done.`, {
      since, until: timer?.deadline ?? null, suggestions: ['Wait until the script reports that it is done.', force],
    });
  }
  if (s.state === 'WAITING_PROPERTIES') {
    return finding('properties_pending', `${name} is reading values from its action server.`, {
      since, details: ['The step starts when the values have arrived.'],
      suggestions: ['If this lasts, check that the action server of its environment is running.'],
    });
  }
  return null;
}

function actionFinding(s: StepFacts, check: ActionCheck | undefined, held: string | undefined): Finding {
  const name = nameOf(s);
  const since = iso(s.startedAt);
  if (!s.actionDispatched || check?.result === 'not_sent') {
    if (held) return finding('action_sending', `${name} has not been sent to its action server.`, { since, details: [`The engine sends no new actions ${held}.`] });
    return finding('action_sending', `${name} has not been sent to its action server yet.`, {
      since, suggestions: ['The engine sends it within seconds. If this lasts, check that the action server is running.'],
    });
  }
  if (!check) {
    return finding('action_running', `${name} is waiting for its action server.`, {
      since, details: ['The action server was not checked.'], suggestions: ['Press Check again in a moment.'],
    });
  }
  switch (check.result) {
    case 'answering': {
      const details = [`The server reports: ${check.state || 'no state'}.`];
      if (SERVER_ENDED.has(check.state)) {
        return finding('action_running', `The action server has finished ${name}, and the engine has not taken the result yet.`, {
          since, details, suggestions: ['The engine takes it within seconds. Press Check again.'],
        });
      }
      const how = check.state === 'HELD' ? 'held' : check.state === 'PAUSED' ? 'paused' : 'still running';
      return finding('action_running', `${name} is ${how} on its action server.`, {
        since, details,
        suggestions: how === 'still running'
          ? ['Wait for the action to finish.', 'If it should have finished, look at the action on its server, such as Mission Autopilot.']
          : ['Look at the action on its server to see why.'],
      });
    }
    case 'unreachable':
      return finding('action_unreachable', `The action server for ${name} does not answer.`, {
        since, errorText: check.message,
        suggestions: [
          'Start the action server, or check the network between it and the Mission Engine.',
          'Check its address: the environment\'s Overview, under Action server.',
        ],
      });
    case 'failing':
      return finding('action_unreachable', `The action server for ${name} answers with an error.`, {
        since, errorText: check.message, suggestions: ['Look at the log of the action server, such as Mission Autopilot.'],
      });
    case 'refused':
      return finding('action_refused', `The action server for ${name} refused the engine.`, {
        since, errorText: check.message,
        suggestions: ['Check the key or token that the engine and the action server share.', 'Check Action server trust in Settings (administrator).'],
      });
    default: // lost
      return finding('action_lost', `The action server no longer knows ${name}.`, {
        since, errorText: check.message, details: ['This can happen when the server was restarted while the action ran.'],
        suggestions: ['The engine deals with this by itself. If the step stays like this, stop the run and start a new one.'],
      });
  }
}

function joinFinding(f: RunFacts, s: StepFacts): Finding | null {
  const track = f.waitAll[s.stepOid];
  if (!track) return null;
  const name = nameOf(s);
  const since = iso(s.startedAt);
  if (f.summary.status === 'stopping' || f.summary.status === 'aborting') {
    return finding('join_waiting', `${name} waits for branches that no longer move.`, { since, details: [`No step starts ${HELD[f.summary.status]}.`] });
  }
  const blockers = blockersOf(f, s.stepOid);
  if (blockers.length > 0) {
    return finding('join_waiting', `${name} is waiting for ${list(blockers.map(nameOf), 'and')}.`, {
      since, details: [`${track.completed.length} of ${track.expected.length} branches have arrived.`],
      suggestions: [`Use Why? on ${blockers.length === 1 ? 'that step' : 'those steps'}.`],
    });
  }
  const missing = track.expected.filter((o) => !track.completed.includes(o)).map((o) => f.stepNames[o] ?? o);
  if (missing.length === 0) return null;
  // Finished during the pause: the engine follows their connections on Resume.
  const ready = f.deferredRouting.filter((oid) => leadsTo(f, oid, s.stepOid));
  if (ready.length > 0) {
    return finding('join_waiting', `${name} is waiting for ${list(missing, 'and')}.`, {
      since, details: ready.map((oid) => `${f.stepNames[oid] ?? oid} has finished. Its branch moves on when the run is resumed.`),
    });
  }
  return finding('join_waiting', `${name} is waiting for ${list(missing, 'and')}, but nothing on that branch is active.`, {
    since, suggestions: ['Look at the live diagram: the branch may have taken another path. If so, ask the workflow\'s author.'],
  });
}

function explainActive(f: RunFacts, s: StepFacts, live: LiveChecks): Finding {
  const name = nameOf(s);
  const since = iso(s.startedAt);
  const known = resourceFinding(f, s) ?? personFinding(s) ?? gateFinding(f, s);
  if (known) return known;
  if (s.state === 'WAITING_ACTION') {
    if (s.stepType !== 'WORKFLOW PROXY') return actionFinding(s, live.actions[s.id], HELD[f.summary.status]);
    const inside = childSteps(f, s);
    return finding('child_running', `${name} is running its child workflow.`, {
      since, details: inside.length > 0 ? [`Active now: ${inside.map(nameOf).join(', ')}.`] : [],
      suggestions: ['Use Why? on the active steps of the child workflow.'],
    });
  }
  if (s.state === 'EXECUTING') {
    const join = s.stepType === 'WAIT ALL' ? joinFinding(f, s) : null;
    return join ?? finding('running', `${name} is running.`, { since, suggestions: ['Wait for it to finish.'] });
  }
  const held = HELD[f.summary.status];
  if (s.state === 'READY' && held) return finding('running', `${name} has not started. No step starts ${held}.`);
  if (s.state === 'READY') return finding('running', `${name} is about to start.`, { suggestions: ['The engine starts it within seconds.'] });
  if (s.state === 'PAUSED') return finding('paused', `${name} is paused with the run.`, { suggestions: [`Use Resume ${COMMANDER}.`] });
  return finding('unknown', 'No known cause was found.', {
    since, details: [`The step is in the state ${s.state}.`],
    suggestions: ['Look at the trace under Monitor and Control, and at the log of the Mission Engine.'],
  });
}

function stepFinding(f: RunFacts, s: StepFacts, live: LiveChecks): Finding {
  const at = { stepInstanceId: s.id, stepName: nameOf(s) };
  if (ENDED.has(s.state)) return finding('finished', 'This step has finished.', at);
  if (s.state === 'ERRORED') return failedFinding(nameOf(s), s.error, { since: iso(s.completedAt), ...at });
  if (RUN_ENDED.has(f.summary.status)) {
    return finding('finished', `The run has ended. ${nameOf(s)} was not finished.`, {
      ...at, suggestions: f.summary.status === 'errored' ? ['Use Why? on the run to see what failed.'] : [],
    });
  }
  const failure = f.deferredFailures[s.stepOid];
  if (failure !== undefined) {
    const failed = failedFinding(nameOf(s), failure, at);
    return { ...failed, details: [...failed.details, 'The engine acts on this failure when the run is resumed.'] };
  }
  return { ...explainActive(f, s, live), ...at };
}

/** One step: the engine first when it is down, then a run that is held, then the step's own cause. */
export function explainStep(f: RunFacts, stepInstanceId: string, live: LiveChecks): Finding[] {
  const s = f.steps.find((x) => x.id === stepInstanceId);
  if (!s) {
    // Not the latest row any more: a loop has started the step again.
    const old = f.earlier.find((x) => x.id === stepInstanceId);
    if (old?.state === 'ERRORED') return [failedFinding(nameOf(old), old.error, { stepInstanceId, since: iso(old.completedAt) })];
    return [finding('finished', 'This step has finished.', { stepInstanceId })];
  }
  const own = stepFinding(f, s, live);
  if (!unfinished(s)) return [own];
  const held = HELD[f.summary.status] ? statusFinding(f, live, f.updatedAt) : null;
  return [...(live.engine === 'down' ? [engineDown()] : []), ...(held ? [held] : []), own];
}

function statusFinding(f: RunFacts, live: LiveChecks, now: Date): Finding | null {
  const { status, queuedAt } = f.summary;
  const request = (verb: 'stop' | 'abort'): string[] => {
    const text = requestText(f.controlEvents, verb);
    return text ? [text] : [];
  };
  switch (status) {
    case 'pending':
      return finding('not_started', 'This run was created but not started.', {
        suggestions: [`Use Start: Monitor and Control on the work center's Runtime tab ${COMMANDER}.`],
      });
    case 'queued': {
      if (live.engine === 'down') return null; // engine_down says it
      const long = queuedAt !== null && now.getTime() - new Date(queuedAt).getTime() > QUEUED_LONG_MS;
      return long
        ? finding('queued', 'The Mission Engine has not picked up this run.', {
          since: iso(queuedAt), details: ['The engine answers, but it has not started the run.'],
          suggestions: ['Look at the log of the Mission Engine.'],
        })
        : finding('queued', 'This run is about to start.', { since: iso(queuedAt), suggestions: ['The engine starts it within seconds.'] });
    }
    case 'pausing':
      return finding('pausing', 'This run is being paused.', {
        details: ['The engine waits until the running actions are paused. It gives up on a server that does not answer after 2 minutes.'],
        suggestions: ['Wait until it shows Paused.'],
      });
    case 'paused':
      return finding('paused', 'This run is paused.', {
        details: ['Operators can still finish their steps. The run continues from them when it is resumed.'],
        suggestions: [`Use Resume ${COMMANDER}.`],
      });
    case 'resuming':
      return finding('resuming', 'This run is being resumed.', { suggestions: ['Wait a few seconds.'] });
    case 'stopping':
    case 'aborting': {
      const stop = status === 'stopping';
      const actions = f.steps.some((s) => (s.state === 'WAITING_ACTION' || s.state === 'PAUSED') && s.stepType !== 'WORKFLOW PROXY');
      // A join is never satisfied once no step starts any more, and a stop waits for it.
      const joins = stop ? f.steps.filter((s) => s.stepType === 'WAIT ALL' && s.state === 'EXECUTING').map(nameOf) : [];
      return finding('stopping', `This run is being ${stop ? 'stopped' : 'aborted'}.`, {
        details: [
          ...request(stop ? 'stop' : 'abort'),
          ...(actions ? ['The engine ends its running actions first. A server that does not answer holds this up.'] : []),
          ...joins.map((n) => `${n} still waits for branches that no longer move. The stop cannot finish while it waits.`),
        ],
        suggestions: joins.length > 0 ? [`If this does not change, use Abort ${COMMANDER}. It ends the run.`]
          : ['Wait until it has ended.', ...(stop ? [`To end it at once, use Abort ${COMMANDER}.`] : [])],
      });
    }
    case 'stopping_cleanup':
    case 'aborting_cleanup': {
      const stop = status === 'stopping_cleanup';
      return finding('cleanup', `${stop ? 'A stop' : 'An abort'} was requested and the cleanup is running.`, {
        details: request(stop ? 'stop' : 'abort'),
        suggestions: ['Finish the cleanup steps.', `Or use ${stop ? 'Stop' : 'Abort'} now (skip cleanup) ${COMMANDER}.`],
      });
    }
    case 'completed':
    case 'stopped':
    case 'aborted':
    case 'errored':
      return finding('finished', 'This run has finished.');
    default:
      return null;
  }
}

/** The whole run: what its status says, then each step that holds it up. */
export function explainRun(f: RunFacts, live: LiveChecks, now: Date): Finding[] {
  const status = statusFinding(f, live, now);
  if (status?.code === 'finished') {
    const failed = f.summary.status === 'errored' ? f.steps.filter((s) => s.state === 'ERRORED') : [];
    return failed.length > 0 ? failed.map((s) => stepFinding(f, s, live)) : [status];
  }
  const out: Finding[] = live.engine === 'down' ? [engineDown()] : [];
  if (status) out.push(status);
  for (const s of f.steps.filter(unfinished)) {
    // Its blockers are steps of this same list.
    if (s.stepType === 'WAIT ALL' && blockersOf(f, s.stepOid).length > 0) continue;
    if (s.stepType === 'WORKFLOW PROXY' && childSteps(f, s).length > 0) continue;
    out.push(stepFinding(f, s, live));
  }
  if (out.length === 0) {
    out.push(finding('unknown', 'No known cause was found.', {
      details: ['The run is started but none of its steps is active.'],
      suggestions: ['Look at the trace under Monitor and Control, and at the log of the Mission Engine.'],
    }));
  }
  return out;
}
