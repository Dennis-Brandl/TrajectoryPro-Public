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
import type { Block, FormDocument, Section } from '@mission/form-schema'
import { applyScopedEdit, scopeDocument } from '../note-scope'
import { applyScreenEdit } from '../screen-rows'
import { moveRow } from '../structural-ops'
import { insertBlockIntoDocument } from '../document-ops'

const text = (id: string): Block => ({ id, type: 'text', content: id }) as Block

const content: Section = {
  id: 'c',
  role: 'content',
  rows: [
    { id: 'cr1', blocks: [text('A')] },
    { id: 'cr2', blocks: [text('B')] },
  ],
}
const note1: Section = {
  id: 'n1',
  role: 'note',
  title: 'Why',
  rows: [
    { id: 'nr1', blocks: [text('X')] },
    { id: 'nr2', blocks: [text('Y')] },
  ],
  rowsAt: {
    phone: [
      { id: 'p1', blockIds: ['Y'] },
      { id: 'p2', blockIds: ['X'] },
    ],
  },
}
const note2: Section = { id: 'n2', role: 'note', title: 'How', rows: [{ id: 'mr1', blocks: [text('Z')] }] }
const footer: Section = { id: 'f', role: 'footer', rows: [] }

/** Notes in the middle on purpose: write-back puts them last. */
const doc = (): FormDocument => ({ version: 2, sections: [content, note1, note2, footer] })

let n = 0
const newId = () => `new${++n}`

describe('scopeDocument', () => {
  it('form scope returns the document itself when it has no notes', () => {
    const d: FormDocument = { version: 2, sections: [content] }
    expect(scopeDocument(d, null)).toBe(d)
  })

  it('form scope hides the notes', () => {
    const s = scopeDocument(doc(), null)
    expect(s.sections.map((x) => x.id)).toEqual(['c', 'f'])
  })

  it("note scope shows that note alone, as one content section with the note's rows and rowsAt (no title)", () => {
    const s = scopeDocument(doc(), 'n1')
    expect(s.version).toBe(2)
    expect(s.sections).toEqual([{ id: 'n1', role: 'content', rows: note1.rows, rowsAt: note1.rowsAt }])
    expect(s.sections[0]).not.toHaveProperty('title')
  })

  it('note scope of a note without rowsAt carries no rowsAt key', () => {
    const s = scopeDocument(doc(), 'n2')
    expect(s.sections[0]).toEqual({ id: 'n2', role: 'content', rows: note2.rows })
    expect(s.sections[0]).not.toHaveProperty('rowsAt')
  })

  it('a note id that does not exist falls back to the form scope', () => {
    expect(scopeDocument(doc(), 'gone').sections.map((x) => x.id)).toEqual(['c', 'f'])
  })
})

describe('applyScopedEdit', () => {
  it('an edit in note scope changes only that note (title and role kept)', () => {
    const d = doc()
    const out = applyScopedEdit(d, 'n1', (v) => moveRow(v, 'nr2', { sectionId: 'n1', afterRowId: null }))
    const n1 = out.sections.find((s) => s.id === 'n1')!
    expect(n1.role).toBe('note')
    expect(n1.title).toBe('Why')
    expect(n1.rows.map((r) => r.id)).toEqual(['nr2', 'nr1'])
    expect(n1.rowsAt).toEqual(note1.rowsAt)
    expect(out.sections.map((s) => s.id)).toEqual(['c', 'n1', 'n2', 'f'])
    expect(out.sections[0]).toBe(content)
    expect(out.sections[2]).toBe(note2)
    expect(out.sections[3]).toBe(footer)
  })

  it('a new block inserted in note scope lands in the note', () => {
    const out = applyScopedEdit(doc(), 'n2', (v) => insertBlockIntoDocument(v, text('NEW')))
    const n2 = out.sections.find((s) => s.id === 'n2')!
    expect(n2.rows.flatMap((r) => r.blocks.map((b) => b.id))).toEqual(['Z', 'NEW'])
    expect(out.sections.find((s) => s.id === 'c')).toBe(content)
  })

  it('a Phone-tab edit in note scope writes the note its own phone rows', () => {
    const d = doc()
    const out = applyScopedEdit(d, 'n2', (v) =>
      applyScreenEdit(v, 'phone', (view) => insertBlockIntoDocument(view, text('NEW')), newId),
    )
    const n2 = out.sections.find((s) => s.id === 'n2')!
    expect(n2.role).toBe('note')
    expect(n2.title).toBe('How')
    expect(n2.rows.flatMap((r) => r.blocks.map((b) => b.id))).toEqual(['Z', 'NEW'])
  })

  it('an edit in form scope leaves the notes untouched and puts them last', () => {
    const d = doc()
    const out = applyScopedEdit(d, null, (v) => moveRow(v, 'cr2', { sectionId: 'c', afterRowId: null }))
    expect(out.sections.map((s) => s.id)).toEqual(['c', 'f', 'n1', 'n2'])
    expect(out.sections[0].rows.map((r) => r.id)).toEqual(['cr2', 'cr1'])
    expect(out.sections[2]).toBe(note1)
    expect(out.sections[3]).toBe(note2)
  })

  it('a new block in form scope lands in the form, not in a note', () => {
    const out = applyScopedEdit(doc(), null, (v) => insertBlockIntoDocument(v, text('NEW')))
    expect(out.sections[0].rows.flatMap((r) => r.blocks.map((b) => b.id))).toEqual(['A', 'B', 'NEW'])
    expect(out.sections.find((s) => s.id === 'n2')).toBe(note2)
  })

  it('a no-op edit returns the same document in both scopes', () => {
    const d = doc()
    expect(applyScopedEdit(d, null, (v) => v)).toBe(d)
    expect(applyScopedEdit(d, 'n1', (v) => v)).toBe(d)
    const plain: FormDocument = { version: 2, sections: [content] }
    expect(applyScopedEdit(plain, null, (v) => v)).toBe(plain)
  })

  it('a footer section added by an edit in note scope is discarded', () => {
    const d = doc()
    const out = applyScopedEdit(d, 'n2', (v) => ({
      ...v,
      sections: [...v.sections, { id: 'newFooter', role: 'footer', rows: [{ id: 'fr', blocks: [text('BTN')] }] }],
    }))
    expect(out.sections.map((s) => s.id)).toEqual(['c', 'n1', 'n2', 'f'])
    expect(out.sections.some((s) => s.rows.some((r) => r.blocks.some((b) => b.id === 'BTN')))).toBe(false)
  })
})
