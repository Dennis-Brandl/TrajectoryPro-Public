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

import { useState } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'

type Loc = { pathname: string; search: { tab?: string } }
type Opts = {
  shouldBlockFn: (a: { current: Loc; next: Loc }) => Promise<boolean>
  enableBeforeUnload: () => boolean
}
const router = vi.hoisted(() => ({ opts: null as unknown }))
vi.mock('@tanstack/react-router', () => ({ useBlocker: (o: unknown) => void (router.opts = o) }))

import { UnsavedAdminGuard } from '../UnsavedAdminGuard'
import { mayLeaveAdminTab, useUnsavedAdminTab } from '../unsavedAdminTab'

const save = vi.fn<() => Promise<boolean>>()
function Tab() {
  const [dirty, setDirty] = useState(false)
  useUnsavedAdminTab(dirty, save)
  return <button onClick={() => setDirty(true)}>edit</button>
}
const at = (tab?: string, pathname = '/admin'): Loc => ({ pathname, search: tab ? { tab } : {} })
const opts = () => router.opts as Opts
/** Tries to go somewhere; resolves with whether it was stopped. */
async function go(next: Loc, current = at('buzz')) {
  let stopped!: Promise<boolean>
  await act(async () => {
    stopped = opts().shouldBlockFn({ current, next })
    await Promise.resolve()
  })
  return { stopped: () => stopped }
}
const press = (name: string) => act(async () => void fireEvent.click(screen.getByRole('button', { name })))
function open() {
  return render(
    <>
      <Tab />
      <UnsavedAdminGuard />
    </>,
  )
}
const asked = () => screen.queryByText('Unsaved Changes') !== null

beforeEach(() => vi.clearAllMocks())

describe('leaving an administration tab', () => {
  it('asks nothing when nothing changed', async () => {
    open()
    expect(await (await go(at('teams'))).stopped()).toBe(false)
    expect(opts().enableBeforeUnload()).toBe(false)
    expect(await mayLeaveAdminTab()).toBe(true)
  })

  it('saves and goes on', async () => {
    open()
    await press('edit')
    expect(opts().enableBeforeUnload()).toBe(true)
    save.mockResolvedValue(true)
    const nav = await go(at('teams'))
    expect(asked()).toBe(true)
    await press('Save Changes')
    expect(await nav.stopped()).toBe(false)
    expect(save).toHaveBeenCalledTimes(1)
    expect(asked()).toBe(false)
  })

  it('stays when the save did not succeed', async () => {
    open()
    await press('edit')
    save.mockResolvedValue(false)
    const nav = await go(at(undefined, '/'))
    await press('Save Changes')
    expect(await nav.stopped()).toBe(true)
  })

  it('goes on without saving on Discard, and stays on Keep Editing', async () => {
    open()
    await press('edit')
    const first = await go(at('teams'))
    await press('Keep Editing')
    expect(await first.stopped()).toBe(true)
    const second = await go(at('teams'))
    await press('Discard')
    expect(await second.stopped()).toBe(false)
    expect(save).not.toHaveBeenCalled()
  })

  it('does not ask for the tab that is open, or on the way to sign-in', async () => {
    open()
    await press('edit')
    expect(await (await go(at('buzz'))).stopped()).toBe(false)
    expect(await (await go(at(undefined, '/login'))).stopped()).toBe(false)
    expect(asked()).toBe(false)
  })

  it('asks before signing out, and forgets a tab that has closed', async () => {
    const { unmount } = open()
    await press('edit')
    let may!: Promise<boolean>
    await act(async () => void (may = mayLeaveAdminTab()))
    await press('Keep Editing')
    expect(await may).toBe(false)
    unmount()
    expect(await mayLeaveAdminTab()).toBe(true)
  })
})
