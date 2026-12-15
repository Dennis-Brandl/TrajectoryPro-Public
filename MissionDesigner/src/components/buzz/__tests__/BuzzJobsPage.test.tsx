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

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { BuzzJobsPage } from '@/components/buzz/BuzzJobsPage'
import { buzzApi } from '@/lib/buzz/buzzApi'
import { ApiError } from '@/stores/specificationStore/apiClient'
import { usePrincipalStore } from '@/stores/principalStore'
import type { AdminJob, JobSummary } from '@/lib/buzz/types'

const navigate = vi.fn()
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigate }))
vi.mock('@/lib/buzz/buzzApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/buzz/buzzApi')>()
  return { ...actual, buzzApi: { listJobs: vi.fn(), listAllJobs: vi.fn(), remove: vi.fn() } }
})

const job = (patch: Partial<JobSummary> = {}): JobSummary => ({
  id: 'job1',
  owner: { userId: 'u1', userName: 'Lynn', teamId: 'team-a', libraryId: 'lib1' },
  draftName: 'Simple Syrup',
  fileName: 'Simple Syrup SOP.pdf',
  fileBytes: 1000,
  status: 'done',
  createdAt: '2026-12-14T10:00:00.000Z',
  model: 'qwen3.5:9b',
  draftsCreated: [],
  ...patch,
})
const adminJob: AdminJob = {
  id: 'job9',
  userId: 'u2',
  userName: 'Sam',
  fileName: 'Cleaning.pdf',
  fileBytes: 2000,
  status: 'running',
  createdAt: '2026-12-14T11:00:00.000Z',
  model: 'qwen3.5:9b',
}
const signIn = (isAdministrator: boolean) =>
  usePrincipalStore.setState({
    principal: {
      userId: 'u1',
      isAdministrator,
      memberships: ['team-a'],
      rightsByTeam: {},
      teams: [],
      editLockedStates: [],
      buzz: true,
    },
  })
const rows = () => screen.getAllByRole('row').slice(1)

beforeEach(() => {
  vi.clearAllMocks()
  signIn(false)
  vi.mocked(buzzApi.listJobs).mockResolvedValue([
    job(),
    job({ id: 'job2', draftName: 'Caramel', fileName: 'Caramel.pdf', status: 'failed', error: 'x' }),
  ])
  vi.mocked(buzzApi.listAllJobs).mockResolvedValue([adminJob])
  vi.mocked(buzzApi.remove).mockResolvedValue(undefined)
})

describe('BuzzJobsPage', () => {
  it("lists the author's jobs: file, draft name, when it started and its status", async () => {
    render(<BuzzJobsPage />)
    await screen.findByText('Simple Syrup SOP.pdf')
    expect(screen.getAllByRole('columnheader').map((th) => th.textContent)).toEqual([
      'File',
      'Draft name',
      'Started',
      'Status',
      '',
    ])
    const cells = within(rows()[0])
      .getAllByRole('cell')
      .map((td) => td.textContent)
    expect(cells.slice(0, 2)).toEqual(['Simple Syrup SOP.pdf', 'Simple Syrup'])
    expect(cells[2]).toBe(new Date('2026-12-14T10:00:00.000Z').toLocaleString())
    expect(cells[3]).toBe('Ready to review')
    expect(within(rows()[1]).getAllByRole('cell')[3].textContent).toBe('Failed')
  })

  it.each([
    [{ status: 'queued' }, 'Waiting'],
    [{ status: 'running', stage: 'steps' }, 'Reading steps'],
    [{ status: 'running', cancelling: true }, 'Cancelling'],
    [{ status: 'cancelled' }, 'Cancelled'],
    [{ status: 'done', draftsCreated: ['p1'] }, 'Draft created'],
  ] as [Partial<JobSummary>, string][])('shows %o as "%s"', async (patch, label) => {
    vi.mocked(buzzApi.listJobs).mockResolvedValue([job(patch)])
    render(<BuzzJobsPage />)
    await screen.findByText('Simple Syrup SOP.pdf')
    expect(within(rows()[0]).getAllByRole('cell')[3].textContent).toBe(label)
  })

  it('says so when there are no jobs yet', async () => {
    vi.mocked(buzzApi.listJobs).mockResolvedValue([])
    render(<BuzzJobsPage />)
    expect(
      await screen.findByText('No Buzz drafts yet. Start one from a workflow library’s menu: Draft with Buzz…'),
    ).not.toBeNull()
  })

  it('opens a job', async () => {
    render(<BuzzJobsPage />)
    await screen.findByText('Caramel.pdf')
    fireEvent.click(within(rows()[1]).getByRole('button', { name: 'Open' }))
    expect(navigate).toHaveBeenCalledWith({ to: '/buzz/$jobId', params: { jobId: 'job2' } })
  })

  it('asks before it deletes, and deletes nothing when the author says no', async () => {
    render(<BuzzJobsPage />)
    await screen.findByText('Caramel.pdf')
    fireEvent.click(within(rows()[1]).getByRole('button', { name: 'Delete' }))
    const dialog = screen.getByRole('alertdialog')
    expect(within(dialog).getByText('Delete this job and its copy of the document?')).not.toBeNull()
    expect(buzzApi.remove).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(buzzApi.remove).not.toHaveBeenCalled()
  })

  it('deletes the job the author confirmed and reads the list again', async () => {
    render(<BuzzJobsPage />)
    await screen.findByText('Caramel.pdf')
    vi.mocked(buzzApi.listJobs).mockResolvedValue([job()])
    fireEvent.click(within(rows()[1]).getByRole('button', { name: 'Delete' }))
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(screen.queryByText('Caramel.pdf')).toBeNull())
    expect(buzzApi.remove).toHaveBeenCalledTimes(1)
    expect(buzzApi.remove).toHaveBeenCalledWith('job2')
    expect(screen.getByText('Simple Syrup SOP.pdf')).not.toBeNull()
  })

  it('says why when the list cannot be read', async () => {
    vi.mocked(buzzApi.listJobs).mockRejectedValue(new ApiError(502, 'buzz_unavailable', {}))
    render(<BuzzJobsPage />)
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Buzz is not answering. Check that the Buzz service is running, then try again.',
    )
  })

  it('reads the list again every 5 seconds while a job is waiting or running, and stops after', async () => {
    vi.useFakeTimers()
    try {
      vi.mocked(buzzApi.listJobs)
        .mockResolvedValueOnce([job({ status: 'running' })])
        .mockResolvedValue([job({ status: 'done' })])
      render(<BuzzJobsPage />)
      await act(async () => void (await vi.advanceTimersByTimeAsync(0)))
      await act(async () => void (await vi.advanceTimersByTimeAsync(4999)))
      expect(buzzApi.listJobs).toHaveBeenCalledTimes(1)
      await act(async () => void (await vi.advanceTimersByTimeAsync(1)))
      expect(buzzApi.listJobs).toHaveBeenCalledTimes(2)
      await act(async () => void (await vi.advanceTimersByTimeAsync(30000)))
      expect(buzzApi.listJobs).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('has no "All jobs" tab for an author, and never asks for the list of all jobs', async () => {
    render(<BuzzJobsPage />)
    await screen.findByText('Simple Syrup SOP.pdf')
    expect(screen.queryByRole('tab', { name: 'All jobs' })).toBeNull()
    expect(buzzApi.listAllJobs).not.toHaveBeenCalled()
  })

  it('gives an administrator "All jobs": who, when, file and status, with nothing to open', async () => {
    signIn(true)
    render(<BuzzJobsPage />)
    await screen.findByText('Simple Syrup SOP.pdf')
    const tab = screen.getByRole('tab', { name: 'All jobs' })
    fireEvent.mouseDown(tab)
    fireEvent.click(tab)
    await screen.findByText('Cleaning.pdf')
    expect(screen.getAllByRole('columnheader').map((th) => th.textContent)).toEqual([
      'Who',
      'Started',
      'File',
      'Status',
    ])
    expect(
      within(rows()[0])
        .getAllByRole('cell')
        .map((td) => td.textContent),
    ).toEqual(['Sam', new Date('2026-12-14T11:00:00.000Z').toLocaleString(), 'Cleaning.pdf', 'Running'])
    expect(screen.queryByRole('button', { name: 'Open' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull()
  })
})
