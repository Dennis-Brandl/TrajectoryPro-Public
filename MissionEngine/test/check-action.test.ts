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

import { describe, expect, test, vi } from 'vitest';
import { stepInstance, workCenter, workflow, workflowInstance } from 'mission-control-db/src/db/schema/index';
import { eq } from 'drizzle-orm';
import { makeTestDb } from './helpers/db.js';
import { testDeps } from './helpers/pump.js';
import { ActionClient } from '../src/actions/client.js';
import { httpActionInvoker } from '../src/actions/invoker.js';
import { checkAction } from '../src/actions/check-action.js';
import { createInternalApp } from '../src/api/internal.js';
import { loadConfig } from '../src/config.js';

const SPEC = { local_id: 'wf', oid: 'wf-int', version: '1.0.0', last_modified_date: '2026-01-01', steps: [], connections: [] };
const SERVER = 'http://actions.test';

async function seed(db: any, over: object = {}) {
  const [wc] = await db.insert(workCenter).values({ name: `wc-${Math.random()}`, path: `p${Math.random()}` }).returning();
  const [wf] = await db.insert(workflow).values({ workCenterId: wc.id, oid: 'wf-int', name: 'wf-int', version: '1.0.0', state: 'Approved', specJsonb: SPEC }).returning();
  const run = async (n: number) => (await db.insert(workflowInstance).values({
    workflowId: wf.id, workCenterId: wc.id, triggeredBy: 'manual', status: 'running', specJsonb: SPEC,
    runtimeNumber: n, runtimeLabel: `RW-${n}`, masterName: 'wf-int', masterOid: 'wf-int', masterVersion: '1.0.0', masterState: 'Approved',
  }).returning())[0].id as string;
  const instanceId = await run(1); const otherId = await run(2);
  const [step] = await db.insert(stepInstance).values({
    workflowInstanceId: instanceId, nodeOid: 'wf-int', stepOid: 's-1', stepType: 'ACTION PROXY', state: 'WAITING_ACTION',
    actionInstanceId: 'ai-1', actionServerUri: SERVER, ...over,
  }).returning();
  return { instanceId, otherId, stepId: step.id as string };
}
function depsWith(fetchImpl: any, allow: string[] = [SERVER]) {
  return testDeps({
    config: loadConfig({ DATABASE_URL: 'unused', SCRIPT_TIMEOUT_MS: '200', ENGINE_INTERNAL_TOKEN: 'secret-1' } as any),
    invoker: httpActionInvoker(new ActionClient(allow, fetchImpl), async () => null),
  });
}
const answer = (status: number, body: unknown = {}) => vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify(body), { status }));

describe('checkAction', () => {
  test.each([
    ['answering', answer(200, { data: { state: 'RUNNING' } }), { result: 'answering', state: 'RUNNING' }],
    ['lost', answer(404), { result: 'lost' }],
    ['refused', answer(401), { result: 'refused' }],
    ['refused', answer(403), { result: 'refused' }],
    ['failing', answer(500), { result: 'failing' }],
    ['unreachable', answer(502), { result: 'unreachable' }],
    ['unreachable', vi.fn(async () => { throw new TypeError('fetch failed', { cause: new Error('connect ECONNREFUSED') }); }), { result: 'unreachable', message: 'fetch failed: connect ECONNREFUSED' }],
  ])('%s (%#)', async (_name, fetchImpl, expected) => {
    const { db, close } = await makeTestDb();
    try {
      const s = await seed(db);
      expect(await checkAction(db, depsWith(fetchImpl), s.instanceId, s.stepId)).toMatchObject(expected);
      // Only ever asks: one GET, no command.
      expect(fetchImpl).toHaveBeenCalledTimes(1);
      expect((fetchImpl.mock.calls[0] as any)[1]?.method ?? 'GET').toBe('GET');
    } finally { await close(); }
  });

  test('a server outside the allowlist is refused without being contacted', async () => {
    const { db, close } = await makeTestDb();
    try {
      const s = await seed(db); const fetchImpl = answer(200);
      expect(await checkAction(db, depsWith(fetchImpl, []), s.instanceId, s.stepId)).toMatchObject({ result: 'refused' });
      expect(fetchImpl).not.toHaveBeenCalled();
    } finally { await close(); }
  });
  test('a server that never answers is unreachable within the time limit', async () => {
    const { db, close } = await makeTestDb();
    try {
      const s = await seed(db);
      const hang = vi.fn(() => new Promise<Response>(() => {}));
      expect(await checkAction(db, depsWith(hang), s.instanceId, s.stepId, 20)).toMatchObject({ result: 'unreachable' });
    } finally { await close(); }
  });
  test('an action that was never sent', async () => {
    const { db, close } = await makeTestDb();
    try {
      const s = await seed(db, { actionInstanceId: null, actionServerUri: null });
      expect(await checkAction(db, depsWith(answer(200)), s.instanceId, s.stepId)).toMatchObject({ result: 'not_sent' });
    } finally { await close(); }
  });
  test('an action the engine removed because the step finished meanwhile is not called lost', async () => {
    const { db, close } = await makeTestDb();
    try {
      const s = await seed(db);
      const finishing = vi.fn(async () => {
        await db.update(stepInstance).set({ state: 'COMPLETED' }).where(eq(stepInstance.id, s.stepId));
        return new Response('{}', { status: 404 });
      });
      expect(await checkAction(db, depsWith(finishing), s.instanceId, s.stepId)).toEqual({ result: 'answering', state: 'COMPLETED' });
    } finally { await close(); }
  });
  test('a step of another run is unknown', async () => {
    const { db, close } = await makeTestDb();
    try {
      const s = await seed(db);
      expect(await checkAction(db, depsWith(answer(200)), s.otherId, s.stepId)).toBeNull();
    } finally { await close(); }
  });
});

test('the route needs the token, answers the check, and 404s a step of another run', async () => {
  const { db, close } = await makeTestDb();
  try {
    const s = await seed(db);
    const app = createInternalApp(db, depsWith(answer(200, { data: { state: 'RUNNING' } })), null);
    const post = (id: string, step: string, token?: string) =>
      app.request(`/internal/instances/${id}/steps/${step}/check-action`, { method: 'POST', headers: token ? { 'x-internal-token': token } : {} });
    expect((await post(s.instanceId, s.stepId)).status).toBe(401);
    const ok = await post(s.instanceId, s.stepId, 'secret-1');
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ ok: true, check: { result: 'answering', state: 'RUNNING' } });
    expect((await post(s.otherId, s.stepId, 'secret-1')).status).toBe(404);
    expect((await post(s.instanceId, 'nope', 'secret-1')).status).toBe(404);
  } finally { await close(); }
});
