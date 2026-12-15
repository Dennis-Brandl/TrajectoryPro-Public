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
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { BuzzJobPage } from '@/components/buzz/BuzzJobPage'
import { buzzApi } from '@/lib/buzz/buzzApi'
import { ApiError } from '@/stores/specificationStore/apiClient'
import { usePrincipalStore } from '@/stores/principalStore'
import type { JobSummary } from '@/lib/buzz/types'

vi.mock('@tanstack/react-router', () => ({ useNavigate: () => vi.fn() }))
vi.mock('@/components/buzz/BuzzReview', () => ({
  BuzzReview: ({ job }: { job: JobSummary }) => <div>Review of {job.draftName}</div>,
}))
vi.mock('@/lib/buzz/buzzApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/buzz/buzzApi')>()
  return { ...actual, buzzApi: { getJob: vi.fn(), cancel: vi.fn(), rerun: vi.fn() } }
})

const job = (patch: Partial<JobSummary> = {}): JobSummary => ({
  id: 'job1',
  owner: { userId: 'u1', userName: 'Lynn', teamId: 'team-a', libraryId: 'lib1' },
  draftName: 'Simple Syrup',
  fileName: 'Simple Syrup SOP.pdf',
  fileBytes: 1000,
  status: 'running',
  createdAt: '2026-12-14T10:00:00.000Z',
  model: 'qwen3.5:9b',
  draftsCreated: [],
  ...patch,
})
const getJob = vi.mocked(buzzApi.getJob)
const show = async (j: JobSummary) => {
  getJob.mockResolvedValue(j)
  render(<BuzzJobPage jobId="job1" />)
  await waitFor(() => expect(getJob).toHaveBeenCalled())
}

beforeEach(() => {
  vi.clearAllMocks()
  usePrincipalStore.setState({
    principal: {
      userId: 'u1',
      isAdministrator: false,
      memberships: ['team-a'],
      rightsByTeam: {},
      teams: [],
      editLockedStates: [],
      buzz: true,
    },
  })
})

describe('BuzzJobPage', () => {
  it('says a queued job is waiting', async () => {
    await show(job({ status: 'queued' }))
    expect(await screen.findByText('Waiting for another job to finish.')).not.toBeNull()
    expect(screen.getByRole('button', { name: 'Cancel' })).not.toBeNull()
  })

  it('shows the seven stages of a running job in order, with the count for the one it is on', async () => {
    await show(job({ stage: 'steps', done: 7, total: 31 }))
    const items = (await screen.findAllByRole('listitem')).map((li) => [li.textContent, li.getAttribute('data-state')])
    expect(items).toEqual([
      ['Reading the PDF', 'done'],
      ['Sorting sections', 'done'],
      ['Reading steps: 7 of 31', 'running'],
      ['Working out the order', 'waiting'],
      ['Choosing actions', 'waiting'],
      ['Looking for use rules', 'waiting'],
      ['Building the draft', 'waiting'],
    ])
    expect(screen.getByText('Model: qwen3.5:9b')).not.toBeNull()
    expect(
      screen.getByText(
        'A five-page document takes a few minutes with a graphics card and can take over 30 minutes without one. You can leave this page; the job keeps running.',
      ),
    ).not.toBeNull()
  })

  it('shows a stage without a count by its name alone', async () => {
    await show(job({ stage: 'structure' }))
    const running = (await screen.findAllByRole('listitem')).filter((li) => li.getAttribute('data-state') === 'running')
    expect(running.map((li) => li.textContent)).toEqual(['Working out the order'])
  })

  it('cancels once and shows "Cancelled."', async () => {
    let finish: (j: JobSummary) => void = () => {}
    vi.mocked(buzzApi.cancel).mockReturnValue(new Promise((resolve) => (finish = resolve)))
    await show(job({ status: 'queued' }))
    const cancel = await screen.findByRole('button', { name: 'Cancel' })
    fireEvent.click(cancel)
    fireEvent.click(cancel)
    expect(buzzApi.cancel).toHaveBeenCalledTimes(1)
    expect(buzzApi.cancel).toHaveBeenCalledWith('job1')
    finish(job({ status: 'cancelled' }))
    expect(await screen.findByText('Cancelled.')).not.toBeNull()
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull()
  })

  it('says a running job is stopping until the model has answered', async () => {
    vi.mocked(buzzApi.cancel).mockResolvedValue(job({ stage: 'steps', cancelling: true }))
    await show(job({ stage: 'steps' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }))
    expect(
      await screen.findByText('Cancelling. Buzz stops when the model has answered the question it is on.'),
    ).not.toBeNull()
    expect((screen.getByRole('button', { name: 'Cancel' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('shows why a job failed and runs it again, keeping the section classes the author gave', async () => {
    vi.mocked(buzzApi.rerun).mockResolvedValue(job({ status: 'queued' }))
    await show(job({ status: 'failed', error: 'This PDF has no text that can be read.' }))
    expect((await screen.findByRole('alert')).textContent).toBe('This PDF has no text that can be read.')
    getJob.mockResolvedValue(job({ status: 'queued' }))
    fireEvent.click(screen.getByRole('button', { name: 'Run again' }))
    // From "classify": the classes the author gave sections are kept; Buzz runs any earlier stage that is missing.
    expect(buzzApi.rerun).toHaveBeenCalledWith('job1', 'classify')
    expect(await screen.findByText('Waiting for another job to finish.')).not.toBeNull()
  })

  it('offers Run again for a cancelled job, and says so when it cannot start', async () => {
    vi.mocked(buzzApi.rerun).mockRejectedValue(new ApiError(502, 'buzz_unavailable', {}))
    await show(job({ status: 'cancelled' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Run again' }))
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Buzz is not answering. Check that the Buzz service is running, then try again.',
    )
    expect(screen.getByText('Cancelled.')).not.toBeNull()
  })

  it('shows the review when the job is done', async () => {
    await show(job({ status: 'done' }))
    expect(await screen.findByText('Review of Simple Syrup')).not.toBeNull()
    expect(screen.queryByRole('list')).toBeNull()
  })

  it("says a job that is not the author's was not found, and shows nothing else", async () => {
    getJob.mockRejectedValue(new ApiError(404, 'not_found', {}))
    render(<BuzzJobPage jobId="job1" />)
    expect(await screen.findByText('This job was not found.')).not.toBeNull()
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull()
    expect(within(document.body).queryByText(/Simple Syrup/)).toBeNull()
  })

  it('asks Buzz nothing on a Designer without Buzz', () => {
    usePrincipalStore.setState({ principal: { ...usePrincipalStore.getState().principal!, buzz: false } })
    render(<BuzzJobPage jobId="job1" />)
    expect(screen.getByText('Buzz is not set up on this Designer.')).not.toBeNull()
    expect(getJob).not.toHaveBeenCalled()
  })
})
