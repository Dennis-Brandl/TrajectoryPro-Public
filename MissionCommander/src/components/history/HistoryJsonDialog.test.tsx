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
// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { runtimeHistory } from '@/lib/api/runtime-history';
import type { HistoryExportParams } from '@/lib/api/types';
import { HistoryJsonDialog } from './HistoryJsonDialog';

vi.mock('@/lib/api/runtime-history', () => ({
  runtimeHistory: { exportCount: vi.fn(), exportUrl: vi.fn() },
}));

// cleanup() first, then restore: see PurgeDialog.test.tsx.
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const urlOf = (p: HistoryExportParams) => `/api/runtime-history/export?${JSON.stringify(p)}`;

function renderDialog(
  filters: HistoryExportParams = {}, counts: { workflowRuns: number; schedulePasses: number } = { workflowRuns: 128, schedulePasses: 6 },
  workCenterName?: string,
) {
  const countSpy = vi.mocked(runtimeHistory.exportCount).mockResolvedValue(counts);
  vi.mocked(runtimeHistory.exportUrl).mockImplementation(urlOf);
  const onClose = vi.fn();
  render(<HistoryJsonDialog filters={filters} workCenterName={workCenterName} onClose={onClose} />);
  return { countSpy, onClose };
}
const setFrom = (value: string) => fireEvent.change(screen.getByLabelText('From'), { target: { value } });
const setTo = (value: string) => fireEvent.change(screen.getByLabelText('To'), { target: { value } });

describe('HistoryJsonDialog — what it starts with', () => {
  it("starts with the list's From/To", async () => {
    renderDialog({ from: '2026-12-01T00:00', to: '2026-12-11T23:59' });
    expect(screen.getByRole('heading', { name: 'Download history as JSON' })).toBeInTheDocument();
    expect(screen.getByLabelText('From')).toHaveValue('2026-12-01T00:00');
    expect(screen.getByLabelText('To')).toHaveValue('2026-12-11T23:59');
    await screen.findByText(/will be saved/);
  });

  it('shows the other filters as "Also applied"', async () => {
    renderDialog({ state: 'completed', search: 'mix', workCenterId: 'w1' }, undefined, 'Packaging');
    expect(screen.getByText('Also applied: Completed · name contains "mix" · Work center: Packaging')).toBeInTheDocument();
    await screen.findByText(/will be saved/);
  });

  it('names the deleted-work-centers scope', async () => {
    renderDialog({ orphans: true });
    expect(screen.getByText('Also applied: Deleted work centers')).toBeInTheDocument();
    await screen.findByText(/will be saved/);
  });

  it('has no "Also applied" line without other filters, or for a work center with no name given', async () => {
    renderDialog({ from: '2026-12-01T00:00', workCenterId: 'w1' });
    expect(screen.queryByText(/Also applied/)).not.toBeInTheDocument();
    await screen.findByText(/will be saved/);
  });
});

describe('HistoryJsonDialog — count', () => {
  it('shows the count for the dates and filters, and enables Download', async () => {
    const { countSpy } = renderDialog({ from: '2026-12-01T00:00', workCenterId: 'w1' });
    expect(await screen.findByText('128 workflow runs and 6 schedule passes will be saved.')).toBeInTheDocument();
    expect(countSpy).toHaveBeenLastCalledWith({ from: '2026-12-01T00:00', to: undefined, workCenterId: 'w1' });
    expect(screen.getByRole('link', { name: 'Download' })).toBeInTheDocument();
  });

  it('uses the singular for one of each', async () => {
    renderDialog({}, { workflowRuns: 1, schedulePasses: 1 });
    expect(await screen.findByText('1 workflow run and 1 schedule pass will be saved.')).toBeInTheDocument();
  });

  it('leaves schedule passes out of the sentence under a state filter', async () => {
    renderDialog({ state: 'errored' }, { workflowRuns: 5, schedulePasses: 0 });
    expect(await screen.findByText('5 workflow runs will be saved.')).toBeInTheDocument();
  });

  it('re-counts once after rapid date edits, keeping the other filters', async () => {
    vi.useFakeTimers();
    try {
      const { countSpy } = renderDialog({ state: 'completed', workCenterId: 'w1' });
      await act(async () => { await vi.advanceTimersByTimeAsync(300); });
      expect(countSpy).toHaveBeenCalledTimes(1);

      setFrom('2026-08-01T00:00');
      setFrom('2026-08-02T00:00');
      setFrom('2026-08-03T00:00');
      // Not trustworthy while a newer range is waiting to be counted.
      expect(screen.queryByRole('link', { name: 'Download' })).not.toBeInTheDocument();
      await act(async () => { await vi.advanceTimersByTimeAsync(299); });
      expect(countSpy).toHaveBeenCalledTimes(1);
      await act(async () => { await vi.advanceTimersByTimeAsync(1); });
      expect(countSpy).toHaveBeenCalledTimes(2);
      expect(countSpy).toHaveBeenLastCalledWith({ state: 'completed', workCenterId: 'w1', from: '2026-08-03T00:00', to: undefined });
    } finally {
      vi.useRealTimers();
    }
  });

  it('nothing to save disables Download', async () => {
    renderDialog({}, { workflowRuns: 0, schedulePasses: 0 });
    expect(await screen.findByText('Nothing in this range.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download' })).toBeDisabled();
    expect(screen.queryByRole('link', { name: 'Download' })).not.toBeInTheDocument();
  });

  it('From after To disables Download and is not counted', async () => {
    const { countSpy } = renderDialog({ from: '2026-12-01T00:00' });
    await screen.findByText(/will be saved/);
    countSpy.mockClear();
    setTo('2026-11-01T00:00');
    expect(screen.getByText('From must be before To')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download' })).toBeDisabled();
    await new Promise((r) => setTimeout(r, 400));
    expect(countSpy).not.toHaveBeenCalled();
  });

  it('a failed count says so and keeps Download disabled', async () => {
    vi.mocked(runtimeHistory.exportCount).mockRejectedValue(new Error('boom'));
    vi.mocked(runtimeHistory.exportUrl).mockImplementation(urlOf);
    render(<HistoryJsonDialog filters={{}} onClose={vi.fn()} />);
    expect(await screen.findByText('Could not count the histories')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download' })).toBeDisabled();
  });
});

describe('HistoryJsonDialog — download', () => {
  it('Download is a link to the export with the range file name, and closes the dialog', async () => {
    const { onClose } = renderDialog({ state: 'completed', from: '2026-12-01T00:00' });
    await screen.findByText(/will be saved/);
    setTo('2026-12-11T23:59');
    const link = await screen.findByRole('link', { name: 'Download' });
    expect(link).toHaveAttribute('href', urlOf({ state: 'completed', from: '2026-12-01T00:00', to: '2026-12-11T23:59' }));
    expect(link).toHaveAttribute('download', 'History 2026-12-01 0000 to 2026-12-11 2359.json');
    link.addEventListener('click', (e) => e.preventDefault()); // jsdom cannot navigate
    await userEvent.click(link);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('an emptied date means no limit on that side', async () => {
    const { countSpy } = renderDialog({ from: '2026-12-01T00:00', to: '2026-12-11T23:59' });
    await screen.findByText(/will be saved/);
    setFrom('');
    const link = await screen.findByRole('link', { name: 'Download' });
    expect(countSpy).toHaveBeenLastCalledWith({ from: undefined, to: '2026-12-11T23:59' });
    expect(link).toHaveAttribute('download', 'History start to 2026-12-11 2359.json');
  });

  it('Cancel closes without downloading', async () => {
    const { onClose } = renderDialog();
    await screen.findByText(/will be saved/);
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
