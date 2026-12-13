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
import { render, screen, fireEvent, act } from '@testing-library/react'
import type { FormDocument } from '@mission/form-schema'
import { useFormDocumentStore } from '@/stores/formDocumentStore'
import { emptyDocument } from '@/lib/form-document/document-ops'
import FormDocumentDesignerModal from '../FormDocumentDesignerModal'

describe('FormDocumentDesignerModal — Edit⇄Preview toggle', () => {
  beforeEach(() => {
    useFormDocumentStore.getState().openForNode('n1', emptyDocument())
  })

  it('starts in Edit with the palette + inspector visible', () => {
    render(<FormDocumentDesignerModal />)
    expect(screen.getByTestId('bp-frame')).toBeTruthy()
    expect(screen.getByTestId('inspector-slot')).toBeTruthy()
    expect(document.querySelector('[data-palette-drag]')).toBeTruthy()
  })

  it('Preview hides palette + inspector and shows the run preview; Edit restores', () => {
    render(<FormDocumentDesignerModal />)

    fireEvent.click(screen.getByRole('button', { name: 'Preview' }))
    expect(useFormDocumentStore.getState().previewMode).toBe('preview')
    expect(screen.getByTestId('preview-frame')).toBeTruthy()
    expect(screen.queryByTestId('inspector-slot')).toBeNull()
    expect(document.querySelector('[data-palette-drag]')).toBeNull()
    expect((screen.getByRole('button', { name: 'Undo' }) as HTMLButtonElement).disabled).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    expect(useFormDocumentStore.getState().previewMode).toBe('edit')
    expect(screen.getByTestId('bp-frame')).toBeTruthy()
    expect(screen.queryByTestId('preview-frame')).toBeNull()
  })

  it('authoring keys are inert in preview (guards the no-mutation boundary)', () => {
    render(<FormDocumentDesignerModal />)
    // Insert a block (this also selects it), then enter Preview WITHOUT clearing the selection.
    useFormDocumentStore.getState().insertBlock('text')
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }))
    expect(useFormDocumentStore.getState().selection).not.toBeNull() // selection survives into preview
    const before = useFormDocumentStore.getState().document
    // Delete must be a no-op in preview — the handleKeyDown guard returns early.
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Delete' })
    expect(useFormDocumentStore.getState().document).toBe(before) // referentially unchanged → not mutated
  })
})

describe('FormDocumentDesignerModal — Escape on an open note in Preview (D1)', () => {
  const withNote: FormDocument = {
    version: 2,
    sections: [
      {
        id: 's1',
        role: 'content',
        rows: [
          {
            id: 'r1',
            blocks: [{ id: 't1', type: 'text', content: 'Inspect the <a data-note="n1">coupling</a> now.' }],
          },
        ],
      },
      {
        id: 'n1',
        role: 'note',
        title: 'Drive coupling',
        rows: [{ id: 'nr1', blocks: [{ id: 'nt1', type: 'text', content: 'Check the guard bolts.' }] }],
      },
    ],
  }

  beforeEach(() => {
    useFormDocumentStore.getState().openForNode('n1', emptyDocument())
  })

  function openNoteInPreview() {
    render(<FormDocumentDesignerModal />)
    // The modal seeds its own document on open; put the one with a note in afterwards.
    act(() => useFormDocumentStore.getState().openForNode('n1', withNote))
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }))
    const link = screen.getByTestId('preview-frame').querySelector<HTMLElement>('a.tfk-note-link')!
    fireEvent.click(link)
    expect(document.querySelector('dialog.tfk-note[open]')).not.toBeNull()
    return link
  }

  it('closes the note only: the designer stays open and nothing is cancelled', () => {
    const link = openNoteInPreview()
    fireEvent.keyDown(document.querySelector('dialog.tfk-note')!, { key: 'Escape' })
    expect(document.querySelector('dialog.tfk-note')).toBeNull()
    expect(useFormDocumentStore.getState().openNodeId).toBe('n1')
    expect(useFormDocumentStore.getState().document).toBe(withNote)
    expect(screen.getByRole('dialog', { name: 'Form Designer' })).toBeTruthy()
    expect(document.activeElement).toBe(link)
  })

  it('a second Escape, with no note open, still cancels the designer', () => {
    openNoteInPreview()
    fireEvent.keyDown(document.querySelector('dialog.tfk-note')!, { key: 'Escape' })
    fireEvent.keyDown(screen.getByTestId('preview-frame'), { key: 'Escape' })
    expect(useFormDocumentStore.getState().openNodeId).toBeNull()
  })
})
