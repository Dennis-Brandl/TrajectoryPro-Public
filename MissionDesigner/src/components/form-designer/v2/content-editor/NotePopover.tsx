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
import type { Editor } from '@tiptap/core'
import { Button, cn, treeRowClass } from '@mission/ui'
import type { Section } from '@mission/form-schema'
import { useFormDocumentStore } from '@/stores/formDocumentStore'
import { NoteTitleDialog } from '../NotesPanel'

/**
 * The content editor's Note panel: this form's notes by title (picking one links the selection
 * to it), New note… (asks for a title, creates the note as its own undo step, links the
 * selection to it), and, with the caret in a note link, Edit note and Remove link.
 */
export function NotePopover({
  editor,
  notes,
  onEditNote,
  onClose,
}: {
  editor: Editor
  notes: Section[]
  /** Saves the dialog's content and puts this note on the canvas. */
  onEditNote: (noteId: string) => void
  onClose: () => void
}) {
  const [asking, setAsking] = useState(false)
  const currentNoteId = editor.isActive('noteLink')
    ? ((editor.getAttributes('noteLink').noteId as string | null) ?? null)
    : null

  const link = (noteId: string) => {
    editor.chain().focus().extendMarkRange('noteLink').setNoteLink(noteId).run()
    onClose()
  }

  const create = (title: string) => {
    const id = useFormDocumentStore.getState().addNote(title)
    setAsking(false)
    if (id) link(id)
  }

  return (
    <div
      className="border border-border bg-background rounded-md"
      style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: 8, margin: '0 16px 8px' }}
    >
      {notes.length === 0 && <p className="text-muted-foreground text-xs">This form has no notes yet.</p>}
      {notes.map((note) => (
        <button
          key={note.id}
          type="button"
          aria-pressed={currentNoteId === note.id}
          onClick={() => link(note.id)}
          className={cn(
            treeRowClass({ selected: currentNoteId === note.id }),
            'w-full rounded-md text-left text-foreground',
          )}
        >
          {note.title ?? note.id}
        </button>
      ))}
      <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
        <Button type="button" variant="outline" onClick={() => setAsking(true)}>
          New note…
        </Button>
        {currentNoteId !== null && (
          <>
            <Button type="button" variant="outline" onClick={() => onEditNote(currentNoteId)}>
              Edit note
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                editor.chain().focus().unsetNoteLink().run()
                onClose()
              }}
            >
              Remove link
            </Button>
          </>
        )}
      </div>
      {asking && (
        <NoteTitleDialog heading="New note" saveLabel="Create" onSave={create} onCancel={() => setAsking(false)} />
      )}
    </div>
  )
}
