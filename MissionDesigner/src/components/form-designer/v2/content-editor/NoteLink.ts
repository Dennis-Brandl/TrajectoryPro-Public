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
import { Mark, mergeAttributes } from '@tiptap/core'

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    noteLink: {
      /** Link the selection to the note section with this id. */
      setNoteLink: (noteId: string) => ReturnType
      /** Unlink the selection, or the whole note link the caret is in. */
      unsetNoteLink: () => ReturnType
    }
  }
}

/** A link to a note, stored as `<a data-note="<note section id>">` with no href. Its priority is
 *  above Link's (1000) so `a[data-note]` is never read as a web link. It excludes Link (and
 *  itself, so a new note replaces the old one rather than stacking). Not inclusive: typing at its
 *  end does not extend it. */
export const NoteLink = Mark.create({
  name: 'noteLink',
  priority: 1001,
  inclusive: false,
  excludes: 'link noteLink',
  addAttributes() {
    return {
      noteId: {
        default: null,
        parseHTML: (el: HTMLElement) => el.getAttribute('data-note'),
        renderHTML: (attrs: { noteId: string | null }) => (attrs.noteId ? { 'data-note': attrs.noteId } : {}),
      },
    }
  },
  parseHTML() {
    return [{ tag: 'a[data-note]' }]
  },
  renderHTML({ HTMLAttributes }) {
    return ['a', mergeAttributes(HTMLAttributes), 0]
  },
  addCommands() {
    return {
      setNoteLink:
        (noteId) =>
        ({ commands }) =>
          commands.setMark(this.name, { noteId }),
      unsetNoteLink:
        () =>
        ({ commands }) =>
          commands.unsetMark(this.name, { extendEmptyMarkRange: true }),
    }
  },
})
