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

import { Badge } from '@mission/ui'
import { STEP_MARK_LABELS } from '@/lib/buzz/buzzMarks'
import type { DraftAction, Procedure } from '@/lib/buzz/types'

/** The drafted steps of one procedure, in order. */
export function BuzzStepsPane({
  procedure,
  actions,
  actionOf,
  selectedStepId,
  disabled,
  onSelect,
  onActionChange,
}: {
  procedure: Procedure
  actions: DraftAction[]
  /** step id -> the name of the action it calls */
  actionOf: Record<string, string>
  selectedStepId: string | null
  disabled: boolean
  onSelect: (stepId: string) => void
  onActionChange: (stepId: string, actionName: string) => void
}) {
  const labelOf = (stepId: string): string => procedure.steps.find((s) => s.id === stepId)?.label ?? ''
  return (
    <ol className="space-y-2">
      {procedure.steps.map((step, i) => {
        const selected = step.id === selectedStepId
        return (
          <li
            key={step.id}
            data-step={step.id}
            aria-current={selected ? 'true' : undefined}
            className={`rounded-md border p-2 text-sm ${selected ? 'border-primary bg-accent/40' : 'border-border'}`}
          >
            {procedure.relations.map((r, n) =>
              r.kind === 'decision' && r.beforeStepId === step.id ? (
                <p key={n} className="mb-1 text-xs text-muted-foreground">
                  Asks: {r.question} {r.optional ? 'No skips this step.' : 'No asks again.'}
                </p>
              ) : r.kind === 'parallel' && r.stepId === step.id ? (
                <p key={n} className="mb-1 text-xs text-muted-foreground">
                  At the same time as: {labelOf(r.withStepId)}
                </p>
              ) : null,
            )}
            <div className="flex items-center gap-2">
              <span className="w-5 shrink-0 text-right text-xs text-muted-foreground" aria-hidden="true">
                {i + 1}
              </span>
              <button
                type="button"
                className="min-w-0 flex-1 truncate text-left font-medium hover:underline"
                onClick={() => onSelect(step.id)}
              >
                {step.label || 'Step'}
              </button>
              <select
                aria-label={`Action of ${step.label}`}
                className="h-7 max-w-[45%] rounded-md border border-input bg-background px-2 text-xs"
                value={actionOf[step.id] ?? ''}
                disabled={disabled}
                onChange={(e) => onActionChange(step.id, e.target.value)}
              >
                {actionOf[step.id] === undefined && <option value="">No action</option>}
                {actions.map((a) => (
                  <option key={a.name} value={a.name}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>
            {(step.values.length > 0 || step.marks.length > 0) && (
              <div className="mt-1 flex flex-wrap items-center gap-1 pl-7 text-xs">
                {step.values.map((v, n) => (
                  <span key={n} className="rounded bg-muted px-1.5 py-0.5">
                    {v.name}: {v.value}
                  </span>
                ))}
                {step.marks.map((m) => (
                  <Badge key={m} variant="outline">
                    {STEP_MARK_LABELS[m] ?? m}
                  </Badge>
                ))}
              </div>
            )}
          </li>
        )
      })}
    </ol>
  )
}
