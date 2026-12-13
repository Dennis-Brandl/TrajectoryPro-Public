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
import { useId, useMemo, useState } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { MoreVertical, Plus } from 'lucide-react'
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Input,
  Label,
  cn,
  treeRowClass,
} from '@mission/ui'
import { findNote, noteLinkCounts, noteSections } from '@mission/form-schema'
import { useFormDocumentStore } from '@/stores/formDocumentStore'
import { isValidNoteTitle } from '@/lib/form-document/note-ops'

const CANCEL_CLS = 'px-4 py-2 text-sm font-medium rounded-md border border-border text-foreground hover:bg-muted'

/** "1 link", "N links", or "Not linked". */
function linkCountText(n: number): string {
  if (n === 0) return 'Not linked'
  return n === 1 ? '1 link' : `${n} links`
}

/**
 * The form's notes (2026-12-12): Form, one row per note (its title, how many links point to it,
 * Rename and Delete), and New note. Picking a row puts that scope on the canvas.
 */
export function NotesPanel() {
  const document = useFormDocumentStore((s) => s.document)
  const activeNoteId = useFormDocumentStore((s) => s.activeNoteId)
  const notes = useMemo(() => noteSections(document), [document])
  const counts = useMemo(() => noteLinkCounts(document), [document])
  const [titleDialog, setTitleDialog] = useState<{ noteId: string | null } | null>(null)
  const [deleting, setDeleting] = useState<string | null>(null)
  const headingId = useId()

  const editedNote = titleDialog?.noteId ? findNote(document, titleDialog.noteId) : undefined
  const deletingNote = deleting ? findNote(document, deleting) : undefined

  const saveTitle = (title: string) => {
    const store = useFormDocumentStore.getState()
    if (titleDialog?.noteId) {
      store.renameNote(titleDialog.noteId, title)
    } else {
      const id = store.addNote(title)
      if (id) store.setActiveNote(id)
    }
    setTitleDialog(null)
  }

  return (
    <section aria-labelledby={headingId} className="flex flex-col min-h-0">
      <div className="flex items-center border-b border-border h-10 shrink-0 px-3 py-2">
        <h2 id={headingId} className="text-xs font-semibold text-foreground uppercase tracking-wide">
          Notes
        </h2>
      </div>
      <div className="min-h-0 overflow-y-auto overflow-x-hidden p-1">
        <button
          type="button"
          aria-pressed={activeNoteId === null}
          onClick={() => useFormDocumentStore.getState().setActiveNote(null)}
          className={cn(
            treeRowClass({ selected: activeNoteId === null }),
            'w-full rounded-md text-left text-foreground',
          )}
        >
          Form
        </button>
        {notes.map((note) => {
          const title = note.title ?? note.id
          const active = activeNoteId === note.id
          return (
            <div
              key={note.id}
              className={cn(treeRowClass({ selected: active }), 'rounded-md pr-0')}
              data-testid={`note-row-${note.id}`}
            >
              <button
                type="button"
                aria-pressed={active}
                onClick={() => useFormDocumentStore.getState().setActiveNote(note.id)}
                title={title}
                className="flex-1 min-w-0 truncate text-left text-foreground"
              >
                {title}
              </button>
              <span className="shrink-0 text-muted-foreground">{linkCountText(counts.get(note.id) ?? 0)}</span>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-5 w-5 p-0 shrink-0"
                    aria-label={`Actions for ${title}`}
                  >
                    <MoreVertical className="h-3 w-3 text-muted-foreground" />
                  </Button>
                </DropdownMenuTrigger>
                {/* z-[110]: one layer above the full-bleed designer modal (z-[100]). */}
                <DropdownMenuContent align="end" className="z-[110]">
                  <DropdownMenuItem onClick={() => setTitleDialog({ noteId: note.id })}>Rename</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setDeleting(note.id)}>Delete</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          )
        })}
        <button
          type="button"
          onClick={() => setTitleDialog({ noteId: null })}
          className={cn(treeRowClass(), 'w-full rounded-md text-left text-foreground')}
        >
          <Plus className="h-3 w-3 text-muted-foreground" aria-hidden />
          New note
        </button>
      </div>
      {titleDialog && (
        <NoteTitleDialog
          heading={titleDialog.noteId ? 'Rename note' : 'New note'}
          initialTitle={editedNote?.title ?? ''}
          onSave={saveTitle}
          onCancel={() => setTitleDialog(null)}
        />
      )}
      {deletingNote && (
        <Dialog.Root open onOpenChange={(o) => !o && setDeleting(null)}>
          <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-[110] bg-black/40" />
            <Dialog.Content
              role="alertdialog"
              aria-describedby={undefined}
              onKeyDown={(e) => e.stopPropagation()}
              className="bg-background fixed left-1/2 top-1/2 z-[110] w-[400px] max-w-[92vw] -translate-x-1/2 -translate-y-1/2 rounded-lg border border-border p-4 shadow-xl"
            >
              <Dialog.Title className="text-sm font-semibold text-foreground">Delete note</Dialog.Title>
              <p className="mt-2 text-sm text-foreground">
                {`Delete note "${deletingNote.title ?? deletingNote.id}"? Links to it become plain text.`}
              </p>
              <div className="mt-4 flex justify-end gap-2.5">
                <button type="button" onClick={() => setDeleting(null)} className={CANCEL_CLS}>
                  Cancel
                </button>
                <Button
                  type="button"
                  variant="destructive"
                  onClick={() => {
                    useFormDocumentStore.getState().deleteNote(deletingNote.id)
                    setDeleting(null)
                  }}
                >
                  Delete
                </Button>
              </div>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      )}
    </section>
  )
}

/** Asks for a note title: one field, Cancel and Save. Save is disabled unless the title is valid
 *  (trimmed, 1–80 characters). Used by New note and Rename here, and by the text toolbar's Note. */
export function NoteTitleDialog({
  heading,
  initialTitle = '',
  saveLabel = 'Save',
  onSave,
  onCancel,
}: {
  heading: string
  initialTitle?: string
  /** The confirming button's text (the text toolbar's New note… says Create). */
  saveLabel?: string
  onSave: (title: string) => void
  onCancel: () => void
}) {
  const [title, setTitle] = useState(initialTitle)
  const fieldId = useId()
  const valid = isValidNoteTitle(title)
  return (
    <Dialog.Root open onOpenChange={(o) => !o && onCancel()}>
      <Dialog.Portal>
        {/* z-[110]: one layer above the full-bleed designer modal (z-[100]). */}
        <Dialog.Overlay className="fixed inset-0 z-[110] bg-black/40" />
        <Dialog.Content
          aria-describedby={undefined}
          onKeyDown={(e) => e.stopPropagation()}
          className="bg-background fixed left-1/2 top-1/2 z-[110] w-[360px] max-w-[92vw] -translate-x-1/2 -translate-y-1/2 rounded-lg border border-border p-4 shadow-xl"
        >
          <Dialog.Title className="text-sm font-semibold text-foreground">{heading}</Dialog.Title>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (valid) onSave(title)
            }}
          >
            <div className="mt-3 flex flex-col gap-1.5">
              <Label htmlFor={fieldId}>Title</Label>
              <Input id={fieldId} autoFocus value={title} onChange={(e) => setTitle(e.target.value)} />
            </div>
            <div className="mt-4 flex justify-end gap-2.5">
              <button type="button" onClick={onCancel} className={CANCEL_CLS}>
                Cancel
              </button>
              <Button type="submit" disabled={!valid}>
                {saveLabel}
              </Button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

/** "Note: <title>" above the canvas and the preview while a note is on the canvas, with Back to form
 *  (the only way back when the palette, and so the Notes list, is collapsed); nothing otherwise. */
export function ActiveNoteBanner() {
  const title = useFormDocumentStore((s) => {
    if (s.activeNoteId === null) return null
    const note = findNote(s.document, s.activeNoteId)
    return note ? (note.title ?? note.id) : null
  })
  if (title === null) return null
  return (
    <div
      className="border-b border-border bg-muted text-foreground text-sm font-medium shrink-0 flex items-center gap-3"
      style={{ padding: '6px 12px' }}
    >
      <span className="min-w-0 truncate">{`Note: ${title}`}</span>
      <button
        type="button"
        onClick={() => useFormDocumentStore.getState().setActiveNote(null)}
        className="ml-auto shrink-0 text-link text-xs font-medium hover:underline"
      >
        Back to form
      </button>
    </div>
  )
}
