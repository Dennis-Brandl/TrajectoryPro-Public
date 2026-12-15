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

import { useEffect, useState } from 'react'
import { buzzApi, buzzErrorMessage } from '@/lib/buzz/buzzApi'
import { isActive } from '@/lib/buzz/labels'
import { ApiError } from '@/stores/specificationStore/apiClient'
import type { JobSummary } from '@/lib/buzz/types'

const POLL_MS = 2000

/**
 * One Buzz job, kept up to date: asks every 2 seconds while the job is waiting or running,
 * and stops when it has finished, when it is not found, and when the page is left.
 * `setJob` takes the answer of a cancel or a run-again; a job put back in the queue is watched again.
 */
export function useBuzzJob(id: string): {
  job: JobSummary | null
  error: string | null
  setJob: (job: JobSummary) => void
} {
  const [job, setJob] = useState<JobSummary | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [gone, setGone] = useState(false)
  const watching = !gone && (job === null || isActive(job.status))

  useEffect(() => {
    if (!watching) return
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const ask = async () => {
      try {
        const next = await buzzApi.getJob(id)
        if (stopped) return
        setJob(next)
        setError(null)
        if (isActive(next.status)) timer = setTimeout(() => void ask(), POLL_MS)
      } catch (err) {
        if (stopped) return
        setError(buzzErrorMessage(err))
        // Not this author's job, or deleted: nothing more to ask. Anything else may pass.
        if (err instanceof ApiError && (err.status === 404 || err.status === 401 || err.status === 403)) setGone(true)
        else timer = setTimeout(() => void ask(), POLL_MS)
      }
    }
    void ask()
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [id, watching])

  return { job, error, setJob }
}
