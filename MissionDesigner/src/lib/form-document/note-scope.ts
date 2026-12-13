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
import { findNote, type FormDocument, type Section } from '@mission/form-schema'

/**
 * Note scope (2026-12-12). The form canvas edits either the form without its notes, or one note
 * alone, shown as a one-section form. Every structural op then works unchanged on the scoped
 * document, and `applyScopedEdit` writes the result back into the real document.
 *
 * A note id that names no note falls back to the form scope (the store resets such an id).
 */

/** What the canvas edits. noteId null: the form without its notes. Otherwise: that note alone, as one content section. */
export function scopeDocument(doc: FormDocument, noteId: string | null): FormDocument {
  const note = noteId === null ? undefined : findNote(doc, noteId)
  if (!note) {
    if (!doc.sections.some((s) => s.role === 'note')) return doc
    return { ...doc, sections: doc.sections.filter((s) => s.role !== 'note') }
  }
  const section: Section = { id: note.id, role: 'content', rows: note.rows }
  if (note.rowsAt !== undefined) section.rowsAt = note.rowsAt
  return { ...doc, sections: [section] }
}

/** Run `edit` on the scoped document and write the result back. A no-op edit returns `doc` itself. */
export function applyScopedEdit(
  doc: FormDocument,
  noteId: string | null,
  edit: (scoped: FormDocument) => FormDocument,
): FormDocument {
  const scoped = scopeDocument(doc, noteId)
  const next = edit(scoped)
  if (next === scoped) return doc
  const note = noteId === null ? undefined : findNote(doc, noteId)

  if (!note) {
    // Form scope: the edited sections, then the notes exactly as they were.
    if (scoped === doc) return next
    return { ...next, sections: [...next.sections, ...doc.sections.filter((s) => s.role === 'note')] }
  }

  // Note scope: only the note's rows and arrangements come back; any other section the edit added
  // (a bottom bar) is dropped, since a note holds no footer.
  const edited = next.sections.find((s) => s.id === note.id)
  const { rowsAt: _old, ...rest } = note
  const written: Section = { ...rest, rows: edited?.rows ?? [] }
  if (edited?.rowsAt !== undefined) written.rowsAt = edited.rowsAt
  return { ...doc, sections: doc.sections.map((s) => (s === note ? written : s)) }
}
