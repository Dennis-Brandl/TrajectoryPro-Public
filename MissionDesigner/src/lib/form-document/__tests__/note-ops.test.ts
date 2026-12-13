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
import { validateFormDocument, type FormDocument } from '@mission/form-schema'
import { addNote, deleteNote, isValidNoteTitle, renameNote } from '../note-ops'

const doc = (): FormDocument => ({
  version: 2,
  sections: [
    {
      id: 'c',
      role: 'content',
      rows: [
        {
          id: 'r1',
          blocks: [
            {
              id: 't1',
              type: 'text',
              content: '<p>See <a data-note="n1"><strong>b</strong></a> and <a data-note="n2">c</a></p>',
            },
          ],
        },
        { id: 'r2', blocks: [{ id: 'd1', type: 'divider' }] },
      ],
    },
    { id: 'n1', role: 'note', title: 'One', rows: [{ id: 'nr1', blocks: [{ id: 'x', type: 'text', content: 'x' }] }] },
    {
      id: 'n2',
      role: 'note',
      title: 'Two',
      rows: [{ id: 'nr2', blocks: [{ id: 'h1', type: 'header', content: 'Back to <a data-note="n1">one</a>' }] }],
    },
  ],
})

describe('addNote', () => {
  it("appends { role: 'note', title, rows: [] } with the new id", () => {
    const d = doc()
    const { document, noteId } = addNote(d, 'Safety', () => 'N9')
    expect(noteId).toBe('N9')
    expect(document.sections).toHaveLength(4)
    expect(document.sections[3]).toEqual({ id: 'N9', role: 'note', title: 'Safety', rows: [] })
    expect(document.sections.slice(0, 3)).toEqual(d.sections)
  })

  it('stores the title trimmed', () => {
    expect(addNote(doc(), '  Safety  ', () => 'N9').document.sections[3].title).toBe('Safety')
  })

  it('the result is a valid form document', () => {
    expect(validateFormDocument(addNote(doc(), 'Safety', () => '123').document).ok).toBe(true)
  })
})

describe('renameNote', () => {
  it('changes only the title', () => {
    const out = renameNote(doc(), 'n1', 'Uno')
    expect(out.sections[1]).toEqual({ ...doc().sections[1], title: 'Uno' })
  })
  it('returns the document itself for the same title, an invalid title or an unknown note', () => {
    const d = doc()
    expect(renameNote(d, 'n1', 'One')).toBe(d)
    expect(renameNote(d, 'n1', '   ')).toBe(d)
    expect(renameNote(d, 'gone', 'X')).toBe(d)
    expect(renameNote(d, 'c', 'X')).toBe(d)
  })
})

describe('deleteNote', () => {
  it('removes the section and unlinks every link to it, in form text and in another note', () => {
    const out = deleteNote(doc(), 'n1')
    expect(out.sections.map((s) => s.id)).toEqual(['c', 'n2'])
    const t1 = out.sections[0].rows[0].blocks[0] as { content: string }
    expect(t1.content).toBe('<p>See <strong>b</strong> and <a data-note="n2">c</a></p>')
    const h1 = out.sections[1].rows[0].blocks[0] as { content: string }
    expect(h1.content).toBe('Back to one')
  })
  it('keeps per-device inline sizes around an unlinked note link', () => {
    const d = doc()
    ;(d.sections[0].rows[0].blocks[0] as { content: string }).content =
      '<span data-size="xl" data-size-tablet="lg" data-size-phone="md"><a data-note="n1">b</a></span>'
    const t1 = deleteNote(d, 'n1').sections[0].rows[0].blocks[0] as { content: string }
    expect(t1.content).toBe('<span data-size="xl" data-size-tablet="lg" data-size-phone="md">b</span>')
  })
  it('leaves untouched blocks as the same objects', () => {
    const d = doc()
    const out = deleteNote(d, 'n2')
    expect(out.sections[0].rows[1]).toBe(d.sections[0].rows[1])
    expect(out.sections[1]).toBe(d.sections[1])
  })
  it('returns the document itself for an unknown note or a non-note section', () => {
    const d = doc()
    expect(deleteNote(d, 'gone')).toBe(d)
    expect(deleteNote(d, 'c')).toBe(d)
  })
})

describe('isValidNoteTitle', () => {
  it('is false for empty, blank and 81 characters', () => {
    expect(isValidNoteTitle('')).toBe(false)
    expect(isValidNoteTitle('   ')).toBe(false)
    expect(isValidNoteTitle('a'.repeat(81))).toBe(false)
  })
  it('is true for 1 and 80 characters, measured trimmed', () => {
    expect(isValidNoteTitle('a')).toBe(true)
    expect(isValidNoteTitle('a'.repeat(80))).toBe(true)
    expect(isValidNoteTitle(`  ${'a'.repeat(80)}  `)).toBe(true)
  })
})
