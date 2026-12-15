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

// Administration > Buzz. Buzz keeps these settings itself (docs: "Buzz (optional)"); they take
// effect without a restart. The saved API key never reaches the browser.

import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Loader2, PlugZap, Save } from 'lucide-react'
import { Button } from '@mission/ui'
import { BuzzIcon } from '@/components/buzz/BuzzIcon'
import { buzzApi, buzzErrorMessage } from '@/lib/buzz/buzzApi'
import type { BuzzSettings, BuzzSettingsInput, BuzzSettingsView, BuzzTestResult } from '@/lib/buzz/types'
import { useUnsavedAdminTab } from './unsavedAdminTab'
import { ApiError } from '@/stores/specificationStore/apiClient'

type Field = keyof BuzzSettings | 'apiKey'
type Form = Record<Field, string> & { removeKey: boolean }
type Errors = Partial<Record<Field, string>>

const MINUTE = 60_000
const SECOND = 1000
/** Whole numbers on screen: what one of them is in Buzz's own unit, and the limits Buzz enforces. */
const NUMBERS = {
  chunkWords: { unit: 1, min: 50, max: 2000 },
  modelTimeoutMs: { unit: MINUTE, min: 1, max: 1440 },
  modelRetryWaitMs: { unit: SECOND, min: 1, max: 300 },
  jobKeepDays: { unit: 1, min: 1, max: 3650 },
} as const
type NumberField = keyof typeof NUMBERS
const NUMBER_FIELDS = Object.keys(NUMBERS) as NumberField[]

const REASONING = [
  { value: 'none', label: 'None (fastest)' },
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'off', label: 'Do not send this setting' },
]
const INPUT = 'w-full rounded-md border border-border bg-background px-2 py-1 text-sm'

const formOf = (s: BuzzSettings): Form => ({
  modelUrl: s.modelUrl,
  model: s.model,
  modelReasoning: s.modelReasoning,
  chunkWords: String(s.chunkWords),
  modelTimeoutMs: String(s.modelTimeoutMs / MINUTE),
  modelRetryWaitMs: String(s.modelRetryWaitMs / SECOND),
  jobKeepDays: String(s.jobKeepDays),
  apiKey: '',
  removeKey: false,
})

const numberError = (f: NumberField): string => `Enter a whole number from ${NUMBERS[f].min} to ${NUMBERS[f].max}.`
const errorFor = (f: Field): string => {
  if (f in NUMBERS) return numberError(f as NumberField)
  if (f === 'modelUrl')
    return 'Enter an address that starts with http:// or https://, with no spaces, no user name or password, and no ? or #.'
  if (f === 'model') return 'Enter the name of the model.'
  if (f === 'apiKey') return 'A key cannot hold spaces or special characters.'
  return 'Choose one of the list.'
}

/** What to send, or what is wrong with it. */
function read(form: Form, view: BuzzSettingsView): { input: BuzzSettingsInput } | { errors: Errors } {
  const errors: Errors = {}
  const numbers = {} as Record<NumberField, number>
  for (const f of NUMBER_FIELDS) {
    const n = Number(form[f])
    // A value already in use stays usable, also when it was set outside the limits at installation.
    const inUse = [view.settings, view.defaults].find((s) => form[f] === String(s[f] / NUMBERS[f].unit))
    if (inUse) {
      numbers[f] = inUse[f]
      continue
    }
    if (form[f].trim() === '' || !Number.isInteger(n) || n < NUMBERS[f].min || n > NUMBERS[f].max)
      errors[f] = numberError(f)
    numbers[f] = n * NUMBERS[f].unit
  }
  if (!/^https?:\/\/[^\s?#]+$/i.test(form.modelUrl.trim())) errors.modelUrl = errorFor('modelUrl')
  if (form.model.trim() === '') errors.model = errorFor('model')
  if (Object.keys(errors).length > 0) return { errors }
  const key = form.apiKey.trim()
  return {
    input: {
      modelUrl: form.modelUrl.trim(),
      model: form.model.trim(),
      modelReasoning: form.modelReasoning,
      ...numbers,
      ...(key ? { apiKey: key } : form.removeKey ? { apiKey: null } : {}),
    },
  }
}

const sameUrl = (a: string, b: string): boolean => a.trim().replace(/\/+$/, '') === b.trim().replace(/\/+$/, '')

/** The download command, when the model server is the one that comes with Buzz. */
function pullCommand(input: BuzzSettingsInput): string | null {
  if (!/^http:\/\/buzz-ollama[:/]/i.test(input.modelUrl) || !/^[\w.:/-]+$/.test(input.model)) return null
  return `docker compose -f docker-compose.yml -f docker-compose.buzz.yml --profile buzz-setup run --rm -e MODEL=${input.model} buzz-model-pull`
}

function testMessage(r: BuzzTestResult): string {
  if (r.ok) return `The model answered in ${(r.ms / SECOND).toFixed(1)} seconds. These settings work.`
  switch (r.why) {
    case 'unreachable':
      return 'Buzz could not reach a model server at this address. For an https address, the server also needs a certificate from a public authority.'
    case 'missing':
      return 'The server answered, but it does not have this model, or the address is not complete. Most addresses end in /v1.'
    case 'refused':
      return 'The model server refused the key, or it needs one.'
    case 'slow':
      return 'The model did not answer in time. It may be busy with a job or still loading. Try again in a minute.'
    case 'rejected':
      return `The model server refused the request (HTTP ${r.status ?? 'error'}). If it does not know the reasoning setting, choose "Do not send this setting".`
    default:
      return 'The model answered, but not in the form Buzz needs. The server must support JSON schema answers.'
  }
}

export function BuzzSettingsTab() {
  const [view, setView] = useState<BuzzSettingsView | null>(null)
  const [form, setForm] = useState<Form | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [errors, setErrors] = useState<Errors>({})
  const [busy, setBusy] = useState<'save' | 'reset' | 'test' | null>(null)
  const [tested, setTested] = useState<{ result: BuzzTestResult; input: BuzzSettingsInput } | null>(null)

  const show = (v: BuzzSettingsView) => {
    setView(v)
    setForm(formOf(v.settings))
    setErrors({})
    setTested(null)
  }
  const load = useCallback(async () => {
    setLoadError(null)
    try {
      show(await buzzApi.getSettings())
    } catch (err) {
      setLoadError(buzzErrorMessage(err))
    }
  }, [])
  useEffect(() => {
    load()
  }, [load])

  const dirty = view !== null && form !== null && JSON.stringify(form) !== JSON.stringify(formOf(view.settings))
  const change = (patch: Partial<Form>) => {
    setForm((f) => f && { ...f, ...patch })
    setErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !(k in patch))))
    setTested(null)
  }
  const fail = (err: unknown) => {
    const fields = err instanceof ApiError && err.code === 'buzz_bad_settings' ? err.body.fields : undefined
    if (Array.isArray(fields) && fields.length > 0)
      setErrors(Object.fromEntries((fields as Field[]).map((f) => [f, errorFor(f)])))
    else toast.error(buzzErrorMessage(err))
    if (err instanceof ApiError && err.code === 'buzz_settings_changed') void load()
  }
  /** The values on screen, or null after showing what is wrong with them. */
  const values = (): BuzzSettingsInput | null => {
    if (!view || !form) return null
    const got = read(form, view)
    if ('input' in got) return got.input
    setErrors(got.errors)
    return null
  }
  const run = async (kind: 'save' | 'reset' | 'test', work: () => Promise<void>): Promise<boolean> => {
    setBusy(kind)
    try {
      await work()
      return true
    } catch (err) {
      fail(err)
      return false
    } finally {
      setBusy(null)
    }
  }

  const keepWarning = (days: number) =>
    `Jobs that finished more than ${days} ${days === 1 ? 'day' : 'days'} ago, and their documents, will be deleted within the hour. Drafts already created in Designer stay.`

  /** Resolves with whether the settings were saved. */
  const save = async (): Promise<boolean> => {
    const input = busy === 'save' ? null : values()
    if (!view || !input) return false
    if (
      (view.damaged || input.jobKeepDays < view.settings.jobKeepDays) &&
      !window.confirm(`${keepWarning(input.jobKeepDays)} Save these settings?`)
    )
      return false
    return run('save', async () => {
      show(await buzzApi.saveSettings({ ...input, revision: view.revision }))
      toast.success('Buzz settings saved')
    })
  }
  useUnsavedAdminTab(dirty, save)

  if (loadError)
    return (
      <div className="rounded-md border border-border bg-background p-4 space-y-3">
        <p className="text-sm text-foreground">{loadError}</p>
        <Button size="sm" variant="outline" onClick={load}>
          Try again
        </Button>
      </div>
    )
  if (!view || !form)
    return (
      <div className="flex items-center justify-center py-4">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    )

  const reset = () => {
    const shorter = view.damaged || view.defaults.jobKeepDays < view.settings.jobKeepDays
    const text = `Go back to the settings Buzz was installed with? The saved settings and key are removed.${shorter ? ` ${keepWarning(view.defaults.jobKeepDays)}` : ''}`
    if (!window.confirm(text)) return
    void run('reset', async () => {
      show(await buzzApi.resetSettings())
      toast.success('Buzz settings reset')
    })
  }
  const test = () => {
    const input = values()
    if (!input) return
    setTested(null)
    void run('test', async () => setTested({ result: await buzzApi.testSettings(input), input }))
  }

  const field = (name: Field, label: string, hint: ReactNode, control?: ReactNode) => (
    <div className="space-y-1">
      <label htmlFor={`buzz-${name}`} className="block text-sm font-medium text-foreground">
        {label}
      </label>
      {control ?? (
        <input
          id={`buzz-${name}`}
          type={name in NUMBERS ? 'number' : name === 'apiKey' ? 'password' : 'text'}
          autoComplete={name === 'apiKey' ? 'new-password' : 'off'}
          spellCheck={false}
          value={form[name]}
          disabled={busy !== null}
          aria-invalid={errors[name] ? true : undefined}
          onChange={(e) => change({ [name]: e.target.value, ...(name === 'apiKey' ? { removeKey: false } : {}) })}
          className={INPUT}
        />
      )}
      {errors[name] && <p className="text-xs text-red-600 dark:text-red-400">{errors[name]}</p>}
      <div className="text-xs text-muted-foreground">{hint}</div>
    </div>
  )

  const newAddress = !sameUrl(form.modelUrl, view.settings.modelUrl)
  const keyHint = !view.hasApiKey ? (
    'Only if the server needs one.'
  ) : form.apiKey.trim() ? (
    'This key replaces the saved one when you save.'
  ) : form.removeKey ? (
    <span className="flex items-center gap-2">
      The key will be removed when you save.
      <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => change({ removeKey: false })}>
        Keep key
      </Button>
    </span>
  ) : newAddress ? (
    'The saved key will not be sent to the new address. Enter the key for that server if it needs one.'
  ) : (
    <span className="flex items-center gap-2">
      A key is saved. Leave this empty to keep it.
      <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => change({ removeKey: true })}>
        Remove key
      </Button>
    </span>
  )
  const command = tested && !tested.result.ok && tested.result.why === 'missing' ? pullCommand(tested.input) : null
  const reasoning = REASONING.some((r) => r.value === form.modelReasoning)
    ? REASONING
    : [...REASONING, { value: form.modelReasoning, label: form.modelReasoning }]

  return (
    <div className="rounded-md border border-border bg-background p-4 space-y-5">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-foreground">Buzz</h3>
        <div className="flex items-center gap-3">
          {dirty && <span className="text-xs text-amber-600 dark:text-amber-400">Unsaved changes</span>}
          <Button size="sm" variant="outline" onClick={reset} disabled={!(view.saved || view.damaged) || busy !== null}>
            Reset to defaults
          </Button>
          <Button size="sm" onClick={() => void save()} disabled={!(dirty || view.damaged) || busy !== null}>
            {busy === 'save' ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Save className="h-4 w-4 mr-2" />}
            Save
          </Button>
        </div>
      </div>
      {/* Three lines of the text below it. */}
      <BuzzIcon className="h-12 w-12" alt="" />
      <p className="text-xs text-muted-foreground">
        Changes apply to the next job that starts. A job that is running finishes with the settings it started with.
      </p>

      {view.damaged && (
        <p className="text-sm text-red-600 dark:text-red-400">
          The saved settings could not be read. Buzz is using the ones it was installed with, and deletes no old jobs
          until you save or reset.
        </p>
      )}

      <section className="space-y-4">
        <h4 className="text-sm font-semibold text-foreground">Model</h4>
        {field(
          'modelUrl',
          'Model server URL',
          'The text of every document is sent to this address. Keep it on your own network. It usually ends in /v1.',
        )}
        {field('model', 'Model', 'The name of the model on that server.')}
        {field('apiKey', 'API key', keyHint)}
        {field(
          'modelReasoning',
          'Reasoning',
          'How long the model thinks before it answers. More is slower.',
          <select
            id="buzz-modelReasoning"
            value={form.modelReasoning}
            disabled={busy !== null}
            onChange={(e) => change({ modelReasoning: e.target.value })}
            className={INPUT}
          >
            {reasoning.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>,
        )}
        <div className="space-y-2">
          <Button size="sm" variant="outline" onClick={test} disabled={busy !== null}>
            {busy === 'test' ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <PlugZap className="h-4 w-4 mr-2" />}
            Test connection
          </Button>
          <div role="status" className="space-y-2 text-sm">
            {busy === 'test' && (
              <p className="text-muted-foreground">
                Asking the model. This can take up to two minutes if the model is not loaded yet.
              </p>
            )}
            {tested && (
              <p className={tested.result.ok ? 'text-green-700 dark:text-green-400' : 'text-red-600 dark:text-red-400'}>
                {testMessage(tested.result)}
              </p>
            )}
            {command && (
              <>
                <p className="text-foreground">
                  To download it, run this once in the MissionDesigner folder on the machine Buzz runs on:
                </p>
                <pre className="overflow-x-auto rounded-md border border-border bg-side-panel p-2 text-xs">
                  {command}
                </pre>
              </>
            )}
          </div>
        </div>
      </section>

      <section className="space-y-4">
        <h4 className="text-sm font-semibold text-foreground">Processing</h4>
        {field(
          'chunkWords',
          'Words per question',
          'The most words of the document given to the model at once. Fewer is more careful and slower.',
        )}
        {field(
          'modelTimeoutMs',
          'Longest wait for an answer (minutes)',
          'A part of the document the model does not answer in this time is left out of the draft and marked.',
        )}
        {field(
          'modelRetryWaitMs',
          'Wait before a retry (seconds)',
          'How long Buzz waits before it asks a model server that could not be used a second time.',
        )}
      </section>

      <section className="space-y-4">
        <h4 className="text-sm font-semibold text-foreground">Storage</h4>
        {field(
          'jobKeepDays',
          'Keep finished jobs (days)',
          'A finished job and its copy of the document are deleted after this time.',
        )}
      </section>
    </div>
  )
}
