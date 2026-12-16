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
import { blockersOf, explainRun, explainStep } from './explain.js';
import type { RunFacts, StepFacts } from './facts.js';
import type { LiveChecks } from './types.js';

const NOW = new Date('2026-12-15T10:30:00.000Z');
const NONE: LiveChecks = { engine: 'ok', actions: {} };

function step(over: Partial<StepFacts> & { stepName: string }): StepFacts {
  return {
    id: `id-${over.stepName}`, stepOid: `s-${over.stepName}`, stepType: 'USER_INTERACTION', state: 'WAITING_USER', error: null,
    startedAt: new Date('2026-12-15T10:14:00.000Z'), completedAt: null, assignment: null, gateTimer: null,
    nodeOid: 'n-1', actionDispatched: false, allowedRoleNames: [], candidates: [], snapshotInputs: {}, armedGate: null,
    envWaits: [], ownWaits: [], ...over,
  };
}
function run(steps: StepFacts[], over: Partial<RunFacts> = {}, status = 'running'): RunFacts {
  return {
    summary: { id: 'run-1', runtimeLabel: 'RW-1', status, queuedAt: new Date('2026-12-15T10:29:00.000Z') } as never,
    updatedAt: NOW, steps, earlier: [], stepNames: Object.fromEntries(steps.map((s) => [s.stepOid, s.stepName!])),
    connections: [], waitAll: {}, childActive: {}, controlEvents: [], deferredRouting: [], deferredFailures: {}, ...over,
  };
}
const one = (s: StepFacts, live: LiveChecks = NONE, over: Partial<RunFacts> = {}) => explainStep(run([s], over), s.id, live);
const offered = { id: 'a-1', status: 'offered' as const, claimant: null };
const claimed = (presence: 'online' | 'away' | 'offline') => ({ id: 'a-1', status: 'claimed' as const, claimant: { userId: 'u', name: 'Ann', presence } });
const person = (presence: 'online' | 'away' | 'offline') => ({ userId: 'u', name: 'Ann', presence });
const wait = (over: { kind?: string; ahead?: number; holders?: object[]; unaccounted?: number; name?: string } = {}) => ({
  ahead: over.ahead ?? 0,
  waiter: { kind: over.kind ?? 'acquire', amount: null, enqueuedAt: new Date('2026-12-15T10:20:00.000Z') },
  resource: {
    name: over.name ?? 'Scale 2', summary: { state: 'In use' }, unaccounted: over.unaccounted ?? 0,
    holders: over.holders ?? [{ instanceId: 'run-2', runtimeLabel: 'RW-1042', stepName: 'Weigh Sugar', stepOid: 'x', amount: 1, heldName: null, acquiredAt: NOW }],
  },
}) as never;

describe('a step that waits for a person', () => {
  test.each([
    ['no_eligible_member', { assignment: offered, allowedRoleNames: ['Baker'] }, 'No member of this work center has the role Baker.', /give the role/i],
    ['no_eligible_member', { assignment: offered, allowedRoleNames: ['Baker', 'Packer'] }, 'No member of this work center has the role Baker or Packer.', /give the role/i],
    ['no_eligible_member', { assignment: offered }, 'This work center has no members.', /add a member/i],
    ['eligible_offline', { assignment: offered, candidates: [person('offline')] }, 'Nobody who may do Mix Dough is online.', /sign in/i],
    ['unclaimed', { assignment: offered, candidates: [person('online')] }, 'Mix Dough is waiting for someone to claim it.', /Assign…/],
    ['claimant_absent', { assignment: claimed('away') }, 'Ann has Mix Dough but is away.', /Force release/],
    ['claimant_absent', { assignment: claimed('offline') }, 'Ann has Mix Dough but is offline.', /Force release/],
    ['with_operator', { assignment: claimed('online') }, 'Ann is working on Mix Dough.', /finish/i],
  ])('%s (%#)', (code, over, title, suggestion) => {
    const [f] = one(step({ stepName: 'Mix Dough', ...over }));
    expect(f).toMatchObject({ code, title, stepName: 'Mix Dough', since: '2026-12-15T10:14:00.000Z' });
    expect(f!.suggestions[0]).toMatch(suggestion);
  });
});

describe('a step that waits for a resource', () => {
  test('names the holder, with a link', () => {
    const [f] = one(step({ stepName: 'Weigh Flour', state: 'READY', envWaits: [wait()] }));
    expect(f).toMatchObject({ code: 'resource_held', title: 'Weigh Flour is waiting for Scale 2.', runs: [{ id: 'run-2', label: 'RW-1042' }], since: '2026-12-15T10:20:00.000Z' });
    expect(f!.details[0]).toBe('RW-1042 holds it, at step Weigh Sugar.');
    expect(f!.suggestions[1]).toContain('Release… on the work center\'s Env Resources tab');
  });
  test('counts the steps ahead', () => {
    expect(one(step({ stepName: 'Weigh Flour', envWaits: [wait({ ahead: 1 })] }))[0]).toMatchObject({ code: 'resource_queue', title: 'Weigh Flour is waiting for Scale 2, and 1 other step is ahead of it.' });
    expect(one(step({ stepName: 'Weigh Flour', envWaits: [wait({ ahead: 2 })] }))[0]!.title).toBe('Weigh Flour is waiting for Scale 2, and 2 other steps are ahead of it.');
  });
  test('says when no run is recorded as the holder, without a link', () => {
    const [f] = one(step({ stepName: 'Weigh Flour', envWaits: [wait({ holders: [], unaccounted: 1 })] }));
    expect(f!.runs).toEqual([]);
    expect(f!.details[0]).toBe('1 in use with no run recorded as the holder.');
  });
  test('says when the run itself holds it, without a link to itself', () => {
    const holders = [{ instanceId: 'run-1', runtimeLabel: 'RW-1', stepName: 'Tare', stepOid: 'x', amount: 1, heldName: null, acquiredAt: NOW }];
    const [f] = one(step({ stepName: 'Weigh Flour', envWaits: [wait({ holders })] }));
    expect(f!.details[0]).toBe('This run already holds it itself, at step Tare.');
    expect(f!.runs).toEqual([]);
  });
  test('a sync names the meeting point, not a holder', () => {
    expect(one(step({ stepName: 'Weigh Flour', envWaits: [wait({ kind: 'sync', name: 'Handover', holders: [] })] }))[0])
      .toMatchObject({ code: 'sync_partner', title: 'Weigh Flour is waiting for its partner at Handover.' });
  });
  test('a pool of the run itself', () => {
    const own = { name: 'Bowl', resourceType: 'binary exclusive use', summary: { state: 'In use' }, queuedSteps: [{ stepOid: 's-Weigh Flour', stepName: null, kind: 'acquire' }] } as never;
    const [f] = one(step({ stepName: 'Weigh Flour', ownWaits: [own] }));
    expect(f).toMatchObject({ code: 'resource_held', title: 'Weigh Flour is waiting for Bowl.' });
    expect(f!.details.join(' ')).toContain('belongs to this run');
    expect(one(step({ stepName: 'Weigh Flour', ownWaits: [{ ...(own as object), resourceType: 'named pool' } as never] }))[0]!.suggestions.join(' ')).toMatch(/Reset under/);
    expect(f!.suggestions[1]).toContain('Release… under the run\'s Resources in the Runtime area');
  });
});

describe('a run that is not simply running', () => {
  const on = (s: StepFacts, status: string, over: Partial<RunFacts> = {}, live: LiveChecks = NONE) => explainStep(run([s], over, status), s.id, live);
  const READY = step({ stepName: 'Weigh', state: 'READY' });
  const HEAT = step({ stepName: 'Heat', stepType: 'ACTION PROXY', state: 'WAITING_ACTION' });
  const GATE = step({ stepName: 'Oven Ready', stepType: 'GATE', state: 'WAITING_GATE', snapshotInputs: { Temp: '40' } });
  const JOIN = step({ stepName: 'Join', stepType: 'WAIT ALL', state: 'EXECUTING' });
  const joined = { waitAll: { 's-Join': { expected: ['s-Pack', 's-Mix'], completed: ['s-Mix'] } }, connections: [{ from: 's-Bake', to: 's-Pack' }, { from: 's-Pack', to: 's-Join' }] };

  test.each(['completed', 'stopped', 'aborted', 'errored'])('a step left over in a run that has %s', (status) => {
    for (const s of [step({ stepName: 'Bake', assignment: offered, candidates: [person('online')] }), READY, HEAT, GATE, JOIN]) {
      const found = on(s, status);
      expect(found).toHaveLength(1);
      expect(found[0]).toMatchObject({ code: 'finished', title: `The run has ended. ${s.stepName} was not finished.` });
      expect(JSON.stringify(found)).not.toMatch(/Assign|within seconds|Force/);
    }
  });
  test('a failed step of an ended run still says why', () => {
    expect(on(step({ stepName: 'Heat', state: 'ERRORED', error: 'action aborted' }), 'errored').map((f) => f.code)).toEqual(['failed']);
  });
  test.each([['paused', 'paused'], ['pausing', 'pausing'], ['resuming', 'resuming'], ['stopping', 'stopping'], ['aborting', 'stopping']])('%s comes before the step itself', (status, code) => {
    expect(on(READY, status).map((f) => f.code)).toEqual([code, 'running']);
  });
  test.each(['paused', 'stopping'])('nothing is promised within seconds while %s', (status) => {
    for (const s of [READY, HEAT, GATE, step({ stepName: 'Poll', stepType: 'SCRIPT', state: 'WAITING_SCRIPT' })]) {
      const text = JSON.stringify(on(s, status).at(-1));
      expect(text).not.toMatch(/within seconds|keeps checking|Force complete/);
      expect(text).toContain(status === 'paused' ? 'while the run is paused' : 'while the run is ending');
    }
  });
  test('a gate in a paused run keeps its last values', () => {
    expect(on(GATE, 'paused')[1]!.values).toEqual([{ name: 'Temp', value: '40' }]);
  });
  test('a failure that waits for Resume is told, not blamed on the server', () => {
    const lost: LiveChecks = { engine: 'ok', actions: { 'id-Heat': { result: 'lost', message: 'gone' } } };
    const f = on({ ...HEAT, actionDispatched: true }, 'paused', { deferredFailures: { 's-Heat': 'action timed out' } }, lost)[1]!;
    expect(f).toMatchObject({ code: 'failed', title: 'Heat failed.', errorText: 'action timed out' });
    expect(f.details.join(' ')).toContain('when the run is resumed');
  });
  test('a branch that finished during the pause is not called lost', () => {
    const f = on(JOIN, 'paused', { ...joined, stepNames: { 's-Pack': 'Pack', 's-Bake': 'Bake' }, deferredRouting: ['s-Bake'] })[1]!;
    expect(f.title).toBe('Join is waiting for Pack.');
    expect(f.details).toContain('Bake has finished. Its branch moves on when the run is resumed.');
    expect(JSON.stringify(f)).not.toContain('author');
  });
  test('a stop that a join holds up says so and names Abort', () => {
    const [f, own] = on(JOIN, 'stopping', joined);
    expect(f!.details.join(' ')).toContain('Join still waits for branches that no longer move');
    expect(f!.details.join(' ')).not.toContain('server');
    expect(f!.suggestions.join(' ')).toContain('Abort');
    expect(f!.suggestions.join(' ')).not.toContain('Wait until');
    expect(JSON.stringify(own)).not.toContain('author');
  });
  test('a stop blames a server only when an action is under way', () => {
    expect(JSON.stringify(explainRun(run([{ ...HEAT, actionDispatched: true }], {}, 'stopping'), NONE, NOW)[0])).toContain('A server that does not answer');
    expect(JSON.stringify(explainRun(run([], {}, 'stopping'), NONE, NOW)[0])).not.toContain('server');
  });
});

describe('gates, scripts and properties', () => {
  const deadline = '2026-12-15T12:00:00.000Z';
  const gate = (over: Partial<StepFacts> & { stepName: string }) => step({ stepType: 'GATE', state: 'WAITING_GATE', ...over });
  test('a timed gate carries its deadline', () => {
    expect(one(gate({ stepName: 'Rest', gateTimer: { mode: 'timer', deadline, cycleSeconds: null } }))[0])
      .toMatchObject({ code: 'gate_timer', title: 'Rest is a timed gate and has not reached its time yet.', until: deadline });
  });
  test('a condition is never said to be wrong, only not true yet', () => {
    const [f] = one(gate({ stepName: 'Oven Ready', snapshotInputs: { Temp: '40' } }));
    expect(f).toMatchObject({ code: 'gate_condition', title: 'The condition of Oven Ready is not true yet.', values: [{ name: 'Temp', value: '40' }] });
    expect(JSON.stringify(f)).not.toMatch(/wrong|invalid|broken/i);
    expect(f!.suggestions.join(' ')).toContain('Force complete');
  });
  test('a condition with a time limit says both', () => {
    expect(one(gate({ stepName: 'Rest', gateTimer: { mode: 'condition_or_timer', deadline, cycleSeconds: 5 } }))[0])
      .toMatchObject({ code: 'gate_condition', until: deadline, title: 'The condition of Rest is not true yet.' });
  });
  test('an open gate waits for the step it stops', () => {
    const g = gate({ stepName: 'Oven Ready', armedGate: { predecessorOid: 's-Heat', open: true, stopSent: true } });
    const heat = step({ stepName: 'Heat', stepType: 'ACTION PROXY', state: 'WAITING_ACTION' });
    expect(explainStep(run([g, heat]), g.id, NONE)[0]).toMatchObject({ code: 'gate_stopping_action', title: 'Oven Ready is open and waiting for Heat to end.' });
    expect(JSON.stringify(explainStep(run([g, heat]), g.id, NONE))).not.toContain('has asked');
  });
  test('a repeating script and pending properties', () => {
    expect(one(step({ stepName: 'Poll', stepType: 'SCRIPT', state: 'WAITING_SCRIPT', gateTimer: { mode: 'repeat_script', deadline: null, cycleSeconds: 5 } }))[0])
      .toMatchObject({ code: 'script_repeating', title: 'Poll repeats its script until it is done.' });
    expect(one(step({ stepName: 'Poll', state: 'WAITING_PROPERTIES' }))[0]).toMatchObject({ code: 'properties_pending' });
  });
});

describe('actions', () => {
  const heat = (over: Partial<Omit<StepFacts, 'stepName'>> = {}) => step({ stepName: 'Heat', stepType: 'ACTION PROXY', state: 'WAITING_ACTION', actionDispatched: true, ...over });
  const checked = (c: LiveChecks['actions'][string]): LiveChecks => ({ engine: 'ok', actions: { 'id-Heat': c } });
  const cases: [string, StepFacts, LiveChecks, string][] = [
    ['action_sending', heat({ actionDispatched: false }), NONE, 'Heat has not been sent to its action server yet.'],
    ['action_running', heat(), checked({ result: 'answering', state: 'RUNNING' }), 'Heat is still running on its action server.'],
    ['action_running', heat(), checked({ result: 'answering', state: 'HELD' }), 'Heat is held on its action server.'],
    ['action_running', heat(), checked({ result: 'answering', state: 'COMPLETED' }), 'The action server has finished Heat, and the engine has not taken the result yet.'],
    ['action_unreachable', heat(), checked({ result: 'unreachable', message: 'fetch failed' }), 'The action server for Heat does not answer.'],
    ['action_unreachable', heat(), checked({ result: 'failing', message: 'HTTP 500' }), 'The action server for Heat answers with an error.'],
    ['action_refused', heat(), checked({ result: 'refused', message: 'no' }), 'The action server for Heat refused the engine.'],
    ['action_lost', heat(), checked({ result: 'lost', message: 'gone' }), 'The action server no longer knows Heat.'],
  ];
  test.each(cases)('%s (%#)', (code, s, live, title) => {
    const [f] = one(s, live);
    expect(f).toMatchObject({ code, title });
    expect(f!.suggestions.length).toBeGreaterThan(0);
  });
  test('the words of the server are kept', () => {
    expect(one(heat(), checked({ result: 'unreachable', message: 'fetch failed' }))[0]!.errorText).toBe('fetch failed');
  });
  test('no check result says that the server was not checked', () => {
    const [f] = one(heat());
    expect(f).toMatchObject({ code: 'action_running', title: 'Heat is waiting for its action server.' });
    expect(f!.details).toContain('The action server was not checked.');
  });
});

describe('joins and child workflows', () => {
  const join = step({ stepName: 'Join', stepType: 'WAIT ALL', state: 'EXECUTING' });
  const bake = step({ stepName: 'Bake', assignment: claimed('online') });
  const waitAll = { 's-Join': { expected: ['s-Pack', 's-Mix'], completed: ['s-Mix'] } };
  const connections = [{ from: 's-Bake', to: 's-Pack' }, { from: 's-Pack', to: 's-Join' }, { from: 's-Pack', to: 's-Bake' }];
  test('a join names the step its branch is really at', () => {
    expect(explainStep(run([join, bake], { waitAll, connections }), join.id, NONE)[0])
      .toMatchObject({ code: 'join_waiting', title: 'Join is waiting for Bake.', details: ['1 of 2 branches have arrived.'] });
  });
  test('a loop in the connections ends', () => {
    expect(blockersOf(run([join], { waitAll, connections }), 's-Join')).toEqual([]);
  });
  test('a join with no active branch names the steps that must still arrive', () => {
    const [f] = explainStep(run([join], { waitAll, connections, stepNames: { 's-Pack': 'Pack' } }), join.id, NONE);
    expect(f).toMatchObject({ code: 'join_waiting', title: 'Join is waiting for Pack, but nothing on that branch is active.' });
  });
  test('a child workflow lists its active steps', () => {
    const sauce = step({ stepName: 'Make Sauce', stepType: 'WORKFLOW PROXY', state: 'WAITING_ACTION' });
    const stir = step({ stepName: 'Stir', nodeOid: 'c-1' });
    const [f] = explainStep(run([sauce, stir], { childActive: { 's-Make Sauce': 'c-1' } }), sauce.id, NONE);
    expect(f).toMatchObject({ code: 'child_running', title: 'Make Sauce is running its child workflow.', details: ['Active now: Stir.'] });
  });
  test('a run leaves out a join whose blocker it already lists', () => {
    expect(explainRun(run([join, bake], { waitAll, connections }), NONE, NOW).map((f) => f.stepName)).toEqual(['Bake']);
  });
});

describe('a run', () => {
  const mix = step({ stepName: 'Mix', assignment: offered, candidates: [person('online')] });
  const down: LiveChecks = { engine: 'down', actions: {} };
  const cases: [string, LiveChecks, string, string][] = [
    ['pending', NONE, 'not_started', 'This run was created but not started.'],
    ['queued', NONE, 'queued', 'The Mission Engine has not picked up this run.'],
    ['queued', down, 'engine_down', 'The Mission Engine does not answer.'],
    ['paused', NONE, 'paused', 'This run is paused.'],
    ['pausing', NONE, 'pausing', 'This run is being paused.'],
    ['resuming', NONE, 'resuming', 'This run is being resumed.'],
    ['stopping', NONE, 'stopping', 'This run is being stopped.'],
    ['aborting', NONE, 'stopping', 'This run is being aborted.'],
    ['stopping_cleanup', NONE, 'cleanup', 'A stop was requested and the cleanup is running.'],
    ['aborting_cleanup', NONE, 'cleanup', 'An abort was requested and the cleanup is running.'],
    ['completed', NONE, 'finished', 'This run has finished.'],
  ];
  test.each(cases)('%s (%#)', (status, live, code, title) => {
    expect(explainRun(run([], {}, status), live, NOW)[0]).toMatchObject({ code, title });
  });
  test('a run queued a moment ago is not called stuck', () => {
    const f = run([], {}, 'queued');
    f.summary.queuedAt = new Date(NOW.getTime() - 5_000);
    expect(explainRun(f, NONE, NOW)[0]).toMatchObject({ code: 'queued', title: 'This run is about to start.' });
  });
  test('a paused run also lists its waiting steps', () => {
    expect(explainRun(run([mix], {}, 'paused'), NONE, NOW).map((f) => f.code)).toEqual(['paused', 'unclaimed']);
  });
  test('an engine that is down comes first on a running run and on its step', () => {
    expect(explainRun(run([mix]), down, NOW).map((f) => f.code)).toEqual(['engine_down', 'unclaimed']);
    expect(explainStep(run([mix]), mix.id, down).map((f) => f.code)).toEqual(['engine_down', 'unclaimed']);
  });
  test('a running run with nothing active has no known cause', () => {
    expect(explainRun(run([]), NONE, NOW)[0]).toMatchObject({ code: 'unknown', title: 'No known cause was found.' });
  });
  test('who asked for the stop is named', () => {
    const controlEvents = [{ at: NOW.toISOString(), verb: 'stop', effect: 'request', actorName: 'Ann', stepName: 'Mix' }] as never;
    expect(explainRun(run([], { controlEvents }, 'stopping'), NONE, NOW)[0]!.details[0]).toBe('Ann asked for the stop, in step Mix.');
  });
});

describe('ended and uncovered steps', () => {
  test('a finished step, and a row that is no longer the latest', () => {
    expect(one(step({ stepName: 'Mix', state: 'COMPLETED' }))[0]).toMatchObject({ code: 'finished', title: 'This step has finished.' });
    expect(explainStep(run([]), 'old', NONE)[0]).toMatchObject({ code: 'finished' });
  });
  test('an earlier pass of a loop that failed keeps its own error', () => {
    const old = step({ stepName: 'Mix', id: 'old', state: 'ERRORED', error: 'action aborted' });
    const again = step({ stepName: 'Mix', assignment: claimed('online') });
    expect(explainStep(run([again], { earlier: [old] }), 'old', NONE)[0]).toMatchObject({ code: 'failed', errorText: 'action aborted', stepInstanceId: 'old' });
  });
  test('a run that failed names its failed step', () => {
    const bad = step({ stepName: 'Mix', state: 'ERRORED', error: 'action aborted' });
    expect(explainRun(run([bad], {}, 'errored'), NONE, NOW).map((f) => f.code)).toEqual(['failed']);
  });
  test('a failed step gives the cause when it is known, and the text unchanged', () => {
    const [f] = one(step({ stepName: 'Heat', state: 'ERRORED', error: 'action aborted' }));
    expect(f).toMatchObject({ code: 'failed', title: 'Heat failed.', errorText: 'action aborted' });
    expect(f!.details[0]).toMatch(/aborted on its action server/i);
    expect(one(step({ stepName: 'Heat', state: 'ERRORED', error: 'odd' }))[0]).toMatchObject({ title: 'Heat failed.', errorText: 'odd', details: [] });
  });
  test('a state the rules do not cover', () => {
    const [f] = one(step({ stepName: 'Mix', state: 'SOMETHING_NEW' }));
    expect(f).toMatchObject({ code: 'unknown', title: 'No known cause was found.' });
    expect(f!.details).toContain('The step is in the state SOMETHING_NEW.');
  });
  test('a step that is just running', () => {
    expect(one(step({ stepName: 'Calc', stepType: 'SCRIPT', state: 'EXECUTING' }))[0]).toMatchObject({ code: 'running', title: 'Calc is running.' });
    expect(one(step({ stepName: 'Calc', stepType: 'SCRIPT', state: 'READY' }))[0]).toMatchObject({ code: 'running', title: 'Calc is about to start.' });
  });
});
