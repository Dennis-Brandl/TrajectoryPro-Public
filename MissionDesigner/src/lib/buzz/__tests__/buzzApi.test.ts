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
import { buzzApi, buzzErrorDetails, buzzErrorMessage } from '@/lib/buzz/buzzApi'
import { EMPTY_EDITS } from '@/lib/buzz/types'
import { ApiError } from '@/stores/specificationStore/apiClient'

const fetchMock = vi.fn()
const answer = (status: number, body?: unknown): Response =>
  new Response(body === undefined ? null : JSON.stringify(body), { status })
const lastCall = (): [string, RequestInit] =>
  fetchMock.mock.calls[fetchMock.mock.calls.length - 1] as [string, RequestInit]

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

describe('buzzApi', () => {
  it('starts a job with the file, the library and the name, as the signed-in user', async () => {
    fetchMock.mockResolvedValue(answer(201, { id: 'job1' }))
    const file = new File(['%PDF-'], 'a.pdf')
    expect(await buzzApi.startJob(file, 'lib1', 'Syrup')).toBe('job1')
    const [url, init] = lastCall()
    expect([url, init.method, init.credentials]).toEqual(['/api/buzz/jobs', 'POST', 'include'])
    const form = init.body as FormData
    expect([(form.get('file') as File).name, form.get('targetLibraryId'), form.get('draftName')]).toEqual([
      'a.pdf',
      'lib1',
      'Syrup',
    ])
  })

  it('calls each route with the method and body Designer expects', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(answer(200, { jobs: [], editsLost: 3 })))
    await buzzApi.listJobs()
    expect(lastCall()[0]).toBe('/api/buzz/jobs')
    await buzzApi.listAllJobs()
    expect(lastCall()[0]).toBe('/api/buzz/admin/jobs')
    await buzzApi.getJob('j')
    expect(lastCall()[0]).toBe('/api/buzz/jobs/j')
    await buzzApi.getReview('j')
    expect(lastCall()[0]).toBe('/api/buzz/jobs/j/result')
    await buzzApi.saveEdits('j', { ...EMPTY_EDITS, resourcesDropped: ['Weigh Tank'] })
    expect([lastCall()[0], lastCall()[1].method, JSON.parse(lastCall()[1].body as string)]).toEqual([
      '/api/buzz/jobs/j/edits',
      'PUT',
      { ...EMPTY_EDITS, resourcesDropped: ['Weigh Tank'] },
    ])
    expect(await buzzApi.rerunCheck('j', 'classify')).toBe(3)
    expect(lastCall()[0]).toBe('/api/buzz/jobs/j/rerun-check?from=classify')
    await buzzApi.rerun('j', 'actions')
    expect([lastCall()[0], lastCall()[1].method, lastCall()[1].body]).toEqual([
      '/api/buzz/jobs/j/rerun',
      'POST',
      '{"from":"actions"}',
    ])
    await buzzApi.cancel('j')
    expect([lastCall()[0], lastCall()[1].method]).toEqual(['/api/buzz/jobs/j/cancel', 'POST'])
    await buzzApi.createDraft('j', 'proc1')
    expect([lastCall()[0], lastCall()[1].body]).toEqual(['/api/buzz/jobs/j/drafts', '{"procedureId":"proc1"}'])
    fetchMock.mockResolvedValue(answer(204))
    expect(await buzzApi.remove('j')).toBeUndefined()
    expect([lastCall()[0], lastCall()[1].method]).toEqual(['/api/buzz/jobs/j', 'DELETE'])
  })

  it('throws the code and body of a refusal', async () => {
    fetchMock.mockResolvedValue(answer(409, { code: 'buzz_draft_exists', rootSpecId: 's1', libraryId: 'l1' }))
    const err = await buzzApi.createDraft('j', 'proc1').catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect(err).toMatchObject({ status: 409, code: 'buzz_draft_exists', body: { rootSpecId: 's1', libraryId: 'l1' } })
    fetchMock.mockResolvedValue(new Response('<html>bad gateway</html>', { status: 502 }))
    expect(await buzzApi.listJobs().catch((e: unknown) => e)).toMatchObject({ status: 502, code: 'unknown' })
  })
})

describe('buzzErrorMessage', () => {
  it.each([
    ['buzz_unavailable', 'Buzz is not answering. Check that the Buzz service is running, then try again.'],
    [
      'buzz_needs_library_rights',
      'You need the right to create environment and action libraries in this team. Ask an administrator.',
    ],
    ['payload_too_large', 'This file is larger than 25 MB.'],
    ['buzz_not_a_pdf', 'This file is not a PDF.'],
    ['buzz_draft_exists', 'This draft was already created.'],
    ['buzz_import_warnings', 'Designer did not accept the draft. Nothing was imported.'],
    ['not_found', 'This job was not found.'],
    ['a_code_from_the_future', 'Something went wrong. Try again.'],
  ])('%s', (code, sentence) => {
    expect(buzzErrorMessage(new ApiError(400, code, {}))).toBe(sentence)
  })

  it("uses Buzz's own sentence for an edit that cannot be made", () => {
    const err = new ApiError(422, 'buzz_bad_edits', { message: '"Heat" is already an action.' })
    expect(buzzErrorMessage(err)).toBe('"Heat" is already an action.')
    expect(buzzErrorMessage(new ApiError(422, 'buzz_bad_edits', {}))).toBe('That change cannot be made.')
  })

  it('says so when Designer itself cannot be reached', () => {
    expect(buzzErrorMessage(new TypeError('Failed to fetch'))).toBe(
      'Designer is not answering. Check your connection, then try again.',
    )
    expect(buzzErrorMessage('odd')).toBe('Something went wrong. Try again.')
  })
})

describe('buzzErrorDetails', () => {
  it('lists the warnings of a refused import and the problems of a draft Buzz could not build', () => {
    expect(buzzErrorDetails(new ApiError(422, 'buzz_import_warnings', { warnings: ['a', 'b', 3] }))).toEqual(['a', 'b'])
    expect(buzzErrorDetails(new ApiError(422, 'buzz_package_invalid', { problems: ['p'] }))).toEqual(['p'])
    expect(buzzErrorDetails(new ApiError(502, 'buzz_unavailable', {}))).toEqual([])
    expect(buzzErrorDetails(new Error('x'))).toEqual([])
  })
})
