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
import { render, screen, fireEvent, within } from '@testing-library/react'
import type { FormDocument } from '@mission/form-schema'
import { useFormDocumentStore } from '@/stores/formDocumentStore'
import { NotesPanel } from '../NotesPanel'

const store = () => useFormDocumentStore.getState()

/** A form whose text links once to the note "Drive coupling". */
const doc = (): FormDocument => ({
  version: 2,
  sections: [
    {
      id: 'c',
      role: 'content',
      rows: [{ id: 'r1', blocks: [{ id: 't1', type: 'text', content: 'Check the <a data-note="n1">coupling</a>.' }] }],
    },
    {
      id: 'n1',
      role: 'note',
      title: 'Drive coupling',
      rows: [{ id: 'nr1', blocks: [{ id: 'x', type: 'text', content: 'Guard bolts.' }] }],
    },
  ],
})

/** Open a Radix DropdownMenu trigger in jsdom (needs pointerDown before click). */
function openMenu(button: HTMLElement) {
  fireEvent.pointerDown(button, { button: 0, ctrlKey: false })
  fireEvent.click(button)
}

const titleField = () => screen.getByLabelText('Title') as HTMLInputElement
const saveButton = () => screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement

beforeEach(() => {
  store().close()
  store().openForNode('node', doc())
})

describe('NotesPanel', () => {
  it('lists each note with how many links point to it', () => {
    render(<NotesPanel />)
    expect(screen.getByRole('heading', { name: 'Notes' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Drive coupling' })).toBeTruthy()
    expect(screen.getByText('1 link')).toBeTruthy()
  })

  it('counts several links and none', () => {
    store().addNote('Spare')
    store().updateBlock('t1', { content: '<a data-note="n1">a</a> <a data-note="n1">b</a>' })
    render(<NotesPanel />)
    expect(screen.getByText('2 links')).toBeTruthy()
    expect(screen.getByText('Not linked')).toBeTruthy()
  })

  it('Form is pressed while the form is on the canvas, a note while it is', () => {
    render(<NotesPanel />)
    const form = screen.getByRole('button', { name: 'Form' })
    const note = screen.getByRole('button', { name: 'Drive coupling' })
    expect(form.getAttribute('aria-pressed')).toBe('true')
    expect(note.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(note)
    expect(store().activeNoteId).toBe('n1')
    expect(form.getAttribute('aria-pressed')).toBe('false')
    expect(note.getAttribute('aria-pressed')).toBe('true')
  })

  it('clicking Form returns to the form', () => {
    store().setActiveNote('n1')
    render(<NotesPanel />)
    fireEvent.click(screen.getByRole('button', { name: 'Form' }))
    expect(store().activeNoteId).toBeNull()
  })

  it('New note + title + Save adds a note and makes it active', () => {
    render(<NotesPanel />)
    fireEvent.click(screen.getByRole('button', { name: 'New note' }))
    fireEvent.change(titleField(), { target: { value: 'Guard' } })
    fireEvent.click(saveButton())
    const notes = store().document.sections.filter((s) => s.role === 'note')
    expect(notes.map((n) => n.title)).toEqual(['Drive coupling', 'Guard'])
    expect(store().activeNoteId).toBe(notes[1].id)
    expect(screen.queryByLabelText('Title')).toBeNull()
    expect(screen.getByRole('button', { name: 'Guard' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('Save is disabled for an empty or blank title', () => {
    render(<NotesPanel />)
    fireEvent.click(screen.getByRole('button', { name: 'New note' }))
    expect(saveButton().disabled).toBe(true)
    fireEvent.change(titleField(), { target: { value: '   ' } })
    expect(saveButton().disabled).toBe(true)
    fireEvent.change(titleField(), { target: { value: 'x'.repeat(81) } })
    expect(saveButton().disabled).toBe(true)
    fireEvent.change(titleField(), { target: { value: 'Ok' } })
    expect(saveButton().disabled).toBe(false)
  })

  it('Cancel adds nothing', () => {
    render(<NotesPanel />)
    fireEvent.click(screen.getByRole('button', { name: 'New note' }))
    fireEvent.change(titleField(), { target: { value: 'Guard' } })
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(store().document.sections.filter((s) => s.role === 'note')).toHaveLength(1)
  })

  it('Rename changes the title', () => {
    render(<NotesPanel />)
    openMenu(screen.getByRole('button', { name: 'Actions for Drive coupling' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rename' }))
    expect(titleField().value).toBe('Drive coupling')
    fireEvent.change(titleField(), { target: { value: 'Coupling guard' } })
    fireEvent.click(saveButton())
    expect(store().document.sections.find((s) => s.id === 'n1')!.title).toBe('Coupling guard')
    expect(screen.getByRole('button', { name: 'Coupling guard' })).toBeTruthy()
  })

  it('Delete asks first, then removes the note and leaves its link as plain text', () => {
    render(<NotesPanel />)
    openMenu(screen.getByRole('button', { name: 'Actions for Drive coupling' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }))
    const confirm = screen.getByRole('alertdialog')
    expect(within(confirm).getByText('Delete note "Drive coupling"? Links to it become plain text.')).toBeTruthy()
    fireEvent.click(within(confirm).getByRole('button', { name: 'Delete' }))
    expect(store().document.sections.map((s) => s.id)).toEqual(['c'])
    const text = store().document.sections[0].rows[0].blocks[0] as { content: string }
    expect(text.content).toBe('Check the coupling.')
    expect(screen.queryByRole('button', { name: 'Drive coupling' })).toBeNull()
  })

  it('Cancel on the delete question keeps the note', () => {
    render(<NotesPanel />)
    openMenu(screen.getByRole('button', { name: 'Actions for Drive coupling' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }))
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cancel' }))
    expect(store().document.sections.map((s) => s.id)).toEqual(['c', 'n1'])
  })
})
