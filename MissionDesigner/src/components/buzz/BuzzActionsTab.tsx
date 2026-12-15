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

import { useState } from 'react'
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
} from '@mission/ui'
import { ACTION_MARK_LABELS, sameName } from '@/lib/buzz/buzzMarks'
import type { ActionParam, DraftAction } from '@/lib/buzz/types'

const names = (params: ActionParam[]): string => (params.length ? params.map((p) => p.name).join(', ') : 'none')

function RenameDialog({
  action,
  actions,
  onRename,
  onClose,
}: {
  action: DraftAction
  actions: DraftAction[]
  onRename: (to: string) => void
  onClose: () => void
}) {
  const [name, setName] = useState(action.name)
  const [error, setError] = useState<string | null>(null)
  const submit = () => {
    const to = name.trim()
    if (to === '') return setError('An action needs a name.')
    const clash = actions.find((a) => a !== action && sameName(a.name, to))
    if (clash) return setError(`"${clash.name}" is already an action.`)
    onRename(to)
  }
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Rename “{action.name}”</DialogTitle>
          <DialogDescription>Every step that calls this action will call it by the new name.</DialogDescription>
        </DialogHeader>
        <div className="py-2">
          <Label htmlFor="buzz-rename">New name</Label>
          <Input
            id="buzz-rename"
            className="mt-1"
            value={name}
            maxLength={100}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && submit()}
          />
          {error && (
            <p role="alert" className="mt-2 text-sm text-destructive">
              {error}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit}>Rename</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function MergeDialog({
  action,
  actions,
  onMerge,
  onClose,
}: {
  action: DraftAction
  actions: DraftAction[]
  onMerge: (into: string) => void
  onClose: () => void
}) {
  const others = actions.filter((a) => a !== action)
  const [into, setInto] = useState(others[0]?.name ?? '')
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Merge “{action.name}”</DialogTitle>
          <DialogDescription>
            The steps that call “{action.name}” will call the action you choose, and “{action.name}” is removed.
          </DialogDescription>
        </DialogHeader>
        <div className="py-2">
          <Label htmlFor="buzz-merge">Merge into</Label>
          <select
            id="buzz-merge"
            className="mt-1 h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
            value={into}
            onChange={(e) => setInto(e.target.value)}
          >
            {others.map((a) => (
              <option key={a.name} value={a.name}>
                {a.name}
              </option>
            ))}
          </select>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={into === ''} onClick={() => onMerge(into)}>
            Merge
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** The actions the draft calls: those already in the author's libraries, and those Buzz proposes. */
export function BuzzActionsTab({
  actions,
  stepCount,
  disabled,
  onRename,
  onMerge,
}: {
  actions: DraftAction[]
  /** action name -> how many steps call it */
  stepCount: Record<string, number>
  disabled: boolean
  onRename: (action: DraftAction, to: string) => void
  onMerge: (action: DraftAction, into: string) => void
}) {
  const [renaming, setRenaming] = useState<DraftAction | null>(null)
  const [merging, setMerging] = useState<DraftAction | null>(null)
  const used = actions.filter((a) => !a.isNew)
  const fresh = actions.filter((a) => a.isNew)

  return (
    <div className="space-y-5 text-sm">
      <section aria-labelledby="buzz-actions-used">
        <h3 id="buzz-actions-used" className="mb-2 font-semibold">
          Used from your libraries
        </h3>
        {used.length === 0 ? (
          <p className="text-muted-foreground">None.</p>
        ) : (
          <ul className="space-y-1">
            {used.map((a) => (
              <li key={a.name} className="flex items-baseline gap-2">
                <span className="font-medium">{a.name}</span>
                <span className="text-xs text-muted-foreground">{a.library}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="buzz-actions-new">
        <h3 id="buzz-actions-new" className="mb-2 font-semibold">
          New
        </h3>
        {fresh.length === 0 ? (
          <p className="text-muted-foreground">None.</p>
        ) : (
          <ul className="space-y-2">
            {fresh.map((a) => {
              const count = stepCount[a.name] ?? 0
              return (
                <li key={a.name} className="rounded-md border border-border p-2">
                  <div className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate font-medium">{a.name}</span>
                    <span className="text-xs text-muted-foreground">{count === 1 ? '1 step' : `${count} steps`}</span>
                    <Button variant="outline" size="sm" disabled={disabled} onClick={() => setRenaming(a)}>
                      Rename
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={disabled || actions.length < 2}
                      onClick={() => setMerging(a)}
                    >
                      Merge into…
                    </Button>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">Inputs: {names(a.inputs)}</p>
                  <p className="text-xs text-muted-foreground">Outputs: {names(a.outputs)}</p>
                  {a.marks.length > 0 && (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {a.marks.map((m) => (
                        <Badge key={m} variant="outline">
                          {ACTION_MARK_LABELS[m] ?? m}
                        </Badge>
                      ))}
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </section>

      {renaming && (
        <RenameDialog
          action={renaming}
          actions={actions}
          onClose={() => setRenaming(null)}
          onRename={(to) => {
            onRename(renaming, to)
            setRenaming(null)
          }}
        />
      )}
      {merging && (
        <MergeDialog
          action={merging}
          actions={actions}
          onClose={() => setMerging(null)}
          onMerge={(into) => {
            onMerge(merging, into)
            setMerging(null)
          }}
        />
      )}
    </div>
  )
}
