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

// Unsaved changes on an Administration tab. A tab with a Save button reports them here; the
// guard on the Administration page asks before the tab is left, whichever way that happens.

import { useEffect } from 'react'

/** Saves the tab's changes. Resolves with whether they were saved. */
export type SaveTab = () => Promise<boolean>

let open: { dirty: boolean; save: SaveTab } | null = null
let ask: ((save: SaveTab) => Promise<boolean>) | null = null

export function useUnsavedAdminTab(dirty: boolean, save: SaveTab): void {
  // Runs after every render, so that `save` is always the one that sees the values on screen.
  useEffect(() => {
    const mine = { dirty, save }
    open = mine
    return () => {
      if (open === mine) open = null
    }
  })
}

export const adminTabIsDirty = (): boolean => open?.dirty === true

/** Sets how to ask. Resolves with whether the tab may be left. */
export function setAskToLeave(fn: ((save: SaveTab) => Promise<boolean>) | null): void {
  ask = fn
}

/** Whether the open tab may be left: at once when nothing changed, else after asking. */
export async function mayLeaveAdminTab(): Promise<boolean> {
  return open?.dirty && ask ? ask(open.save) : true
}
