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

import type { DraftResource } from '@/lib/buzz/types'

/** The rules Buzz found about who may use what. A rule that is not kept is left out of the draft. */
export function BuzzResourcesTab({
  resources,
  dropped,
  disabled,
  onKeep,
}: {
  resources: DraftResource[]
  /** Names of the rules the author does not want. Buzz leaves these out of `resources`. */
  dropped: string[]
  disabled: boolean
  onKeep: (name: string, keep: boolean) => void
}) {
  if (resources.length === 0 && dropped.length === 0)
    return <p className="text-sm text-muted-foreground">Buzz found no rules about who may use what.</p>
  const box = (name: string, keep: boolean) => (
    <input
      type="checkbox"
      aria-label={`Keep ${name}`}
      className="mt-0.5 h-4 w-4 shrink-0"
      checked={keep}
      disabled={disabled}
      onChange={(e) => onKeep(name, e.target.checked)}
    />
  )
  return (
    <ul className="space-y-2 text-sm">
      {resources.map((r) => (
        <li key={r.name} className="flex gap-2 rounded-md border border-border p-2">
          {box(r.name, true)}
          <div className="min-w-0">
            <p className="font-medium">
              {r.name}
              <span className="ml-2 text-xs font-normal text-muted-foreground">
                {r.rule}
                {r.limit !== undefined ? ` (limit ${r.limit})` : ''}
              </span>
            </p>
            <p className="text-foreground/90">{r.sourceQuote}</p>
            <p className="text-xs text-muted-foreground">Page {r.page}</p>
          </div>
        </li>
      ))}
      {dropped.map((name) => (
        <li key={name} className="flex gap-2 rounded-md border border-dashed border-border p-2 text-muted-foreground">
          {box(name, false)}
          <p>{name}: not kept</p>
        </li>
      ))}
    </ul>
  )
}
