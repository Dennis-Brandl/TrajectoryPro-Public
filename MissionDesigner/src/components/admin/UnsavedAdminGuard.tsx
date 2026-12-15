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

import { useCallback, useEffect, useRef, useState } from 'react'
import { useBlocker } from '@tanstack/react-router'
import { UnsavedChangesAlert } from '@/components/properties/UnsavedChangesAlert'
import { adminTabIsDirty, mayLeaveAdminTab, setAskToLeave, type SaveTab } from './unsavedAdminTab'

interface Place {
  pathname: string
  search: unknown
}
const tabOf = (p: Place): string => (p.search as { tab?: string } | undefined)?.tab ?? 'accounts'

/** Asks to save when an Administration tab with unsaved changes is about to be left. */
export function UnsavedAdminGuard() {
  const [asking, setAsking] = useState(false)
  const question = useRef<{ save: SaveTab; answer: (mayLeave: boolean) => void } | null>(null)

  /** Closes the question and hands it over, once: the dialog also reports "closed" after a button is pressed. */
  const take = useCallback(() => {
    const q = question.current
    question.current = null
    setAsking(false)
    return q
  }, [])

  useEffect(() => {
    setAskToLeave(
      (save) =>
        new Promise((answer) => {
          question.current?.answer(false)
          question.current = { save, answer }
          setAsking(true)
        }),
    )
    return () => {
      setAskToLeave(null)
      question.current?.answer(false)
      question.current = null
    }
  }, [])

  const shouldBlockFn = useCallback(async ({ current, next }: { current: Place; next: Place }) => {
    // Signing out asks before it ends the session; after that nothing could be saved.
    if (next.pathname === '/login') return false
    if (next.pathname === current.pathname && tabOf(next) === tabOf(current)) return false
    return !(await mayLeaveAdminTab())
  }, [])
  useBlocker({ shouldBlockFn, enableBeforeUnload: adminTabIsDirty })

  return (
    <UnsavedChangesAlert
      open={asking}
      onSave={() => {
        const q = take()
        if (q) void q.save().then(q.answer, () => q.answer(false))
      }}
      onDiscard={() => take()?.answer(true)}
      onKeepEditing={() => take()?.answer(false)}
    />
  )
}
