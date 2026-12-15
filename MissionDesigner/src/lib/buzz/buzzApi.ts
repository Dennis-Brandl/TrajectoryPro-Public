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

// The client's calls to /api/buzz/*. The browser never talks to the Buzz service itself:
// Designer's server checks the session and the author's rights, then calls Buzz.

import { ApiError } from '@/stores/specificationStore/apiClient'
import type {
  AdminJob,
  BuzzSettingsInput,
  BuzzSettingsView,
  BuzzTestResult,
  Edits,
  JobSummary,
  Review,
  StageName,
} from './types'

/** The same cap the server enforces, checked first so a large file is refused without an upload. */
export const MAX_BUZZ_PDF_BYTES = 25 * 1024 * 1024
export const MAX_DRAFT_NAME_LENGTH = 100

async function call<T>(method: string, path: string, body?: FormData | Record<string, unknown>): Promise<T> {
  const init: RequestInit = { method, credentials: 'include' }
  if (body instanceof FormData) init.body = body
  else if (body !== undefined) {
    init.headers = { 'content-type': 'application/json' }
    init.body = JSON.stringify(body)
  }
  const res = await fetch(`/api/buzz${path}`, init)
  if (res.status === 204) return undefined as T
  let parsed: Record<string, unknown> = {}
  try {
    parsed = (await res.json()) as Record<string, unknown>
  } catch {
    if (res.ok) return undefined as T
  }
  if (!res.ok) throw new ApiError(res.status, typeof parsed.code === 'string' ? parsed.code : 'unknown', parsed)
  return parsed as T
}

export const buzzApi = {
  async startJob(file: File, targetLibraryId: string, draftName: string): Promise<string> {
    const form = new FormData()
    form.set('file', file)
    form.set('targetLibraryId', targetLibraryId)
    form.set('draftName', draftName)
    return (await call<{ id: string }>('POST', '/jobs', form)).id
  },
  async listJobs(): Promise<JobSummary[]> {
    return (await call<{ jobs: JobSummary[] }>('GET', '/jobs')).jobs
  },
  /** Administrators only: every author's jobs, without their content. */
  async listAllJobs(): Promise<AdminJob[]> {
    return (await call<{ jobs: AdminJob[] }>('GET', '/admin/jobs')).jobs
  },
  // Administrators only. The saved key is never in an answer.
  getSettings: () => call<BuzzSettingsView>('GET', '/admin/settings'),
  saveSettings: (settings: BuzzSettingsInput) => call<BuzzSettingsView>('PUT', '/admin/settings', { settings }),
  resetSettings: () => call<BuzzSettingsView>('DELETE', '/admin/settings'),
  testSettings: (settings: BuzzSettingsInput) => call<BuzzTestResult>('POST', '/admin/settings/test', { settings }),
  getJob: (id: string) => call<JobSummary>('GET', `/jobs/${id}`),
  getReview: (id: string) => call<Review>('GET', `/jobs/${id}/result`),
  saveEdits: (id: string, edits: Edits) =>
    call<Review>('PUT', `/jobs/${id}/edits`, edits as unknown as Record<string, unknown>),
  /** How many of the author's changes a re-run from this stage would discard. */
  async rerunCheck(id: string, from: StageName): Promise<number> {
    return (await call<{ editsLost: number }>('GET', `/jobs/${id}/rerun-check?from=${from}`)).editsLost
  },
  rerun: (id: string, from: StageName) => call<JobSummary>('POST', `/jobs/${id}/rerun`, { from }),
  cancel: (id: string) => call<JobSummary>('POST', `/jobs/${id}/cancel`),
  remove: (id: string) => call<void>('DELETE', `/jobs/${id}`),
  createDraft: (id: string, procedureId: string) =>
    call<{ rootSpecId: string; libraryId: string; name: string }>('POST', `/jobs/${id}/drafts`, { procedureId }),
}

const MESSAGES: Record<string, string> = {
  buzz_unavailable: 'Buzz is not answering. Check that the Buzz service is running, then try again.',
  buzz_needs_library_rights:
    'You need the right to create environment and action libraries in this team. Ask an administrator.',
  forbidden: 'You do not have the right to do this here.',
  payload_too_large: 'This file is larger than 25 MB.',
  buzz_not_a_pdf: 'This file is not a PDF.',
  buzz_not_ready: 'This job has not finished yet.',
  buzz_bad_edits: 'That change cannot be made.',
  buzz_bad_settings: 'Buzz cannot use these settings.',
  buzz_settings_changed:
    'Another administrator changed these settings. The page now shows theirs. Make your change again.',
  buzz_busy: 'Buzz is already working on this. Wait a moment, then try again.',
  buzz_package_invalid: 'Buzz could not build a valid draft.',
  buzz_import_warnings: 'Designer did not accept the draft. Nothing was imported.',
  buzz_draft_exists: 'This draft was already created.',
  not_found: 'This job was not found.',
  unauthenticated: 'Your session has ended. Sign in again.',
  rate_limited: 'Too many requests. Wait a minute, then try again.',
}

/** A sentence for the author: what happened and what to do. */
export function buzzErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    // Buzz words this one itself, for the author: which name is taken, what cannot be renamed.
    if (err.code === 'buzz_bad_edits' && typeof err.body.message === 'string') return err.body.message
    return MESSAGES[err.code] ?? 'Something went wrong. Try again.'
  }
  if (err instanceof TypeError) return 'Designer is not answering. Check your connection, then try again.'
  return 'Something went wrong. Try again.'
}

/** The lines to show under a failed "Create draft": the import's warnings or Buzz's problems. */
export function buzzErrorDetails(err: unknown): string[] {
  if (!(err instanceof ApiError)) return []
  const list = err.code === 'buzz_import_warnings' ? err.body.warnings : err.body.problems
  return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : []
}
