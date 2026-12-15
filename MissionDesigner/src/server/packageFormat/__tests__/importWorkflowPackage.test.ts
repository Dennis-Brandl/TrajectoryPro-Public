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

// @vitest-environment node

import { describe, it, expect, beforeAll, beforeEach } from 'vitest'
import JSZip from 'jszip'
import { setupTestFixture, resetAndSeedFixture, rawQuery, type TestFixture } from '../../routes/v2/__tests__/testSeed'
import { importWorkflowPackage, ImportWarningsError, PackageImportError } from '../importWorkflowPackage'

let f: TestFixture
beforeAll(async () => {
  f = await setupTestFixture()
})
beforeEach(async () => {
  await resetAndSeedFixture(f)
})

const ENV_LIB = {
  local_id: 'CallableImportEnv',
  oid: 'env-oid-callable-import',
  version: '1.0.0',
  last_modified_date: '2026-01-01T00:00:00.000Z',
  environment_specifications: [],
}

/** A workflow with a good environment library beside it and, when asked, an action library that cannot be read. */
async function buildZip(withBrokenActions: boolean): Promise<Buffer> {
  const z = new JSZip()
  z.file('environments/CallableImportEnv.WFenvir', JSON.stringify(ENV_LIB))
  if (withBrokenActions) z.file('actions/BrokenActions.WFaction', '{{ not json')
  z.file(
    'Workflow.WFmaster',
    JSON.stringify({
      schemaVersion: '4.0',
      local_id: 'CallableImportWf',
      oid: 'src-callable-import-wf',
      version: '1.0.0',
      state: 'Draft',
      last_modified_date: '2026-01-01T00:00:00.000Z',
      steps: [],
      connections: [],
    }),
  )
  return Buffer.from(await z.generateAsync({ type: 'uint8array' }))
}

const count = async (sql: string, params: unknown[] = []): Promise<number> =>
  Number((await rawQuery<{ c: string }>(sql, params))[0].c)
const workflows = (f: TestFixture) =>
  count(`SELECT count(*) AS c FROM "specification" WHERE "libraryId" = $1 AND name = 'CallableImportWf'`, [
    f.libSharedId,
  ])
const envLibraries = () => count(`SELECT count(*) AS c FROM "library" WHERE name = 'CallableImportEnv'`)

describe('importWorkflowPackage', () => {
  it('imports a package and reports what it did', async () => {
    const out = await importWorkflowPackage({
      bytes: await buildZip(false),
      targetLibraryId: f.libSharedId,
      session: { userId: f.userIdGlobal, isAdministrator: false },
    })
    expect(out).toMatchObject({ specCount: 1, imageCount: 0, envLibrariesCreated: 1, warnings: [] })
    expect(out.rootSpecId).toMatch(/.+/)
    expect(await workflows(f)).toBe(1)
    expect(await envLibraries()).toBe(1)
  })

  it('imports with a warning when a library in the package cannot be read (as before)', async () => {
    const out = await importWorkflowPackage({
      bytes: await buildZip(true),
      targetLibraryId: f.libSharedId,
      session: { userId: f.userIdGlobal, isAdministrator: false },
    })
    expect(out.warnings).toEqual([expect.stringContaining('BrokenActions')])
    expect(await workflows(f)).toBe(1)
    expect(await envLibraries()).toBe(1)
  })

  it('with failOnWarnings, a warning stops the import and nothing stays imported', async () => {
    const attempt = importWorkflowPackage({
      bytes: await buildZip(true),
      targetLibraryId: f.libSharedId,
      session: { userId: f.userIdGlobal, isAdministrator: false },
      failOnWarnings: true,
    })
    await expect(attempt).rejects.toBeInstanceOf(ImportWarningsError)
    await expect(attempt).rejects.toMatchObject({ warnings: [expect.stringContaining('BrokenActions')] })
    expect(await workflows(f)).toBe(0)
    expect(await envLibraries()).toBe(0)
  })

  it('with failOnWarnings, a clean package still imports', async () => {
    const out = await importWorkflowPackage({
      bytes: await buildZip(false),
      targetLibraryId: f.libSharedId,
      session: { userId: f.userIdGlobal, isAdministrator: false },
      failOnWarnings: true,
    })
    expect(out.warnings).toEqual([])
    expect(await workflows(f)).toBe(1)
  })

  it('refuses a library the user cannot see and a file that is not a package, with the status and code to answer', async () => {
    await expect(
      importWorkflowPackage({
        bytes: await buildZip(false),
        targetLibraryId: 'no-such-library',
        session: { userId: f.userIdGlobal, isAdministrator: false },
      }),
    ).rejects.toMatchObject({ status: 404, body: { code: 'not_found' } })
    const notZip = importWorkflowPackage({
      bytes: Buffer.from('this is not a zip'),
      targetLibraryId: f.libSharedId,
      session: { userId: f.userIdGlobal, isAdministrator: false },
    })
    await expect(notZip).rejects.toBeInstanceOf(PackageImportError)
    await expect(notZip).rejects.toMatchObject({ status: 422 })
  })
})
