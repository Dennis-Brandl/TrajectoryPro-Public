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

import { useState } from 'react'
import { Check, Loader2 } from 'lucide-react'
import { Button } from '@mission/ui'
import { buzzApi, buzzErrorMessage } from '@/lib/buzz/buzzApi'
import { STAGE_LABELS } from '@/lib/buzz/labels'
import { STAGE_NAMES, type JobSummary } from '@/lib/buzz/types'

/** A job that is not ready to review: waiting, running, failed or cancelled. */
export function BuzzProgress({ job, onChange }: { job: JobSummary; onChange: (job: JobSummary) => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const act = async (call: () => Promise<JobSummary>) => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      onChange(await call())
    } catch (err) {
      setError(buzzErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }
  const cancelButton = (
    <Button
      variant="outline"
      disabled={busy || job.cancelling === true}
      onClick={() => void act(() => buzzApi.cancel(job.id))}
    >
      Cancel
    </Button>
  )
  // Read again from the sorting of sections: the classes the author gave sections are kept, and Buzz
  // runs any earlier stage whose result is missing. From "extract" those classes would be discarded unasked.
  const runAgainButton = (
    <Button disabled={busy} onClick={() => void act(() => buzzApi.rerun(job.id, 'classify'))}>
      Run again
    </Button>
  )
  const current = job.stage ? STAGE_NAMES.indexOf(job.stage) : -1

  return (
    <div className="mx-auto max-w-xl space-y-4 p-6 text-sm">
      <p className="text-muted-foreground">{job.fileName}</p>

      {job.status === 'queued' && (
        <>
          <p>Waiting for another job to finish.</p>
          {cancelButton}
        </>
      )}

      {job.status === 'running' && (
        <>
          <ul className="space-y-2">
            {STAGE_NAMES.map((stage, i) => {
              const state = i < current ? 'done' : i === current ? 'running' : 'waiting'
              const counted = state === 'running' && job.done !== undefined && job.total !== undefined
              return (
                <li
                  key={stage}
                  data-state={state}
                  className={`flex items-center gap-2 ${state === 'waiting' ? 'text-muted-foreground' : ''}`}
                >
                  <span className="flex h-4 w-4 items-center justify-center" aria-hidden="true">
                    {state === 'done' && <Check className="h-4 w-4 text-status-ok" />}
                    {state === 'running' && <Loader2 className="h-4 w-4 animate-spin" />}
                  </span>
                  <span className={state === 'running' ? 'font-medium' : ''}>
                    {counted ? `${STAGE_LABELS[stage]}: ${job.done} of ${job.total}` : STAGE_LABELS[stage]}
                  </span>
                </li>
              )
            })}
          </ul>
          <p className="text-muted-foreground">Model: {job.model}</p>
          <p className="text-muted-foreground">
            A five-page document takes a few minutes with a graphics card and can take over 30 minutes without one. You
            can leave this page; the job keeps running.
          </p>
          {job.cancelling && <p>Cancelling. Buzz stops when the model has answered the question it is on.</p>}
          {cancelButton}
        </>
      )}

      {job.status === 'failed' && (
        <>
          <p role="alert" className="text-destructive">
            {job.error ?? 'Buzz stopped with an error.'}
          </p>
          {runAgainButton}
        </>
      )}

      {job.status === 'cancelled' && (
        <>
          <p>Cancelled.</p>
          {runAgainButton}
        </>
      )}

      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}
