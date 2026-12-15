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

import { BuzzPageFrame } from './BuzzPageFrame'
import { BuzzProgress } from './BuzzProgress'
import { BuzzReview } from './BuzzReview'
import { useBuzzJob } from './useBuzzJob'

/** One Buzz job: its progress while it runs, its review once it is done. */
export function BuzzJobPage({ jobId }: { jobId: string }) {
  return (
    <BuzzPageFrame title="Buzz draft" back="drafts">
      <BuzzJob jobId={jobId} />
    </BuzzPageFrame>
  )
}

function BuzzJob({ jobId }: { jobId: string }) {
  const { job, error, setJob } = useBuzzJob(jobId)
  if (!job) return <p className="p-6 text-sm text-muted-foreground">{error ?? 'Loading…'}</p>
  if (job.status === 'done') return <BuzzReview job={job} onRerun={setJob} />
  return (
    <>
      <h2 className="mx-auto max-w-xl px-6 pt-6 text-base font-semibold">{job.draftName}</h2>
      <BuzzProgress job={job} onChange={setJob} />
      {error && <p className="mx-auto max-w-xl px-6 text-sm text-muted-foreground">{error}</p>}
    </>
  )
}
