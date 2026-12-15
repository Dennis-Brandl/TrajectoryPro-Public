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

// Buzz end to end: Designer, the real Buzz service and a fake model (e2e/support/start-buzz.mjs).
// An author goes from a PDF to an open Draft workflow without leaving Designer, and another
// user cannot see the job.

import { test, expect, request as pwRequest, type Page } from '@playwright/test'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { ADMIN_STORAGE_STATE, loadAdminState, signIn } from './helpers/session'
import { addMember, createLibrary, createUser } from './helpers/admin'
import { openRail } from './helpers/rail'
import { BUZZ_E2E } from './support/start-buzz.mjs'

const LIBRARY = 'Buzz E2E Library'
const DRAFT = 'Buzz E2E Syrup'
const PDF = join(BUZZ_E2E.dir, 'test', 'fixtures', 'simple.pdf')
const OTHER = { email: 'buzz-other@e2e.test', password: 'OtherPass123!' }

async function openLibraryActions(page: Page, libName: string): Promise<void> {
  const row = page.locator('[role="treeitem"]').filter({ has: page.getByText(libName, { exact: true }) })
  await expect(row).toBeVisible({ timeout: 8_000 })
  await row.hover()
  await row.getByRole('button', { name: 'Library actions' }).click()
}

test.describe.serial('Buzz: from a PDF to a draft workflow', () => {
  test.skip(!existsSync(PDF), 'MissionBuzz is not beside this checkout')
  test.use({ storageState: ADMIN_STORAGE_STATE })

  let jobId = ''

  test.beforeAll(async () => {
    const { defaultTeamId } = loadAdminState()
    const adminReq = await pwRequest.newContext({ storageState: ADMIN_STORAGE_STATE })
    try {
      await createLibrary(adminReq, { name: LIBRARY, entityType: 'workflow', teamId: defaultTeamId })
      const { id } = await createUser(adminReq, { ...OTHER, name: 'Buzz Other' })
      await addMember(adminReq, defaultTeamId, id)
    } finally {
      await adminReq.dispose()
    }
  })

  test('an author drafts a workflow from a PDF, corrects it and opens the draft', async ({ page }) => {
    test.setTimeout(120_000)
    await page.goto('/')
    await expect(page.getByRole('button', { name: 'Workflows', exact: true })).toBeVisible({ timeout: 15_000 })

    // Start: from the library's menu, beside Import.
    await openLibraryActions(page, LIBRARY)
    await page.getByRole('menuitem', { name: 'Draft with Buzz…' }).click()
    const dialog = page.getByRole('dialog')
    await expect(
      dialog.getByText('Buzz reads the text of the PDF. Drawings and scanned pages are not read.'),
    ).toBeVisible()
    await expect(dialog.getByText(LIBRARY, { exact: true })).toBeVisible()
    await dialog.getByLabel('PDF document').setInputFiles(PDF)
    await expect(dialog.getByLabel('Draft name')).toHaveValue('simple')
    await dialog.getByLabel('Draft name').fill(DRAFT)
    await dialog.getByRole('button', { name: 'Start' }).click()

    // Progress, then the review of the finished job.
    await page.waitForURL(/\/buzz\/[0-9a-f]+$/)
    jobId = page.url().split('/').pop() ?? ''
    await expect(page.getByRole('heading', { name: DRAFT })).toBeVisible({ timeout: 60_000 })
    await expect(page.getByRole('button', { name: 'Create draft' })).toBeVisible({ timeout: 60_000 })

    const steps = page.locator('li[data-step]')
    await expect(steps).toHaveCount(4)
    await expect(steps.nth(3).getByText(/^Asks: .+ No asks again\.$/)).toBeVisible()

    // Selecting a step shows where it came from.
    await steps.nth(1).getByRole('button', { name: 'Add sugar' }).click()
    await expect(page.locator('mark')).toHaveText('Add 30 kg of sugar and agitate for at least 10 minutes')

    // Point one step at another action: the action it had is no longer needed.
    const coolAction = steps.nth(2).getByRole('combobox')
    await expect(coolAction).toHaveValue('Cool')
    await coolAction.selectOption('Heat')
    await expect(coolAction).toHaveValue('Heat')
    await expect(coolAction.locator('option')).toHaveCount(3)

    // The job is in the author's list.
    await page.getByRole('button', { name: 'Buzz drafts' }).click()
    await expect(page.getByRole('row').filter({ hasText: DRAFT })).toContainText('Ready to review')
    await page.getByRole('row').filter({ hasText: DRAFT }).getByRole('button', { name: 'Open' }).click()
    await expect(steps.nth(2).getByRole('combobox')).toHaveValue('Heat')

    // Create draft: an ordinary Draft workflow, open in the editor.
    await page.getByRole('button', { name: 'Create draft' }).click()
    await expect(page.getByText(`Draft "${DRAFT}" created`)).toBeVisible({ timeout: 20_000 })
    await expect(page.locator('.react-flow')).toBeVisible({ timeout: 15_000 })
    // START, four action steps, a WAIT ANY, a Yes/No and END.
    await expect(page.locator('.react-flow__node')).toHaveCount(8, { timeout: 15_000 })
    await expect(page.getByRole('tree').getByText(DRAFT, { exact: true })).toBeVisible()

    // The draft brought its own environment and action library, named for the job.
    await openRail(page, 'Environments')
    await expect(page.getByText(new RegExp(`^Buzz - ${DRAFT} \\([0-9a-f]+\\)$`)).first()).toBeVisible()
    await openRail(page, 'Actions')
    await expect(page.getByText(new RegExp(`^Buzz - ${DRAFT} \\([0-9a-f]+\\)$`)).first()).toBeVisible()
  })

  test('a second Create draft says the draft exists and offers to open it', async ({ page }) => {
    await page.goto(`/buzz/${jobId}`)
    await page.getByRole('button', { name: 'Create draft' }).click()
    await expect(page.getByText('This draft was already created.')).toBeVisible({ timeout: 15_000 })
    await page.getByRole('button', { name: 'Open it' }).click()
    await expect(page.locator('.react-flow__node')).toHaveCount(8, { timeout: 15_000 })
  })

  test('an administrator tests, saves and resets the Buzz settings', async ({ page }) => {
    const openTab = async () => {
      await page.goto('/admin?tab=buzz')
      await expect(page.getByLabel('Model', { exact: true })).toHaveValue('fake-model', { timeout: 15_000 })
    }
    await openTab()
    await page.getByRole('button', { name: 'Test connection' }).click()
    await expect(page.getByText(/These settings work\./)).toBeVisible({ timeout: 15_000 })

    await page.getByLabel('API key').fill('e2e-key')
    await page.getByLabel('Words per question').fill('300')
    await page.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByText('Buzz settings saved')).toBeVisible()

    await openTab()
    await expect(page.getByLabel('Words per question')).toHaveValue('300')
    await expect(page.getByLabel('API key')).toHaveValue('')
    await expect(page.getByText('A key is saved.')).toBeVisible()
    await page.screenshot({ path: 'test-results/buzz-settings.png', fullPage: true })

    // Leaving the tab with a change asks to save it: by another tab, and by Back.
    const words = page.getByLabel('Words per question')
    const question = page.getByRole('alertdialog')
    await words.fill('350')
    await page.getByRole('tab', { name: 'Teams' }).click()
    await question.getByRole('button', { name: 'Keep Editing' }).click()
    await expect(words).toHaveValue('350')
    await page.getByRole('button', { name: 'Back', exact: true }).click()
    await question.getByRole('button', { name: 'Keep Editing' }).click()
    await expect(words).toHaveValue('350')
    await page.getByRole('tab', { name: 'Teams' }).click()
    await question.getByRole('button', { name: 'Save Changes' }).click()
    await expect(page.getByRole('tab', { name: 'Teams' })).toHaveAttribute('aria-selected', 'true')
    await page.getByRole('tab', { name: 'Buzz' }).click()
    await expect(words).toHaveValue('350')
    await words.fill('400')
    await page.getByRole('tab', { name: 'Teams' }).click()
    await question.getByRole('button', { name: 'Discard' }).click()
    await expect(page.getByRole('tab', { name: 'Teams' })).toHaveAttribute('aria-selected', 'true')
    await page.getByRole('tab', { name: 'Buzz' }).click()
    await expect(words).toHaveValue('350')

    page.once('dialog', (d) => void d.accept())
    await page.getByRole('button', { name: 'Reset to defaults' }).click()
    await expect(page.getByLabel('Words per question')).toHaveValue('250')
    await expect(page.getByText('A key is saved.')).toHaveCount(0)
  })

  test('another user cannot see the job', async ({ browser }) => {
    const signInCtx = await pwRequest.newContext()
    let state
    try {
      state = await signIn(signInCtx, OTHER)
    } finally {
      await signInCtx.dispose()
    }
    const ctx = await browser.newContext({ storageState: state })
    try {
      const page = await ctx.newPage()
      await page.goto(`/buzz/${jobId}`)
      await expect(page.getByText('This job was not found.')).toBeVisible({ timeout: 15_000 })
      await expect(page.getByText(DRAFT)).toHaveCount(0)
      await page.goto('/buzz')
      await expect(
        page.getByText('No Buzz drafts yet. Start one from a workflow library’s menu: Draft with Buzz…'),
      ).toBeVisible({ timeout: 15_000 })
    } finally {
      await ctx.close()
    }
  })
})
