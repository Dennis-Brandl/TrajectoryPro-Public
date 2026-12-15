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

import type { StageName } from '../job/run.ts';
import type { Edits } from '../review/edits.ts';
import type { JobResult } from '../types.ts';

export type JobStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
/** Who started a job, as Mission Designer says. Buzz has no accounts of its own. */
export interface JobOwner { userId: string; userName: string; teamId: string; libraryId: string }
export interface JobSummary {
  id: string; owner: JobOwner; draftName: string; fileName: string; fileBytes: number;
  status: JobStatus; stage?: StageName; done?: number; total?: number;
  /** A running job that was asked to stop: it stops when the model answers the question it is on. */
  cancelling?: boolean;
  createdAt: string; finishedAt?: string; error?: string; model: string;
  /** Ids of the procedures already imported into Designer. */
  draftsCreated: string[];
  /** Procedure id -> what Designer said it made of it (the id of the draft workflow). */
  draftRefs: Record<string, string>;
}
/** What the review screen shows: the result with the author's edits applied. */
export interface Review {
  job: JobSummary; result: JobResult; edits: Edits;
  packages: { procedureId: string; fileName: string }[]; problems: string[];
}
