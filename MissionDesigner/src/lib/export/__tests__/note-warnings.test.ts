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
import { describe, it, expect } from 'vitest'
import type { FormDocument } from '@mission/form-schema'
import { collectNoteWarnings, collectNoteWarningsWithChildren, formatNoteWarnings } from '../note-warnings'
import { validateWorkflow } from '../workflow-validation'
import type { Specification } from '@/types/library'
import type { WorkflowNode } from '@/types/nodes'

const form = (linked: boolean, noteRows: FormDocument['sections'][number]['rows']): FormDocument => ({
  version: 2,
  sections: [
    {
      id: 'c',
      role: 'content',
      rows: [{ id: 'r', blocks: [{ id: 't', type: 'text', content: linked ? '<a data-note="n1">why</a>' : 'why' }] }],
    },
    { id: 'n1', role: 'note', title: 'Why', rows: noteRows },
  ],
})

const step = (label: string, formDocument: FormDocument, type = 'userInteractionStep') =>
  ({ id: label, type, position: { x: 0, y: 0 }, data: { label, formDocument } }) as unknown as WorkflowNode

const FULL = [{ id: 'nr', blocks: [{ id: 'x', type: 'text' as const, content: 'x' }] }]

describe('collectNoteWarnings', () => {
  it('names the step for a note nothing links to and for an empty note', () => {
    expect(collectNoteWarnings([step('Inspect', form(false, []))])).toEqual([
      'Inspect: Note "Why" is not linked from any text.',
      'Inspect: Note "Why" is empty.',
    ])
  })

  it('says nothing for a linked note with content, or a form without notes', () => {
    expect(collectNoteWarnings([step('Inspect', form(true, FULL))])).toEqual([])
    expect(
      collectNoteWarnings([step('Plain', { version: 2, sections: [{ id: 'c', role: 'content', rows: [] }] })]),
    ).toEqual([])
  })

  it('checks Yes/No steps too, and skips steps without a form', () => {
    const noForm = { id: 's', type: 'scriptStep', position: { x: 0, y: 0 }, data: { label: 's' } } as WorkflowNode
    expect(collectNoteWarnings([step('Ask', form(true, []), 'yesNoStep'), noForm])).toEqual([
      'Ask: Note "Why" is empty.',
    ])
  })

  it('walks child workflows, prefixing their names', () => {
    const child = {
      id: 'child',
      name: 'Child',
      data: { parentSpecificationId: 'parent', nodes: [step('Deep', form(false, FULL))] },
    } as unknown as Specification
    expect(collectNoteWarningsWithChildren([], 'parent', [child])).toEqual([
      'Child — Deep: Note "Why" is not linked from any text.',
    ])
  })

  it('formats them for one toast', () => {
    expect(formatNoteWarnings(['a', 'b'])).toBe('Notes: a · b')
  })

  it('never blocks export', () => {
    const start = { id: 'st', type: 'start', position: { x: 0, y: 0 }, data: {} } as WorkflowNode
    const end = { id: 'e', type: 'end', position: { x: 0, y: 0 }, data: {} } as WorkflowNode
    const edges = [
      { id: 'a', source: 'st', target: 'Inspect' },
      { id: 'b', source: 'Inspect', target: 'e' },
    ]
    const errors = validateWorkflow([start, step('Inspect', form(false, [])), end], edges)
    expect(errors.filter((e) => e.message.includes('Note'))).toEqual([])
  })
})
