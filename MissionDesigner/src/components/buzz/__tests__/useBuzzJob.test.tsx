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

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { useBuzzJob } from '@/components/buzz/useBuzzJob'
import { buzzApi } from '@/lib/buzz/buzzApi'
import { ApiError } from '@/stores/specificationStore/apiClient'
import type { JobSummary } from '@/lib/buzz/types'

vi.mock('@/lib/buzz/buzzApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/buzz/buzzApi')>()
  return { ...actual, buzzApi: { getJob: vi.fn() } }
})

export const job = (patch: Partial<JobSummary> = {}): JobSummary => ({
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
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers()
})
afterEach(() => vi.useRealTimers())

describe('useBuzzJob', () => {
  it('asks every 2 seconds while the job is waiting or running, and stops when it is done', async () => {
    getJob
      .mockResolvedValueOnce(job({ status: 'queued' }))
      .mockResolvedValueOnce(job({ status: 'running', stage: 'steps' }))
      .mockResolvedValue(job({ status: 'done' }))
    const { result } = renderHook(() => useBuzzJob('job1'))
    await wait(0)
    expect(result.current.job?.status).toBe('queued')
    await wait(1999)
    expect(getJob).toHaveBeenCalledTimes(1)
    await wait(1)
    expect(result.current.job?.stage).toBe('steps')
    await wait(2000)
    expect(result.current.job?.status).toBe('done')
    expect(getJob).toHaveBeenCalledTimes(3)
    await wait(10000)
    expect(getJob).toHaveBeenCalledTimes(3)
  })

  it.each(['failed', 'cancelled'] as const)('does not ask again once the job is %s', async (status) => {
    getJob.mockResolvedValue(job({ status }))
    renderHook(() => useBuzzJob('job1'))
    await wait(10000)
    expect(getJob).toHaveBeenCalledTimes(1)
  })

  it('stops when the page is left', async () => {
    getJob.mockResolvedValue(job())
    const { unmount } = renderHook(() => useBuzzJob('job1'))
    await wait(2000)
    expect(getJob).toHaveBeenCalledTimes(2)
    unmount()
    await wait(10000)
    expect(getJob).toHaveBeenCalledTimes(2)
  })

  it('starts asking again when the job is put back in the queue', async () => {
    getJob.mockResolvedValueOnce(job({ status: 'failed', error: 'x' })).mockResolvedValue(job({ status: 'running' }))
    const { result } = renderHook(() => useBuzzJob('job1'))
    await wait(4000)
    expect(getJob).toHaveBeenCalledTimes(1)
    act(() => result.current.setJob(job({ status: 'queued' })))
    await wait(2000)
    expect(getJob.mock.calls.length).toBeGreaterThan(1)
    expect(result.current.job?.status).toBe('running')
  })

  it('says the job was not found, and stops asking', async () => {
    getJob.mockRejectedValue(new ApiError(404, 'not_found', {}))
    const { result } = renderHook(() => useBuzzJob('job1'))
    await wait(10000)
    expect(result.current.job).toBeNull()
    expect(result.current.error).toBe('This job was not found.')
    expect(getJob).toHaveBeenCalledTimes(1)
  })

  it('keeps the last state and keeps asking when Buzz does not answer for a while', async () => {
    getJob
      .mockResolvedValueOnce(job({ stage: 'steps' }))
      .mockRejectedValueOnce(new ApiError(502, 'buzz_unavailable', {}))
      .mockResolvedValue(job({ stage: 'actions' }))
    const { result } = renderHook(() => useBuzzJob('job1'))
    await wait(2000)
    expect(result.current.job?.stage).toBe('steps')
    expect(result.current.error).toBe('Buzz is not answering. Check that the Buzz service is running, then try again.')
    await wait(2000)
    expect(result.current.job?.stage).toBe('actions')
    expect(result.current.error).toBeNull()
  })
})
