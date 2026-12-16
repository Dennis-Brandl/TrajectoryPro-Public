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
import { makeTestDb } from '../../test/helpers/db.js';
import { runtimeCols } from '../../test/helpers/instances.js';
import {
  appUser, instanceAssignment, operatorPresence, role, stepInstance, wcResource, wcResourceHolder, wcResourceWaiter,
  workCenter, workCenterUser, workCenterUserRole, workflow, workflowAllowedRole, workflowInstance, workflowNode,
} from '../db/schema/index.js';
import { loadRunFacts } from './facts.js';

const SPEC = {
  oid: 'n-1', master_oid: 'm-1', local_id: 'Bread', version: '1.0.0',
  steps: [{ oid: 's-mix', local_id: 'Mix Dough', step_type: 'USER_INTERACTION' }, { oid: 's-join', local_id: 'Join', step_type: 'WAIT ALL' }],
  connections: [{ from_step_id: 's-mix', to_step_id: 's-join' }],
};

async function seed(db: any, engineState: unknown = null) {
  const [wc] = await db.insert(workCenter).values({ name: 'Line 1' }).returning();
  const [wf] = await db.insert(workflow).values({ oid: 'm-1', name: 'Bread', workCenterId: wc.id, specJsonb: SPEC }).returning();
  const run = async (n: number) => (await db.insert(workflowInstance).values({
    workflowId: wf.id, workCenterId: wc.id, triggeredBy: 'manual', status: 'running', engineState,
    ...runtimeCols({ specJsonb: SPEC, runtimeNumber: n, masterName: 'Bread' }),
  }).returning())[0];
  const inst = await run(1);
  const step = async (over: Record<string, unknown>) => (await db.insert(stepInstance).values({
    workflowInstanceId: inst.id, nodeOid: 'n-1', stepOid: 's-mix', stepType: 'USER_INTERACTION', state: 'WAITING_USER', ...over,
  }).returning())[0];
  return { wc, wf, inst, run, step };
}

describe('loadRunFacts', () => {
  test('returns undefined for an unknown run', async () => {
    const { db, close } = await makeTestDb();
    try { expect(await loadRunFacts(db, '00000000-0000-0000-0000-000000000000')).toBeUndefined(); } finally { await close(); }
  });

  test('carries what a pause holds back', async () => {
    const { db, close } = await makeTestDb();
    try {
      const { inst } = await seed(db, { deferredRouting: ['s-mix'], deferredFailures: [{ stepOid: 's-heat', mode: 'ERROR', message: 'action aborted' }] });
      const f = (await loadRunFacts(db, inst.id))!;
      expect(f.deferredRouting).toEqual(['s-mix']);
      expect(f.deferredFailures).toEqual({ 's-heat': 'action aborted' });
    } finally { await close(); }
  });

  test('keeps only the latest row of a step run twice', async () => {
    const { db, close } = await makeTestDb();
    try {
      const { inst, step } = await seed(db);
      await step({ state: 'ERRORED', orderIndex: 1 });
      await step({ state: 'WAITING_USER', orderIndex: 4 });
      const f = (await loadRunFacts(db, inst.id))!;
      expect(f.steps.map((s) => s.state)).toEqual(['WAITING_USER']);
      expect(f.earlier.map((s) => s.state)).toEqual(['ERRORED']);
    } finally { await close(); }
  });

  test('names the allowed roles and the eligible members with their presence here', async () => {
    const { db, close } = await makeTestDb();
    try {
      const { wc, wf, inst, step } = await seed(db);
      const [other] = await db.insert(workCenter).values({ name: 'Line 2' }).returning();
      const [baker] = await db.insert(role).values({ name: 'Baker' }).returning();
      const [node] = await db.insert(workflowNode).values({ workflowId: wf.id, nodeOid: 'm-1', name: 'Bread' } as never).returning();
      await db.insert(workflowAllowedRole).values({ workflowId: wf.id, workflowNodeId: node!.id, roleId: baker!.id });
      const [ann] = await db.insert(appUser).values({ email: 'ann@t.test', loginName: 'ann', displayName: 'Ann' } as never).returning();
      await db.insert(workCenterUser).values([{ workCenterId: wc.id, userId: ann!.id }, { workCenterId: other!.id, userId: ann!.id }]);
      await db.insert(workCenterUserRole).values({ workCenterId: wc.id, userId: ann!.id, roleId: baker!.id });
      await db.insert(operatorPresence).values({ userId: ann!.id, attendingWorkCenterId: other!.id, sessionId: 'x', status: 'online' });
      const s = await step({});
      await db.insert(instanceAssignment).values({ stepInstanceId: s.id, workCenterId: wc.id, status: 'offered', allowedRoleIds: [baker!.id] } as never);
      const [facts] = (await loadRunFacts(db, inst.id))!.steps;
      expect(facts!.allowedRoleNames).toEqual(['Baker']);
      expect(facts!.candidates).toEqual([{ userId: ann!.id, name: 'Ann', presence: 'offline' }]);
    } finally { await close(); }
  });

  test('attaches the environment wait with the number of runs ahead', async () => {
    const { db, close } = await makeTestDb();
    try {
      const { wc, inst, run, step } = await seed(db);
      const [holder, first] = [await run(2), await run(3)];
      await step({ state: 'READY' });
      await db.insert(wcResource).values({ workCenterId: wc.id, name: 'Scale 2', resourceType: 'binary exclusive use', inUse: 1 });
      await db.insert(wcResourceHolder).values({ workCenterId: wc.id, name: 'Scale 2', instanceId: holder.id, stepOid: 's-mix', amount: 1 });
      await db.insert(wcResourceWaiter).values({ workCenterId: wc.id, name: 'Scale 2', instanceId: first.id, stepOid: 's-mix', kind: 'acquire' });
      await db.insert(wcResourceWaiter).values({ workCenterId: wc.id, name: 'Scale 2', instanceId: inst.id, stepOid: 's-mix', kind: 'acquire' });
      const [facts] = (await loadRunFacts(db, inst.id))!.steps;
      expect(facts!.envWaits).toHaveLength(1);
      expect(facts!.envWaits[0]).toMatchObject({ ahead: 1, resource: { name: 'Scale 2', holders: [{ instanceId: holder.id }] } });
    } finally { await close(); }
  });

  test('carries the gate inputs, join tracking and active children from engine_state', async () => {
    const { db, close } = await makeTestDb();
    try {
      const { inst, step } = await seed(db, {
        waitAll: { 's-join': { expected: ['s-mix'], completed: [] } }, childActive: { 's-x': 'c-1' },
        stepSnapshots: { 's-mix': { inputParameters: { Temp: '40' } } },
        armedGates: { 's-mix': { predecessorOid: 's-join', open: true, stopSent: false } },
      });
      await step({ state: 'WAITING_GATE', stepType: 'GATE' });
      const f = (await loadRunFacts(db, inst.id))!;
      expect(f.waitAll['s-join']!.expected).toEqual(['s-mix']);
      expect(f.childActive).toEqual({ 's-x': 'c-1' });
      expect(f.steps[0]).toMatchObject({ snapshotInputs: { Temp: '40' }, armedGate: { open: true } });
      expect(f.stepNames).toEqual({ 's-mix': 'Mix Dough', 's-join': 'Join' });
      expect(f.connections).toEqual([{ from: 's-mix', to: 's-join' }]);
    } finally { await close(); }
  });
});
