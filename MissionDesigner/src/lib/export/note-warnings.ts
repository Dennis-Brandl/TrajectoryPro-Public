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
import { findNoteProblems } from '@mission/form-schema'
import type { Specification } from '@/types/library'
import type { StepNodeData, WorkflowNode } from '@/types/nodes'

/**
 * Advisory warnings for form notes (spec 2026-12-12): a note nothing links to, and a note with
 * nothing in it. Warnings only, never blocking, so they are not part of validateWorkflow (which
 * blocks export and holds the other form checks, such as findHiddenRequired).
 */
export function collectNoteWarnings(nodes: WorkflowNode[]): string[] {
  const out: string[] = []
  for (const node of nodes) {
    if (node.type !== 'userInteractionStep' && node.type !== 'yesNoStep') continue
    const data = node.data as StepNodeData
    if (!data.formDocument) continue
    for (const problem of findNoteProblems(data.formDocument)) out.push(`${data.label || node.id}: ${problem.message}`)
  }
  return out
}

/** The same warnings for the open workflow and every child workflow, each child's prefixed with its
 *  name (as the fixed button row warnings are). */
export function collectNoteWarningsWithChildren(
  parentNodes: WorkflowNode[],
  parentSpecId: string,
  allSpecs: Specification[],
): string[] {
  const out = collectNoteWarnings(parentNodes)
  const walk = (specId: string) => {
    for (const child of allSpecs) {
      const data = child.data as { parentSpecificationId?: string; nodes?: WorkflowNode[] } | null
      if (data?.parentSpecificationId !== specId) continue
      for (const w of collectNoteWarnings(data.nodes ?? [])) out.push(`${child.name} — ${w}`)
      walk(child.id)
    }
  }
  walk(parentSpecId)
  return out
}

/** Toast text for the warnings (same ' · ' separator as the other export warnings). */
export function formatNoteWarnings(warnings: string[]): string {
  return `Notes: ${warnings.join(' · ')}`
}
