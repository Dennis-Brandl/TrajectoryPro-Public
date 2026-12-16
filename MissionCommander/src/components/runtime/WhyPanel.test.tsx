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

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Diagnosis, Finding } from '@/lib/api/types';
import { WhyButton } from './WhyButton';
import { WhyPanel } from './WhyPanel';

const SINCE = '2026-12-15T10:14:00.000Z';
const UNTIL = '2026-12-15T12:00:00.000Z';
const finding = (over: Partial<Finding> = {}): Finding => ({
  code: 'resource_held', stepInstanceId: 's1', stepName: 'Weigh Flour', title: 'Weigh Flour is waiting for Scale 2.',
  details: ['RW-1042 holds it, at step Weigh Sugar.'], suggestions: ['Wait until it is released.'],
  since: null, until: null, values: [], errorText: null, runs: [], ...over,
});
const answer = (...findings: Finding[]): Diagnosis => ({ checkedAt: SINCE, findings });
afterEach(cleanup);

describe('WhyPanel', () => {
  it('shows the cause, the facts, what to do, the times in local time, the values and the original error', async () => {
    render(<WhyPanel onClose={vi.fn()} load={async () => answer(finding({
      since: SINCE, until: UNTIL, values: [{ name: 'Temp', value: '40' }], errorText: 'ActionFailed: No lot',
    }))} />);
    expect(await screen.findByText('Weigh Flour is waiting for Scale 2.')).toBeInTheDocument();
    expect(screen.getByText('RW-1042 holds it, at step Weigh Sugar.')).toBeInTheDocument();
    expect(screen.getByText('Wait until it is released.')).toBeInTheDocument();
    expect(screen.getByText(`Since ${new Date(SINCE).toLocaleString()}`)).toBeInTheDocument();
    expect(screen.getByText(`Until ${new Date(UNTIL).toLocaleString()}`)).toBeInTheDocument();
    expect(screen.getByText('Temp')).toBeInTheDocument();
    expect(screen.getByText('40')).toBeInTheDocument();
    expect(screen.getByText('ActionFailed: No lot')).toBeInTheDocument();
  });

  it('Check again loads again', async () => {
    const load = vi.fn().mockResolvedValueOnce(answer(finding())).mockResolvedValueOnce(answer(finding({ title: 'Weigh Flour is running.' })));
    render(<WhyPanel onClose={vi.fn()} load={load} />);
    await screen.findByText('Weigh Flour is waiting for Scale 2.');
    await userEvent.click(screen.getByRole('button', { name: 'Check again' }));
    expect(await screen.findByText('Weigh Flour is running.')).toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('a failed load says so and can be tried again', async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error('x')).mockResolvedValueOnce(answer(finding()));
    render(<WhyPanel onClose={vi.fn()} load={load} />);
    expect(await screen.findByText('Could not work this out. Try again.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Check again' }));
    expect(await screen.findByText('Weigh Flour is waiting for Scale 2.')).toBeInTheDocument();
    expect(screen.queryByText('Could not work this out. Try again.')).toBeNull();
  });

  it('links to the runs it names, only where they can be opened', async () => {
    const onOpenRun = vi.fn();
    const load = async () => answer(finding({ runs: [{ id: 'run-2', label: 'RW-1042' }] }));
    const { unmount } = render(<WhyPanel onClose={vi.fn()} onOpenRun={onOpenRun} load={load} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Open RW-1042' }));
    expect(onOpenRun).toHaveBeenCalledWith('run-2');
    unmount();
    render(<WhyPanel onClose={vi.fn()} load={load} />);
    await screen.findByText('Weigh Flour is waiting for Scale 2.');
    expect(screen.queryByRole('button', { name: 'Open RW-1042' })).toBeNull();
  });

  it('ignores an answer that comes after a newer one, and one for a closed panel', async () => {
    let first: (d: Diagnosis) => void = () => {};
    const load = vi.fn().mockImplementationOnce(() => new Promise<Diagnosis>((r) => { first = r; }));
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { unmount } = render(<WhyPanel onClose={vi.fn()} load={load} />);
    expect(screen.getByText('Checking…')).toBeInTheDocument();
    unmount();
    await act(async () => { first(answer(finding())); });
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });

  it('gives its buttons the size the screen asks for', async () => {
    render(<WhyPanel onClose={vi.fn()} onOpenRun={vi.fn()} buttonClassName="min-h-11" load={async () => answer(finding({ runs: [{ id: 'run-2', label: 'RW-1042' }] }))} />);
    await screen.findByRole('button', { name: 'Open RW-1042' });
    for (const b of screen.getAllByRole('button')) expect(b).toHaveClass('min-h-11');
  });

  it('closes', async () => {
    const onClose = vi.fn();
    render(<WhyPanel onClose={onClose} load={async () => answer(finding())} />);
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalled();
  });
});

describe('WhyButton', () => {
  it('names what it explains and says whether its panel is open', async () => {
    const onToggle = vi.fn();
    const { rerender } = render(<WhyButton label="Mix" open={false} onToggle={onToggle} />);
    const button = screen.getByRole('button', { name: 'Why? Mix' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(button);
    expect(onToggle).toHaveBeenCalled();
    rerender(<WhyButton label="Mix" open onToggle={onToggle} />);
    expect(screen.getByRole('button', { name: 'Why? Mix' })).toHaveAttribute('aria-expanded', 'true');
  });
});
