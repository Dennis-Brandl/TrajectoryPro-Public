// @vitest-environment jsdom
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

// Offset (start list) and Delay (chains) in Commander, spec 2026-12-07.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
vi.mock('@/lib/api/schedules', () => ({
  schedules: {
    workflowOptions: vi.fn(), createMaster: vi.fn(), replaceMaster: vi.fn(), previewRecurrence: vi.fn(),
    clock: vi.fn(async () => ({ timeZone: 'UTC', workCenterZoneSet: true })),
    getRuntime: vi.fn(), occurrences: vi.fn(), events: vi.fn(), acknowledge: vi.fn(),
  },
}));
import { schedules } from '@/lib/api/schedules';
import type { MasterScheduleRecord, MasterScheduleView, ScheduleDefinition } from '@/lib/api/types';
import { parseScheduleDefinition } from 'mission-control-db/src/scheduling/definition';
import { MasterScheduleEditor } from './MasterScheduleEditor';
import { RuntimeScheduleDetail } from './RuntimeScheduleDetail';
import { fromDefinition, toDefinition } from './master-schedule-model';
import { buildMasterScheduleModel } from './master-schedule-pdf';
import { waitText } from './schedule-format';
import { detail, item } from './fixtures';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const REC = { type: 'daily', every: 1, times: ['06:00'], range: { startDate: '2026-11-09', noEnd: true } } as const;
const DEF: ScheduleDefinition = {
  name: 'Lunch', recurrence: REC,
  items: [
    { workflow: { name: 'Prep' }, chain: [{ workflow: { name: 'Clean' }, triggerOn: ['completed'], delaySeconds: 25 }] },
    { workflow: { name: 'Bake' }, offsetSeconds: 120 },
  ],
} as ScheduleDefinition;
const master = (over: Partial<MasterScheduleView> = {}): MasterScheduleView => ({
  id: 'm1', workCenterId: 'w1', source: 'commander', externalKey: null, revision: 1, recurrenceText: 'Every day at 06:00',
  updatedAt: '2026-11-01T00:00:00Z', managedBy: null, ...DEF, ...over,
} as MasterScheduleView);

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(schedules.workflowOptions).mockResolvedValue([]);
  vi.mocked(schedules.previewRecurrence).mockResolvedValue({ nextFireTimes: [], recurrenceText: '', timeZone: 'UTC' } as never);
  vi.mocked(schedules.replaceMaster).mockImplementation(async (_id, d) => ({ ...master(), ...d }) as never);
});
afterEach(cleanup);

describe('Offset and Delay', () => {
  it('words a wait in plain units', () => {
    expect(waitText(25)).toBe('25 seconds');
    expect(waitText(120)).toBe('2 minutes');
    expect(waitText(5400)).toBe('1 hour 30 minutes');
    expect(waitText(61)).toBe('1 minute 1 second');
  });

  it('the editor model round-trips Offset and Delay, and the server accepts what it saves', () => {
    const out = toDefinition(fromDefinition(DEF));
    expect(out.items[1]).toEqual({ workflow: { name: 'Bake' }, offsetSeconds: 120 });
    expect(out.items[0]!.chain![0]).toMatchObject({ delaySeconds: 25 });
    expect(out.items[0]).not.toHaveProperty('offsetSeconds');
    expect(parseScheduleDefinition(out).ok).toBe(true);
  });

  it('the editor shows Offset on the start list and Delay on chains, and saves a changed unit in seconds', async () => {
    render(<MasterScheduleEditor workCenterId="w1" master={master()} onClose={vi.fn()} onSaved={vi.fn()} />);
    const bake = await screen.findByRole('listitem', { name: 'Workflow Bake' });
    const offset = within(bake).getByRole('group', { name: 'Offset' });
    expect(within(offset).getByRole('spinbutton', { name: 'Offset amount' })).toHaveValue(2);
    expect(within(offset).getByRole('combobox', { name: 'Offset unit' })).toHaveValue('60');
    expect(within(offset).getByText('after the workflow above starts')).toBeInTheDocument();

    const clean = screen.getByRole('listitem', { name: 'Workflow Clean' });
    const delay = within(clean).getByRole('group', { name: 'Delay' });
    expect(within(delay).getByRole('spinbutton', { name: 'Delay amount' })).toHaveValue(25);
    const prep = screen.getAllByRole('listitem', { name: 'Workflow Prep' })[0]!;
    expect(within(prep).getAllByText('after the scheduled time')).toHaveLength(1);

    // A number that is not whole says so, and is not saved.
    const amount = within(offset).getByRole('spinbutton', { name: 'Offset amount' });
    await userEvent.type(amount, '.5');
    expect(within(offset).getByText('Use a whole number of minutes, 0 or more.')).toBeInTheDocument();
    await userEvent.clear(amount);
    await userEvent.type(amount, '2');
    expect(within(offset).queryByText(/Use a whole number/)).toBeNull();
    await userEvent.selectOptions(within(offset).getByRole('combobox', { name: 'Offset unit' }), '1');
    const box = within(delay).getByRole('spinbutton', { name: 'Delay amount' });
    await userEvent.clear(box);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await userEvent.type(await screen.findByLabelText('Reason for the change'), 'Stagger');
    await userEvent.click(screen.getByRole('button', { name: /^Save version \d+$/ }));
    await waitFor(() => expect(schedules.replaceMaster).toHaveBeenCalled());
    const body = vi.mocked(schedules.replaceMaster).mock.calls[0]![1];
    expect(body.items[1]!.offsetSeconds).toBe(2);
    expect(body.items[0]!.chain![0]).not.toHaveProperty('delaySeconds');
  });

  it('the Runtime detail shows each wait, and a waiting run says when it starts', async () => {
    vi.mocked(schedules.getRuntime).mockResolvedValue(detail({
      items: [
        item({ id: 'i1', masterName: 'Prep', children: [item({ id: 'i3', masterName: 'Clean', triggerOn: ['completed'], startWaitSeconds: 25 })] }),
        item({ id: 'i2', masterName: 'Bake', startWaitSeconds: 120 }),
      ],
    }));
    vi.mocked(schedules.occurrences).mockResolvedValue({ total: 1, rows: [{
      id: 'o1', number: 1, scheduledAt: '2026-11-09T15:00:00Z', firedAt: '2026-11-09T15:00:02Z', origin: 'on_time',
      runs: [{ id: 'r2', itemId: 'i2', itemName: 'Bake', parentRunId: null, runtimeLabel: null, status: 'waiting', finalState: null,
        detail: null, dueAt: '2026-11-09T15:02:00Z', acknowledgedAt: null, open: null }],
    }] } as never);
    vi.mocked(schedules.events).mockResolvedValue({ rows: [], total: 0 });
    render(<RuntimeScheduleDetail runtimeId="r1" canControl onBack={() => {}} />);
    expect(await screen.findByText('Offset 2 minutes')).toBeInTheDocument();
    expect(screen.getByText('Delay 25 seconds')).toBeInTheDocument();
    expect(await screen.findByText('Waiting')).toBeInTheDocument();
    expect(screen.getByText(/^starts Mon Nov 9, \d\d:02:00$/)).toBeInTheDocument();
  });

  it('the PDF says how each workflow waits', () => {
    const record = { workCenterName: 'Kitchen', timeZone: 'UTC', master: master(), changes: [] } as unknown as MasterScheduleRecord;
    const rows = buildMasterScheduleModel(record, { now: new Date('2026-11-09T20:00:00Z'), loginName: 'qa' }).workflows;
    expect(rows.map((r) => [r.number, r.starts])).toEqual([
      ['1', 'At each scheduled time'],
      ['1.1', '25 seconds after 1 completes'],
      ['2', '2 minutes after workflow 1 starts'],
    ]);
  });
});
