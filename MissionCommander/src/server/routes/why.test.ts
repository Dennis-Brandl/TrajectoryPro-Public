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

import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../lib/db';
import { migrateTestDb, resetDb } from '../test/fixture';
import { mockSessionAs, seedUser, req } from '../test/harness';
import { instanceAssignment, runtimeHistory, stepInstance, workCenter, workflow, workflowInstance } from 'mission-control-db/src/db/schema/index';
import type { Diagnosis } from 'mission-control-db';
import { app } from '../app';
import { engineCheckAction, engineHealthy } from '../lib/engine-client';

vi.mock('../lib/engine-client', async (original) => ({
  ...(await original<typeof import('../lib/engine-client')>()),
  engineHealthy: vi.fn(), engineCheckAction: vi.fn(),
}));
const healthy = vi.mocked(engineHealthy);
const check = vi.mocked(engineCheckAction);

const NIL = '00000000-0000-0000-0000-000000000000';
const SPEC = {
  local_id: 'Bread', oid: 'wf-1', version: '1.0.0', state: 'Effective', connections: [],
  steps: [{ local_id: 'Mix Dough', oid: 's-mix', step_type: 'USER_INTERACTION' }, { local_id: 'Heat', oid: 's-heat', step_type: 'ACTION PROXY' }],
};

async function seed(status = 'running') {
  const [wc] = await db.insert(workCenter).values({ name: `A-${Math.random()}` }).returning();
  const [wf] = await db.insert(workflow).values({ oid: 'wf-1', name: 'Bread', workCenterId: wc.id, specJsonb: SPEC }).returning();
  const run = async (n: number) => (await db.insert(workflowInstance).values({
    workflowId: wf.id, workCenterId: wc.id, triggeredBy: 'manual', status,
    specJsonb: SPEC, runtimeNumber: n, runtimeLabel: `RW-${n}`, masterName: 'Bread', masterOid: 'wf-1', masterVersion: '1.0.0', masterState: 'Effective',
  } as never).returning())[0];
  const viewer = await seedUser(db, { email: `v-${Math.random()}@t.test`, displayName: 'Viewer' });
  return { wc, inst: await run(1), other: await run(2), viewer };
}
const addStep = async (workflowInstanceId: string, over: object) => (await db.insert(stepInstance).values({
  workflowInstanceId, nodeOid: 'wf-1', stepOid: 's-mix', stepType: 'USER_INTERACTION', state: 'WAITING_USER', ...over,
} as never).returning())[0];
const heat = { stepOid: 's-heat', stepType: 'ACTION PROXY', state: 'WAITING_ACTION', actionInstanceId: 'ai-1', actionServerUri: 'http://x' };
const why = async (path: string) => {
  const res = await req(app, 'GET', path);
  return { status: res.status, body: (await res.json()) as Diagnosis };
};

beforeAll(async () => { await migrateTestDb(); });
beforeEach(async () => {
  await resetDb();
  mockSessionAs(null);
  healthy.mockReset().mockResolvedValue(true);
  check.mockReset().mockResolvedValue({ result: 'answering', state: 'RUNNING' });
});

describe('GET /runtime-workflows/:id/why', () => {
  it('needs a session, a known run and a step of that run', async () => {
    const { inst, other, viewer } = await seed();
    const foreign = await addStep(other.id, {});
    expect((await why(`/api/runtime-workflows/${inst.id}/why`)).status).toBe(401);
    mockSessionAs(viewer);
    expect((await why(`/api/runtime-workflows/${NIL}/why`)).status).toBe(404);
    expect((await why(`/api/runtime-workflows/${inst.id}/why?step=${foreign.id}`)).status).toBe(404);
    expect((await why(`/api/runtime-workflows/${inst.id}/why?step=nope`)).status).toBe(404);
  });

  it('explains an offered step nobody can do, to a viewer', async () => {
    const { wc, inst, viewer } = await seed();
    const step = await addStep(inst.id, {});
    await db.insert(instanceAssignment).values({ stepInstanceId: step.id, workCenterId: wc.id, status: 'offered' } as never);
    mockSessionAs(viewer);
    const { status, body } = await why(`/api/runtime-workflows/${inst.id}/why?step=${step.id}`);
    expect(status).toBe(200);
    expect(body.findings).toHaveLength(1);
    expect(body.findings[0]).toMatchObject({ code: 'no_eligible_member', stepName: 'Mix Dough' });
    expect(Number.isNaN(Date.parse(body.checkedAt))).toBe(false);
    expect(check).not.toHaveBeenCalled();
  });

  it('asks about an action that waits, for the run and for the step', async () => {
    const { inst, viewer } = await seed();
    const step = await addStep(inst.id, heat);
    mockSessionAs(viewer);
    const run = await why(`/api/runtime-workflows/${inst.id}/why`);
    expect(run.body.findings.map((f) => f.title)).toEqual(['Heat is still running on its action server.']);
    expect(check).toHaveBeenCalledWith(inst.id, step.id);
  });

  it('still answers from the database when the engine is down', async () => {
    const { inst, viewer } = await seed();
    const step = await addStep(inst.id, heat);
    healthy.mockResolvedValue(false); check.mockResolvedValue(null);
    mockSessionAs(viewer);
    const { status, body } = await why(`/api/runtime-workflows/${inst.id}/why?step=${step.id}`);
    expect(status).toBe(200);
    expect(body.findings.map((f) => f.code)).toEqual(['engine_down', 'action_running']);
    expect(body.findings[1].details).toContain('The action server was not checked.');
  });

  it('asks at most five action servers', async () => {
    const { inst, viewer } = await seed();
    for (let i = 0; i < 7; i += 1) await addStep(inst.id, { ...heat, stepOid: `s-${i}` });
    mockSessionAs(viewer);
    expect((await why(`/api/runtime-workflows/${inst.id}/why`)).body.findings).toHaveLength(7);
    expect(check).toHaveBeenCalledTimes(5);
  });

  it('does not ask the engine about a run that is not started', async () => {
    const { inst, viewer } = await seed('pending');
    mockSessionAs(viewer);
    expect((await why(`/api/runtime-workflows/${inst.id}/why`)).body.findings[0].code).toBe('not_started');
    expect(healthy).not.toHaveBeenCalled();
  });
});

describe('GET /runtime-history/:id/why', () => {
  const record = async (over: object) => (await db.insert(runtimeHistory).values({
    workCenterName: 'WC', runtimeNumber: 1, runtimeLabel: 'RW-1', masterName: 'WF', masterOid: 'wf-1', masterVersion: '1.0.0',
    masterState: 'Effective', finalState: 'completed', finishedAt: new Date(), trace: [], ...over,
  } as never).returning())[0];
  it('explains a failed record and has nothing to say about a completed one', async () => {
    const { viewer } = await seed();
    const failed = await record({ finalState: 'errored' }); const done = await record({});
    expect((await why(`/api/runtime-history/${failed.id}/why`)).status).toBe(401);
    mockSessionAs(viewer);
    expect((await why(`/api/runtime-history/${failed.id}/why`)).body.findings[0]).toMatchObject({ code: 'failed' });
    expect((await why(`/api/runtime-history/${done.id}/why`)).body.findings).toEqual([]);
    expect((await why(`/api/runtime-history/${NIL}/why`)).status).toBe(404);
  });
});
