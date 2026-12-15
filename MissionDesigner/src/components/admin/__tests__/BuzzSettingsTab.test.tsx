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

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ApiError } from '@/stores/specificationStore/apiClient'

const api = vi.hoisted(() => ({
  getSettings: vi.fn(),
  saveSettings: vi.fn(),
  resetSettings: vi.fn(),
  testSettings: vi.fn(),
}))
vi.mock('@/lib/buzz/buzzApi', async (original) => ({
  ...(await original<typeof import('@/lib/buzz/buzzApi')>()),
  buzzApi: api,
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

import { toast } from 'sonner'
import { mayLeaveAdminTab, setAskToLeave } from '../unsavedAdminTab'
import { BuzzSettingsTab } from '../BuzzSettingsTab'

const SETTINGS = {
  modelUrl: 'http://buzz-ollama:11434/v1',
  model: 'qwen3.5:9b',
  modelReasoning: 'none',
  chunkWords: 250,
  modelTimeoutMs: 1_800_000,
  modelRetryWaitMs: 5000,
  jobKeepDays: 7,
}
const view = (over = {}) => ({
  settings: SETTINGS,
  defaults: SETTINGS,
  hasApiKey: false,
  saved: false,
  damaged: false,
  revision: 'r1',
  ...over,
})
const set = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
async function open(over = {}) {
  api.getSettings.mockResolvedValue(view(over))
  render(<BuzzSettingsTab />)
  await screen.findByLabelText('Model server URL')
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal(
    'confirm',
    vi.fn(() => true),
  )
})
afterEach(() => vi.unstubAllGlobals())

describe('BuzzSettingsTab', () => {
  it('shows every setting in the units people use', async () => {
    await open()
    const value = (label: string) => (screen.getByLabelText(label) as HTMLInputElement).value
    expect(value('Model server URL')).toBe('http://buzz-ollama:11434/v1')
    expect(value('Model')).toBe('qwen3.5:9b')
    expect(value('API key')).toBe('')
    expect(value('Reasoning')).toBe('none')
    expect(value('Words per question')).toBe('250')
    expect(value('Longest wait for an answer (minutes)')).toBe('30')
    expect(value('Wait before a retry (seconds)')).toBe('5')
    expect(value('Keep finished jobs (days)')).toBe('7')
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: 'Reset to defaults' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('saves what was entered, in the units Buzz uses, and does not touch a key nobody typed', async () => {
    await open({ hasApiKey: true })
    api.saveSettings.mockResolvedValue(view({ saved: true, hasApiKey: true }))
    set('Model', 'big-model')
    set('Longest wait for an answer (minutes)', '45')
    set('Wait before a retry (seconds)', '10')
    press('Save')
    await waitFor(() => expect(toast.success).toHaveBeenCalled())
    expect(api.saveSettings).toHaveBeenCalledWith({
      ...SETTINGS,
      model: 'big-model',
      modelTimeoutMs: 2_700_000,
      modelRetryWaitMs: 10_000,
      revision: 'r1',
    })
  })

  it('sends a typed key, and forgets it once saved', async () => {
    await open()
    api.saveSettings.mockResolvedValue(view({ saved: true, hasApiKey: true }))
    set('API key', 'sk-1')
    press('Save')
    await waitFor(() => expect(api.saveSettings).toHaveBeenCalledWith({ ...SETTINGS, apiKey: 'sk-1', revision: 'r1' }))
    await waitFor(() => expect((screen.getByLabelText('API key') as HTMLInputElement).value).toBe(''))
    expect(screen.getByText(/A key is saved/)).toBeTruthy()
  })

  it('removes a key on request', async () => {
    await open({ hasApiKey: true })
    api.saveSettings.mockResolvedValue(view({ saved: true }))
    press('Remove key')
    press('Save')
    await waitFor(() => expect(api.saveSettings).toHaveBeenCalledWith({ ...SETTINGS, apiKey: null, revision: 'r1' }))
  })

  it('says that a saved key does not go to a new address', async () => {
    await open({ hasApiKey: true })
    expect(screen.queryByText(/will not be sent to the new address/)).toBeNull()
    set('Model server URL', 'http://other/v1')
    expect(screen.getByText(/will not be sent to the new address/)).toBeTruthy()
  })

  it('lets a key removal be undone, and a typed key replace it', async () => {
    await open({ hasApiKey: true })
    press('Remove key')
    press('Keep key')
    expect(screen.getByText(/A key is saved/)).toBeTruthy()
    press('Remove key')
    set('API key', 'sk-2')
    expect(screen.queryByText(/will be removed/)).toBeNull()
    expect(screen.getByText('This key replaces the saved one when you save.')).toBeTruthy()
  })

  it('accepts a value outside the limits that was already there', async () => {
    const settings = { ...SETTINGS, chunkWords: 30, modelTimeoutMs: 90_000 }
    await open({ settings, defaults: settings })
    api.saveSettings.mockResolvedValue(view())
    set('Model', 'big-model')
    press('Save')
    await waitFor(() =>
      expect(api.saveSettings).toHaveBeenCalledWith({ ...settings, model: 'big-model', revision: 'r1' }),
    )
  })

  it('shows the other settings when another administrator saved first', async () => {
    await open()
    api.saveSettings.mockRejectedValue(new ApiError(409, 'buzz_settings_changed', {}))
    api.getSettings.mockResolvedValue(view({ settings: { ...SETTINGS, jobKeepDays: 90 }, saved: true }))
    set('Model', 'big-model')
    press('Save')
    await waitFor(() =>
      expect((screen.getByLabelText('Keep finished jobs (days)') as HTMLInputElement).value).toBe('90'),
    )
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('Another administrator'))
  })

  it('says when the saved settings could not be read', async () => {
    await open({ damaged: true })
    expect(screen.getByText(/saved settings could not be read/)).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Reset to defaults' }) as HTMLButtonElement).disabled).toBe(false)
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('names a value that is out of range and does not save', async () => {
    await open()
    set('Words per question', '10')
    press('Save')
    expect(await screen.findByText('Enter a whole number from 50 to 2000.')).toBeTruthy()
    set('Words per question', '')
    press('Save')
    expect(screen.getByText('Enter a whole number from 50 to 2000.')).toBeTruthy()
    expect(api.saveSettings).not.toHaveBeenCalled()
  })

  it('shows beside its field what the server refused', async () => {
    await open()
    api.saveSettings.mockRejectedValue(new ApiError(422, 'buzz_bad_settings', { fields: ['modelUrl'] }))
    set('Model server URL', 'http://a b/v1')
    press('Save')
    expect(await screen.findByText(/Enter an address that starts with http/)).toBeTruthy()
  })

  it('asks before a shorter keep time, and only then', async () => {
    await open()
    api.saveSettings.mockResolvedValue(view({ saved: true }))
    vi.mocked(window.confirm).mockReturnValue(false)
    set('Keep finished jobs (days)', '2')
    press('Save')
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('more than 2 days ago'))
    expect(api.saveSettings).not.toHaveBeenCalled()
    set('Keep finished jobs (days)', '9')
    press('Save')
    await waitFor(() => expect(api.saveSettings).toHaveBeenCalled())
    expect(window.confirm).toHaveBeenCalledTimes(1)
  })

  it('offers its changes to the question asked on leaving the tab, and says whether they were saved', async () => {
    await open()
    const results: boolean[] = []
    setAskToLeave(async (save) => {
      results.push(await save())
      return true
    })
    await mayLeaveAdminTab()
    expect(results).toEqual([])
    set('Words per question', '10')
    await act(async () => void (await mayLeaveAdminTab()))
    api.saveSettings.mockRejectedValueOnce(new ApiError(502, 'buzz_unavailable', {}))
    set('Words per question', '300')
    await act(async () => void (await mayLeaveAdminTab()))
    api.saveSettings.mockResolvedValue(view({ saved: true }))
    await act(async () => void (await mayLeaveAdminTab()))
    expect(results).toEqual([false, false, true])
    setAskToLeave(null)
  })

  it('resets after asking', async () => {
    await open({ saved: true, settings: { ...SETTINGS, model: 'big-model' } })
    api.resetSettings.mockResolvedValue(view())
    press('Reset to defaults')
    expect(window.confirm).toHaveBeenCalled()
    await waitFor(() => expect((screen.getByLabelText('Model') as HTMLInputElement).value).toBe('qwen3.5:9b'))
  })

  it('tests the values on screen without saving, and drops the result when a value changes', async () => {
    await open()
    api.testSettings.mockResolvedValue({ ok: true, ms: 2300 })
    set('Model', 'big-model')
    press('Test connection')
    expect(await screen.findByText(/The model answered in 2.3 seconds/)).toBeTruthy()
    expect(api.testSettings).toHaveBeenCalledWith({ ...SETTINGS, model: 'big-model' })
    expect(api.saveSettings).not.toHaveBeenCalled()
    set('Model', 'bigger-model')
    expect(screen.queryByText(/The model answered/)).toBeNull()
  })

  it('gives the download command when the bundled server lacks the model, and not for another server', async () => {
    await open()
    api.testSettings.mockResolvedValue({ ok: false, why: 'missing', ms: 5 })
    set('Model', 'gemma4:e4b')
    press('Test connection')
    expect(await screen.findByText(/-e MODEL=gemma4:e4b buzz-model-pull/)).toBeTruthy()
    set('Model server URL', 'http://other/v1')
    press('Test connection')
    expect(await screen.findByText(/does not have this model/)).toBeTruthy()
    expect(screen.queryByText(/buzz-model-pull/)).toBeNull()
  })

  it.each([
    ['unreachable', undefined, /could not reach/],
    ['refused', undefined, /refused the key/],
    ['slow', undefined, /did not answer in time/],
    ['rejected', 400, /HTTP 400/],
    ['unusable', undefined, /not in the form Buzz needs/],
  ])('explains a test that ends %s', async (why, status, text) => {
    await open()
    api.testSettings.mockResolvedValue({ ok: false, why, status, ms: 5 })
    press('Test connection')
    expect(await screen.findByText(text)).toBeTruthy()
  })

  it('offers to try again when the settings cannot be read', async () => {
    api.getSettings.mockRejectedValueOnce(new ApiError(502, 'buzz_unavailable', {}))
    render(<BuzzSettingsTab />)
    expect(await screen.findByText(/Buzz is not answering/)).toBeTruthy()
    api.getSettings.mockResolvedValue(view())
    press('Try again')
    expect(await screen.findByLabelText('Model')).toBeTruthy()
  })
})
