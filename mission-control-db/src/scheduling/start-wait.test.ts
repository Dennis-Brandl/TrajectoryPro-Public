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

// Offset (start list) and Delay (chains), spec 2026-12-07.

import { expect, test } from 'vitest';
import { asc, eq } from 'drizzle-orm';
import { makeTestDb } from '../../test/helpers/db.js';
import {
  workCenter, workflow, workflowInstance, runtimeHistory, runtimeSchedule, runtimeScheduleItem,
  scheduleOccurrence, scheduleItemRun, type ScheduleItemRun,
} from '../db/schema/index.js';
import { createMasterSchedule, getMasterSchedule } from './master-dao.js';
import { parseScheduleDefinition } from './definition.js';
import { enableMasterSchedule } from './enable.js';
import { cancelRuntimeSchedule, pauseRuntimeSchedule, resumeRuntimeSchedule, setRuntimeItemDisabled } from './controls.js';
import { getRuntimeSchedule, listOccurrences } from './runtime-dao.js';
import { runScheduleTick } from './tick.js';

const ENABLED_AT = new Date('2026-11-08T12:00:00Z');
const at = (hms: string) => new Date(`2026-11-09T${hms.length === 5 ? `${hms}:00` : hms}Z`);
const ONCE = { type: 'once', at: '2026-11-09T08:00' };
const actor = { kind: 'system' } as const;
const NAMES = ['Prep', 'Bake', 'Plate', 'Clean'];

const specOf = (name: string) => ({
  oid: `wf-${name}`, local_id: name, starting_parameter_specifications: [],
  output_parameter_specifications: [], steps: [{ local_id: 'Only', oid: `s-${name}`, step_type: 'START' }], connections: [],
});

const STAGGERED = [
  { workflow: { name: 'Prep' } },
  { workflow: { name: 'Bake' }, offsetSeconds: 120 },
  { workflow: { name: 'Plate' }, offsetSeconds: 120 },
];
const DELAYED = [{
  workflow: { name: 'Prep' },
  chain: [
    { workflow: { name: 'Bake' }, triggerOn: ['completed'], delaySeconds: 25 },
    { workflow: { name: 'Clean' }, triggerOn: ['completed'] },
  ],
}];

async function setup() {
  const t = await makeTestDb();
  const [wc] = await t.db.insert(workCenter).values({ name: 'Kitchen', timeZone: 'UTC' }).returning();
  for (const name of NAMES) {
    await t.db.insert(workflow).values({
      oid: `wf-${name}`, name, workCenterId: wc!.id, version: '1.0.0', state: 'Effective', specJsonb: specOf(name),
    });
  }
  const db = t.db as any;
  const enable = async (items: unknown[]) => {
    const m = await createMasterSchedule(db, wc!.id, { name: 'Lunch', recurrence: ONCE, items }, actor);
    const { runtime } = await enableMasterSchedule(db, m.id, actor, ENABLED_AT);
    return { masterId: m.id, id: runtime.id };
  };
  const tick = (now: Date) => runScheduleTick(db, now);
  const runs = async (id: string): Promise<Record<string, ScheduleItemRun>> => {
    const [occ] = await t.db.select().from(scheduleOccurrence)
      .where(eq(scheduleOccurrence.runtimeScheduleId, id)).orderBy(asc(scheduleOccurrence.number));
    const items = await t.db.select().from(runtimeScheduleItem).where(eq(runtimeScheduleItem.runtimeScheduleId, id));
    const rows = await t.db.select().from(scheduleItemRun).where(eq(scheduleItemRun.occurrenceId, occ!.id));
    return Object.fromEntries(rows.map((r) => [items.find((i) => i.id === r.itemId)!.masterName, r]));
  };
  const statuses = async (id: string) => Object.fromEntries(Object.entries(await runs(id)).map(([k, r]) => [k, r.status]));
  const endRun = async (run: ScheduleItemRun, finishedAt: Date) => {
    const [i] = await t.db.select().from(workflowInstance).where(eq(workflowInstance.id, run.workflowInstanceId!));
    await t.db.insert(runtimeHistory).values({
      workflowInstanceId: i!.id, workCenterId: wc!.id, workCenterName: 'Kitchen',
      runtimeNumber: i!.runtimeNumber, runtimeLabel: i!.runtimeLabel,
      masterName: i!.masterName, masterOid: i!.masterOid, masterVersion: i!.masterVersion, masterState: i!.masterState,
      finalState: 'completed', finishedAt, startingParams: i!.startingParams, trace: [], outputs: null,
    });
    await t.db.delete(workflowInstance).where(eq(workflowInstance.id, i!.id));
  };
  const status = async (id: string) =>
    (await t.db.select().from(runtimeSchedule).where(eq(runtimeSchedule.id, id)))[0]!.status;
  return { ...t, db, wc: wc!, enable, tick, runs, statuses, endRun, status };
}

test('definition: Offset belongs to the start list, Delay to chains, whole seconds up to 24 hours, 0 left out', () => {
  const base = { name: 'S', recurrence: ONCE };
  const ok = parseScheduleDefinition({ ...base, items: [
    { workflow: { name: 'A' }, offsetSeconds: 0 },
    { workflow: { name: 'B' }, offsetSeconds: 86_400, chain: [{ workflow: { name: 'C' }, triggerOn: ['completed'], delaySeconds: 25 }] },
  ] });
  expect(ok.ok && ok.value.items).toEqual([
    { workflow: { name: 'A' } },
    { workflow: { name: 'B' }, offsetSeconds: 86_400, chain: [{ workflow: { name: 'C' }, triggerOn: ['completed'], delaySeconds: 25 }] },
  ]);

  const codes = (items: unknown[]) => {
    const r = parseScheduleDefinition({ ...base, items });
    return r.ok ? [] : r.problems.map((p) => `${p.path} ${p.code}`);
  };
  expect(codes([{ workflow: { name: 'A' }, delaySeconds: 5 }])).toEqual(['items[0].delaySeconds DELAY_NOT_ALLOWED']);
  expect(codes([{ workflow: { name: 'A' }, chain: [{ workflow: { name: 'B' }, triggerOn: ['completed'], offsetSeconds: 5 }] }]))
    .toEqual(['items[0].chain[0].offsetSeconds OFFSET_NOT_ALLOWED']);
  for (const bad of [-1, 1.5, 86_401, '60']) {
    expect(codes([{ workflow: { name: 'A' }, offsetSeconds: bad }])).toEqual(['items[0].offsetSeconds START_WAIT_INVALID']);
  }
});

test('the Master keeps Offset and Delay, and Enable freezes them onto the Runtime items', async () => {
  const s = await setup();
  try {
    const { masterId, id } = await s.enable([...STAGGERED.slice(0, 2), ...DELAYED.map((d) => ({ ...d, offsetSeconds: 30 }))]);
    const master = await getMasterSchedule(s.db, masterId);
    expect(master!.items[1]).toEqual({ workflow: { name: 'Bake' }, offsetSeconds: 120 });
    expect(master!.items[2]!.offsetSeconds).toBe(30);
    expect(master!.items[2]!.chain![0]).toMatchObject({ delaySeconds: 25 });
    expect(master!.items[2]!.chain![1]).not.toHaveProperty('delaySeconds');

    const detail = await getRuntimeSchedule(s.db, id);
    expect(detail!.items.map((i) => i.startWaitSeconds)).toEqual([0, 120, 30]);
    expect(detail!.items[2]!.children.map((c) => c.startWaitSeconds)).toEqual([25, 0]);
  } finally { await s.close(); }
});

test('Offset: each start-list workflow starts its Offset after the previous one, and waits until then', async () => {
  const s = await setup();
  try {
    const { id } = await s.enable(STAGGERED);
    await s.tick(at('08:00'));
    const first = await s.runs(id);
    expect(first.Prep!.status).toBe('started');
    expect(first.Bake).toMatchObject({ status: 'waiting', dueAt: at('08:02'), workflowInstanceId: null });
    expect(first.Plate).toMatchObject({ status: 'waiting', dueAt: at('08:04') });

    const page = await listOccurrences(s.db, id, { limit: 10, offset: 0 });
    expect(page.rows[0]!.runs.find((r) => r.itemName === 'Bake')).toMatchObject({ status: 'waiting', dueAt: at('08:02') });

    await s.tick(at('08:01:59'));
    expect(await s.statuses(id)).toEqual({ Prep: 'started', Bake: 'waiting', Plate: 'waiting' });
    await s.tick(at('08:02:03'));
    expect(await s.statuses(id)).toEqual({ Prep: 'started', Bake: 'started', Plate: 'waiting' });
    const bake = (await s.runs(id)).Bake!;
    const [instance] = await s.db.select().from(workflowInstance).where(eq(workflowInstance.id, bake.workflowInstanceId!));
    expect(instance).toMatchObject({ triggeredBy: 'schedule', scheduleLabel: 'RS-1 / occurrence 1', scheduleItemRunId: bake.id });

    // A once schedule stays on while a workflow is still waiting.
    expect(await s.status(id)).toBe('active');
    await s.tick(at('08:04'));
    expect(await s.statuses(id)).toEqual({ Prep: 'started', Bake: 'started', Plate: 'started' });
  } finally { await s.close(); }
});

test('Offset: a disabled workflow keeps its place in the timing; disabled or not is decided at its due time', async () => {
  const s = await setup();
  try {
    const { id } = await s.enable(STAGGERED);
    const detail = await getRuntimeSchedule(s.db, id);
    const [, bake, plate] = detail!.items;
    await setRuntimeItemDisabled(s.db, bake!.id, true, actor, ENABLED_AT);
    await setRuntimeItemDisabled(s.db, plate!.id, true, actor, ENABLED_AT);
    await s.tick(at('08:00'));
    expect(await s.statuses(id)).toEqual({ Prep: 'started', Bake: 'waiting', Plate: 'waiting' });
    expect((await s.runs(id)).Plate!.dueAt).toEqual(at('08:04'));

    // Re-enabled before its time, Plate starts; Bake, still disabled, is skipped.
    await setRuntimeItemDisabled(s.db, plate!.id, false, actor, at('08:01'));
    await s.tick(at('08:02'));
    await s.tick(at('08:04'));
    expect(await s.statuses(id)).toEqual({ Prep: 'started', Bake: 'skipped_disabled', Plate: 'started' });
  } finally { await s.close(); }
});

test('Offset: a disabled first workflow due at the firing is skipped then', async () => {
  const s = await setup();
  try {
    const { id } = await s.enable(STAGGERED);
    const detail = await getRuntimeSchedule(s.db, id);
    await setRuntimeItemDisabled(s.db, detail!.items[0]!.id, true, actor, ENABLED_AT);
    await s.tick(at('08:00'));
    expect(await s.statuses(id)).toEqual({ Prep: 'skipped_disabled', Bake: 'waiting', Plate: 'waiting' });
  } finally { await s.close(); }
});

test('Resume keeps what is left of an Offset or Delay: a held workflow not yet due waits again', async () => {
  const s = await setup();
  try {
    const { id } = await s.enable(STAGGERED);
    await s.tick(at('08:00'));
    await pauseRuntimeSchedule(s.db, id, actor, at('08:00:30'));
    await resumeRuntimeSchedule(s.db, id, {}, actor, at('08:01'));
    expect(await s.runs(id)).toMatchObject({ Bake: { status: 'waiting', dueAt: at('08:02') }, Plate: { status: 'waiting' } });
    await s.tick(at('08:01:30'));
    expect(await s.statuses(id)).toEqual({ Prep: 'started', Bake: 'waiting', Plate: 'waiting' });
    await s.tick(at('08:02'));
    expect(await s.statuses(id)).toEqual({ Prep: 'started', Bake: 'started', Plate: 'waiting' });
  } finally { await s.close(); }
});

test('Delay: a chained workflow starts its Delay after the parent ends; one with no Delay starts at once', async () => {
  const s = await setup();
  try {
    const { id } = await s.enable(DELAYED);
    await s.tick(at('08:00'));
    await s.endRun((await s.runs(id)).Prep!, at('08:30'));
    await s.tick(at('08:30:05'));
    expect(await s.runs(id)).toMatchObject({
      Prep: { status: 'finished' }, Clean: { status: 'started' }, Bake: { status: 'waiting', dueAt: at('08:30:25') },
    });
    expect((await s.runs(id)).Bake!.parentRunId).toBe((await s.runs(id)).Prep!.id);

    await s.tick(at('08:30:20'));
    expect((await s.runs(id)).Bake!.status).toBe('waiting');
    await s.tick(at('08:30:25'));
    expect((await s.runs(id)).Bake!.status).toBe('started');
  } finally { await s.close(); }
});

test('Delay: an ending seen after its Delay has already run out starts the chain on that tick', async () => {
  const s = await setup();
  try {
    const { id } = await s.enable(DELAYED);
    await s.tick(at('08:00'));
    await s.endRun((await s.runs(id)).Prep!, at('08:30'));
    await s.tick(at('08:31'));
    expect((await s.runs(id)).Bake!.status).toBe('started');
  } finally { await s.close(); }
});

test('Delay: a chained workflow with no Delay starts at once even when the parent\'s end is stamped ahead of this clock', async () => {
  const s = await setup();
  try {
    const { id } = await s.enable(DELAYED);
    await s.tick(at('08:00'));
    // Another engine's clock ran ahead: the ending is stamped later than this tick's now.
    await s.endRun((await s.runs(id)).Prep!, at('08:30'));
    await s.tick(at('08:29'));
    expect(await s.runs(id)).toMatchObject({ Clean: { status: 'started', dueAt: null }, Bake: { status: 'waiting' } });
  } finally { await s.close(); }
});

test('Pause holds a waiting workflow, Resume starts it, and Cancel drops what is waiting', async () => {
  const s = await setup();
  try {
    const { id } = await s.enable(STAGGERED);
    await s.tick(at('08:00'));
    await pauseRuntimeSchedule(s.db, id, actor, at('08:01'));
    expect(await s.statuses(id)).toEqual({ Prep: 'started', Bake: 'held', Plate: 'held' });
    await s.tick(at('08:05'));
    expect(await s.statuses(id)).toEqual({ Prep: 'started', Bake: 'held', Plate: 'held' });

    const plate = (await s.runs(id)).Plate!;
    await resumeRuntimeSchedule(s.db, id, { heldChains: { start: [(await s.runs(id)).Bake!.id], skip: [plate.id] } }, actor, at('08:06'));
    await s.tick(at('08:06'));
    expect(await s.statuses(id)).toEqual({ Prep: 'started', Bake: 'started', Plate: 'skipped_on_resume' });
  } finally { await s.close(); }

  const c = await setup();
  try {
    const { id } = await c.enable(STAGGERED);
    await c.tick(at('08:00'));
    await cancelRuntimeSchedule(c.db, id, 'Kitchen closed', actor, at('08:01'));
    expect(await c.statuses(id)).toEqual({ Prep: 'started', Bake: 'cancelled', Plate: 'cancelled' });
    await c.tick(at('08:05'));
    expect(await c.statuses(id)).toEqual({ Prep: 'started', Bake: 'cancelled', Plate: 'cancelled' });
  } finally { await c.close(); }
});
