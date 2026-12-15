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

// The shapes the Buzz service answers with, as the Designer client reads them.
// Buzz is a separate program: these are written out here, not imported from it.
// Its own definitions are MissionBuzz/src/types.ts and MissionBuzz/src/api/types.ts.

export const STAGE_NAMES = ['extract', 'classify', 'steps', 'structure', 'actions', 'resources', 'assemble'] as const
export type StageName = (typeof STAGE_NAMES)[number]

export type JobStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled'

export interface JobSummary {
  id: string
  owner: { userId: string; userName: string; teamId: string; libraryId: string }
  draftName: string
  fileName: string
  fileBytes: number
  status: JobStatus
  stage?: StageName
  done?: number
  total?: number
  /** A running job that was asked to stop: it stops when the model answers the question it is on. */
  cancelling?: boolean
  createdAt: string
  finishedAt?: string
  error?: string
  model: string
  /** Ids of the procedures already made into drafts. */
  draftsCreated: string[]
  /** Procedure id -> the id of the draft workflow made from it. */
  draftRefs?: Record<string, string>
}

/** What an administrator sees of any job: that it exists, never what is in it. */
export interface AdminJob {
  id: string
  userId: string
  userName: string
  fileName: string
  fileBytes: number
  status: JobStatus
  createdAt: string
  finishedAt?: string
  model: string
}

export type SectionClass = 'procedure' | 'equipment' | 'rules' | 'background'
export interface Paragraph {
  id: string
  page: number
  text: string
  fromTable: boolean
}
export interface Section {
  id: string
  heading: string
  paragraphs: Paragraph[]
  class?: SectionClass
}
export interface SetAside {
  kind: 'table' | 'figure'
  page: number
  note: string
}
export interface ExtractedDocument {
  fileName: string
  pageCount: number
  sections: Section[]
  setAside: SetAside[]
}

export interface StepValue {
  kind: string
  name: string
  value: string
}
export type StepMark = 'check_wording' | 'not_placed' | 'new_action' | 'extract_failed'
export interface DraftStep {
  id: string
  procedureId: string
  paragraphId: string
  order: number
  sourceQuote: string
  verb: string
  label: string
  equipment: string
  materials: { name: string; amount: string }[]
  values: StepValue[]
  endCondition: string
  precondition: string
  marks: StepMark[]
}
export type Relation =
  | { kind: 'parallel'; stepId: string; withStepId: string }
  | { kind: 'decision'; beforeStepId: string; question: string; optional: boolean }
export interface Procedure {
  id: string
  name: string
  sectionIds: string[]
  steps: DraftStep[]
  relations: Relation[]
  structureNotResolved: boolean
}

export interface ActionParam {
  name: string
  kind: string
  description: string
}
export interface DraftAction {
  name: string
  description: string
  isNew: boolean
  /** An existing library's name, or the job's new library name. */
  library: string
  inputs: ActionParam[]
  outputs: ActionParam[]
  marks: ('renamed' | 'review_params')[]
}
export interface Assignment {
  stepId: string
  actionName: string
}
export interface DraftResource {
  name: string
  rule: string
  limit?: number
  sourceQuote: string
  page: number
}
export interface Failure {
  stage: string
  pieceId: string
  reason: string
}
export interface JobResult {
  document: ExtractedDocument
  procedures: Procedure[]
  actions: DraftAction[]
  assignments: Assignment[]
  resources: DraftResource[]
  failures: Failure[]
  timings: Record<string, number>
}

/** What the author changed in the review. Buzz keeps these apart from what it read. */
export interface Edits {
  /** section id -> class. Used when the document is read again. */
  sectionClass: Record<string, SectionClass>
  /** step id -> the action it should call */
  stepAction: Record<string, string>
  /** a new action's name -> its new name */
  actionRename: Record<string, string>
  /** a new action's name -> the action it becomes part of */
  actionMerge: Record<string, string>
  /** names of found resources the author does not want */
  resourcesDropped: string[]
}
export const EMPTY_EDITS: Edits = {
  sectionClass: {},
  stepAction: {},
  actionRename: {},
  actionMerge: {},
  resourcesDropped: [],
}

/** The review of a finished job: the result with the author's edits applied. */
export interface Review {
  job: JobSummary
  result: JobResult
  edits: Edits
  /** The procedures a draft can be made from. */
  packages: { procedureId: string; fileName: string }[]
  /** Why a procedure has no draft to offer. */
  problems: string[]
}

/** What an administrator can change on the Buzz tab. Times are in milliseconds. */
export interface BuzzSettings {
  modelUrl: string
  model: string
  /** `off` sends no reasoning setting to the model server. */
  modelReasoning: string
  chunkWords: number
  modelTimeoutMs: number
  modelRetryWaitMs: number
  jobKeepDays: number
}
/** `apiKey`: a new key, null to remove the saved one, absent to keep it. */
export type BuzzSettingsInput = BuzzSettings & { apiKey?: string | null; revision?: string }
export interface BuzzSettingsView {
  settings: BuzzSettings
  defaults: BuzzSettings
  hasApiKey: boolean
  saved: boolean
  /** There are saved settings, and Buzz cannot read them. */
  damaged: boolean
  /** Sent back with a save, so that it cannot undo one made since. */
  revision: string
}
export type BuzzTestResult =
  | { ok: true; ms: number }
  | {
      ok: false
      why: 'unreachable' | 'missing' | 'refused' | 'slow' | 'rejected' | 'unusable'
      status?: number
      ms: number
    }
