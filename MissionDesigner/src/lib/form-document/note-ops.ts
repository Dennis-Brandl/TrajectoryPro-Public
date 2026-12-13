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
import { findNote, rewriteNoteLinks, type FormDocument } from '@mission/form-schema'

/** A note title's limit, as the form-document schema states it. */
export const NOTE_TITLE_MAX = 80

/** Trimmed, 1–80 characters. */
export function isValidNoteTitle(title: string): boolean {
  const t = title.trim()
  return t.length >= 1 && t.length <= NOTE_TITLE_MAX
}

/** Append an empty note with this title (stored trimmed). The caller checks the title first. */
export function addNote(
  doc: FormDocument,
  title: string,
  newId: () => string,
): { document: FormDocument; noteId: string } {
  const noteId = newId()
  return {
    document: { ...doc, sections: [...doc.sections, { id: noteId, role: 'note', title: title.trim(), rows: [] }] },
    noteId,
  }
}

/** New title for a note. Returns `doc` itself for an unknown note, an invalid title or the same title. */
export function renameNote(doc: FormDocument, noteId: string, title: string): FormDocument {
  const note = findNote(doc, noteId)
  const t = title.trim()
  if (!note || !isValidNoteTitle(t) || note.title === t) return doc
  return { ...doc, sections: doc.sections.map((s) => (s === note ? { ...s, title: t } : s)) }
}

/** Removes the section and unlinks every note link to it, in every text and header block. */
export function deleteNote(doc: FormDocument, noteId: string): FormDocument {
  const note = findNote(doc, noteId)
  if (!note) return doc
  const unlink = (id: string) => (id === noteId ? null : id)
  const sections = doc.sections
    .filter((s) => s !== note)
    .map((s) => {
      let sectionChanged = false
      const rows = s.rows.map((row) => {
        let rowChanged = false
        const blocks = row.blocks.map((b) => {
          if (b.type !== 'text' && b.type !== 'header') return b
          const content = rewriteNoteLinks(b.content, unlink)
          if (content === b.content) return b
          rowChanged = true
          return { ...b, content }
        })
        if (!rowChanged) return row
        sectionChanged = true
        return { ...row, blocks }
      })
      return sectionChanged ? { ...s, rows } : s
    })
  return { ...doc, sections }
}
