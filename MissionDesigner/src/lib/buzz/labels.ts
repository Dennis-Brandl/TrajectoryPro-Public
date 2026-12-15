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

import type { JobStatus, StageName } from './types'

/** What each stage is called on screen. The same words Buzz uses in its own failure sentences. */
export const STAGE_LABELS: Record<StageName, string> = {
  extract: 'Reading the PDF',
  classify: 'Sorting sections',
  steps: 'Reading steps',
  structure: 'Working out the order',
  actions: 'Choosing actions',
  resources: 'Looking for use rules',
  assemble: 'Building the draft',
}

export function isActive(status: JobStatus): boolean {
  return status === 'queued' || status === 'running'
}

/** The one or two words for a job's state in a list. */
export function statusLabel(job: {
  status: JobStatus
  stage?: StageName
  cancelling?: boolean
  draftsCreated?: string[]
}): string {
  switch (job.status) {
    case 'queued':
      return 'Waiting'
    case 'running':
      if (job.cancelling) return 'Cancelling'
      return job.stage ? STAGE_LABELS[job.stage] : 'Running'
    case 'done':
      return job.draftsCreated?.length ? 'Draft created' : 'Ready to review'
    case 'failed':
      return 'Failed'
    case 'cancelled':
      return 'Cancelled'
  }
}
