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
import { describe, it, expect, beforeEach } from 'vitest'
import type { Block, FormDocument } from '@mission/form-schema'
import { useFormDocumentStore } from '@/stores/formDocumentStore'

const store = () => useFormDocumentStore.getState()
const temporal = () => useFormDocumentStore.temporal.getState()

const doc = (): FormDocument => ({
  version: 2,
  sections: [
    {
      id: 'c',
      role: 'content',
      rows: [{ id: 'r1', blocks: [{ id: 't1', type: 'text', content: 'See <a data-note="n1">why</a>' }] }],
    },
    { id: 'n1', role: 'note', title: 'Why', rows: [{ id: 'nr1', blocks: [{ id: 'x', type: 'text', content: 'x' }] }] },
  ],
})

const idsIn = (d: FormDocument, sectionId: string) =>
  d.sections.find((s) => s.id === sectionId)!.rows.flatMap((r) => r.blocks.map((b) => b.id))

beforeEach(() => {
  store().close()
  temporal().clear()
})

describe('formDocumentStore notes', () => {
  it('starts in the form scope; open and close reset the active note', () => {
    expect(store().activeNoteId).toBeNull()
    store().openForNode('node', doc())
    store().setActiveNote('n1')
    expect(store().activeNoteId).toBe('n1')
    store().openForNode('node', doc())
    expect(store().activeNoteId).toBeNull()
    store().setActiveNote('n1')
    store().close()
    expect(store().activeNoteId).toBeNull()
  })

  it('setActiveNote clears the selection and records no undo step', () => {
    store().openForNode('node', doc())
    store().selectBlock('t1')
    store().setActiveNote('n1')
    expect(store().selection).toBeNull()
    expect(temporal().pastStates).toHaveLength(0)
  })

  it("insertBlock('textInput') with a note active changes nothing", () => {
    store().openForNode('node', doc())
    store().setActiveNote('n1')
    const before = store().document
    store().insertBlock('textInput')
    expect(store().document).toBe(before)
    expect(store().isDirty).toBe(false)
    expect(temporal().pastStates).toHaveLength(0)
  })

  it("insertBlockAt('checkbox') with a note active changes nothing", () => {
    store().openForNode('node', doc())
    store().setActiveNote('n1')
    const before = store().document
    store().insertBlockAt('checkbox', { kind: 'new-row', sectionId: 'n1', afterRowId: null })
    expect(store().document).toBe(before)
  })

  it("insertBlock('text') with a note active lands in the note", () => {
    store().openForNode('node', doc())
    store().setActiveNote('n1')
    store().insertBlock('text')
    const sel = store().selection!
    expect(idsIn(store().document, 'n1')).toEqual(['x', sel])
    expect(idsIn(store().document, 'c')).toEqual(['t1'])
    expect(store().document.sections.find((s) => s.id === 'n1')!.role).toBe('note')
  })

  it("insertBlock('text') in the form scope lands in the form", () => {
    store().openForNode('node', doc())
    store().insertBlock('text')
    expect(idsIn(store().document, 'c')).toEqual(['t1', store().selection])
    expect(idsIn(store().document, 'n1')).toEqual(['x'])
  })

  it('addNote returns the new id, is one undo step and does not change the active note', () => {
    store().openForNode('node', doc())
    const id = store().addNote('Safety')
    expect(id).toBeTruthy()
    const added = store().document.sections.find((s) => s.id === id)!
    expect(added).toEqual({ id, role: 'note', title: 'Safety', rows: [] })
    expect(store().activeNoteId).toBeNull()
    expect(store().isDirty).toBe(true)
    expect(temporal().pastStates).toHaveLength(1)
    temporal().undo()
    expect(store().document.sections.some((s) => s.id === id)).toBe(false)
  })

  it('renameNote changes the title in one undo step', () => {
    store().openForNode('node', doc())
    store().renameNote('n1', 'Because')
    expect(store().document.sections[1].title).toBe('Because')
    expect(temporal().pastStates).toHaveLength(1)
  })

  it('undo after deleteNote restores the section and the link in one step', () => {
    store().openForNode('node', doc())
    const before = structuredClone(store().document)
    store().deleteNote('n1')
    expect(store().document.sections.map((s) => s.id)).toEqual(['c'])
    expect((store().document.sections[0].rows[0].blocks[0] as { content: string }).content).toBe('See why')
    expect(temporal().pastStates).toHaveLength(1)
    temporal().undo()
    expect(store().document).toEqual(before)
  })

  it('deleting the active note returns to the form scope', () => {
    store().openForNode('node', doc())
    store().setActiveNote('n1')
    store().deleteNote('n1')
    expect(store().activeNoteId).toBeNull()
  })

  it('an undo that removes the active note returns to the form scope', () => {
    store().openForNode('node', doc())
    const id = store().addNote('Fresh')
    store().setActiveNote(id)
    temporal().undo()
    expect(store().document.sections.some((s) => s.id === id)).toBe(false)
    expect(store().activeNoteId).toBeNull()
  })

  it('paste of a text block with a link to a missing note yields plain text', () => {
    store().openForNode('node', doc())
    useFormDocumentStore.setState({
      clipboard: {
        id: 'clip',
        type: 'text',
        content: 'A <a data-note="elsewhere"><em>b</em></a> and <a data-note="n1">c</a>',
      } as Block,
    })
    store().paste()
    const rows = store().document.sections[0].rows
    const pasted = rows[rows.length - 1].blocks[0] as { content: string }
    expect(pasted.content).toBe('A <em>b</em> and <a data-note="n1">c</a>')
  })

  it('paste inside a note drops every note link', () => {
    store().openForNode('node', doc())
    store().setActiveNote('n1')
    useFormDocumentStore.setState({
      clipboard: { id: 'clip', type: 'header', content: 'H <a data-note="n1">c</a>' } as Block,
    })
    store().paste()
    const note = store().document.sections.find((s) => s.id === 'n1')!
    expect((note.rows[note.rows.length - 1].blocks[0] as { content: string }).content).toBe('H c')
  })

  it('addNote with an invalid title changes nothing and returns an empty id', () => {
    store().openForNode('node', doc())
    const before = store().document
    expect(store().addNote('   ')).toBe('')
    expect(store().addNote('x'.repeat(81))).toBe('')
    expect(store().document).toBe(before)
    expect(store().isDirty).toBe(false)
    expect(temporal().pastStates).toHaveLength(0)
  })

  it('setActiveNote closes a content editor whose block is not in the new scope', () => {
    store().openForNode('node', doc())
    store().openContentEditor('t1')
    store().setActiveNote('n1')
    expect(store().contentEditorBlockId).toBeNull()
    store().openContentEditor('x')
    store().setActiveNote('n1')
    expect(store().contentEditorBlockId).toBe('x')
  })

  it('deleteNote closes a content editor open on a block of that note', () => {
    store().openForNode('node', doc())
    store().setActiveNote('n1')
    store().openContentEditor('x')
    store().deleteNote('n1')
    expect(store().contentEditorBlockId).toBeNull()
  })

  it('an undo that removes the active note also closes its content editor', () => {
    store().openForNode('node', doc())
    const id = store().addNote('Fresh')
    store().setActiveNote(id)
    store().insertBlock('text')
    const blockId = store().selection!
    store().openContentEditor(blockId)
    temporal().undo() // the text block
    temporal().undo() // the note
    expect(store().activeNoteId).toBeNull()
    expect(store().contentEditorBlockId).toBeNull()
  })

  it('paste of a field inside a note changes nothing', () => {
    store().openForNode('node', doc())
    store().setActiveNote('n1')
    useFormDocumentStore.setState({
      clipboard: { id: 'clip', type: 'textInput', label: 'L', fieldName: 'f' } as unknown as Block,
    })
    const before = store().document
    store().paste()
    expect(store().document).toBe(before)
  })
})
