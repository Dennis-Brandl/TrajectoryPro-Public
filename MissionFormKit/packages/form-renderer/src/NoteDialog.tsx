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
import { useId, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type SyntheticEvent } from 'react'
import type { BreakpointKey, Row, Section } from '@mission/form-schema'
import { NOTE_BLOCK_TYPES, resolveSectionRows } from '@mission/form-schema'
import { FormRendererContext, NO_NOTE_IDS, useFormRenderer, type FormRendererContextValue } from './context'
import { RowView } from './RowView'

const NOTE_TYPES: ReadonlySet<string> = new Set(NOTE_BLOCK_TYPES)

/** Below this body width a note draws its phone rows; at or above it, its tablet rows. */
const NOTE_PHONE_MAX = 600

/** A popup is never desktop-wide, so a note only ever uses its tablet or phone rows. */
function noteBreakpoint(width: number): BreakpointKey {
  return width < NOTE_PHONE_MAX ? 'phone' : 'tablet'
}

const noTimer = () => {}
const noEvent = () => {}

/**
 * One note, drawn in a modal `<dialog>`. Closes on its ✕ button, on `cancel` (Escape, Android
 * Back) and on a click on the backdrop (pressed and released there); the caller unmounts it in `onClose`. It raises no form
 * event, and links inside a note are plain text.
 *
 * `bp` is the form's screen type, used only until the body has been measured: the note's rows
 * follow the popup's own width (phone under 600px, tablet otherwise), never the desktop rows.
 */
export function NoteDialog({ note, bp, onClose }: { note: Section; bp: BreakpointKey; onClose: () => void }) {
  const parent = useFormRenderer()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const [noteBp, setNoteBp] = useState<BreakpointKey>(bp === 'phone' ? 'phone' : 'tablet')

  useLayoutEffect(() => {
    const dialog = dialogRef.current
    if (!dialog || dialog.open) return
    // jsdom has no showModal: fall back to the open attribute so the dialog is still drawn.
    if (typeof dialog.showModal === 'function') dialog.showModal()
    else dialog.setAttribute('open', '')
  }, [])

  useLayoutEffect(() => {
    const body = bodyRef.current
    if (!body) return
    const apply = (width: number) => {
      if (width > 0) setNoteBp(noteBreakpoint(width))
    }
    apply(body.getBoundingClientRect().width)
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) apply(entry.contentRect.width)
    })
    ro.observe(body)
    return () => ro.disconnect()
  }, [])

  // No note links inside a note, and nothing inside a note may raise a form event.
  const contextValue = useMemo<FormRendererContextValue>(
    () => ({ ...parent, mode: 'run', noteIds: NO_NOTE_IDS, emit: noEvent }),
    [parent],
  )

  const rows = useMemo(
    () =>
      resolveSectionRows(note, noteBp)
        .map((row): Row => ({ ...row, blocks: row.blocks.filter((b) => NOTE_TYPES.has(b.type)) }))
        .filter((row) => row.blocks.length > 0),
    [note, noteBp],
  )

  const close = () => {
    const dialog = dialogRef.current
    // Leave the top layer first, so the caller can move focus back to the link.
    if (dialog?.open && typeof dialog.close === 'function') dialog.close()
    onClose()
  }

  const onCancel = (event: SyntheticEvent<HTMLDialogElement>) => {
    event.preventDefault()
    close()
  }

  // Where the last press began. A text selection that starts inside the note and is released
  // over the backdrop clicks the dialog itself; it must not close the note.
  const pressTarget = useRef<EventTarget | null>(null)
  const onPress = (event: SyntheticEvent<HTMLDialogElement>) => {
    pressTarget.current = event.target
  }

  const onClick = (event: MouseEvent<HTMLDialogElement>) => {
    const pressed = pressTarget.current
    pressTarget.current = null
    // The bar and body fill the dialog, so a click on the dialog itself is a backdrop click, unless
    // the press began inside it. A click with no recorded press (scripted) counts as a backdrop click.
    if (event.target === event.currentTarget && (pressed === null || pressed === event.currentTarget)) close()
  }

  return (
    <dialog
      ref={dialogRef}
      className="tfk-note"
      aria-labelledby={titleId}
      data-note-id={note.id}
      data-rows-breakpoint={noteBp}
      onCancel={onCancel}
      onPointerDown={onPress}
      onMouseDown={onPress}
      onClick={onClick}
    >
      <header className="tfk-note-bar">
        <h2 id={titleId} className="tfk-note-title">
          {note.title}
        </h2>
        <button type="button" className="tfk-note-close" aria-label="Close note" onClick={close}>
          ✕
        </button>
      </header>
      <div ref={bodyRef} className="tfk-note-body">
        <FormRendererContext.Provider value={contextValue}>
          {rows.map((row) => (
            <RowView key={row.id} row={row} onTimerSettle={noTimer} />
          ))}
        </FormRendererContext.Provider>
      </div>
    </dialog>
  )
}
