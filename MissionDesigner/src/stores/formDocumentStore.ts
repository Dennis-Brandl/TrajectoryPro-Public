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
import { create } from 'zustand'
import { temporal } from 'zundo'
import { NOTE_BLOCK_TYPES, findNote, noteSections, rewriteNoteLinks } from '@mission/form-schema'
import type { Block, FormDocument } from '@mission/form-schema'
import type { BreakpointKey } from '@mission/form-schema'
import type { ActionLabelDraft } from '@/lib/form-document/action-labels'
import {
  emptyDocument,
  updateBlockInDocument,
  deleteBlockFromDocument,
  insertBlockIntoDocument,
  duplicateBlockInDocument,
  findBlock,
} from '@/lib/form-document/document-ops'
import {
  createDefaultBlock,
  cloneBlockWithFreshIdentity,
  type PaletteBlockType,
} from '@/lib/form-document/create-block'
import {
  moveBlock as moveBlockOp,
  moveRow as moveRowOp,
  insertBlockAt as insertBlockAtOp,
  type MoveTarget,
  type RowTarget,
} from '@/lib/form-document/structural-ops'
import { generateOID, WORKER_INTERNAL } from '@/lib/snowflake'
import { resizeSpan as resizeSpanOp } from '@/lib/form-document/span-resize'
import { arrangeColumns as arrangeColumnsOp, ownRowTarget, rowAboveTarget } from '@/lib/form-document/column-ops'
import {
  applyScreenEdit,
  projectForScreen,
  resetScreenRows as resetScreenRowsOp,
} from '@/lib/form-document/screen-rows'
import { applyScopedEdit, scopeDocument } from '@/lib/form-document/note-scope'
import {
  addNote as addNoteOp,
  deleteNote as deleteNoteOp,
  isValidNoteTitle,
  renameNote as renameNoteOp,
} from '@/lib/form-document/note-ops'

const newOid = () => generateOID(WORKER_INTERNAL)

type ScopeState = Pick<FormDocumentState, 'document' | 'activeBreakpoint' | 'activeNoteId'>

/** Run a structural edit on the rows of the tab being edited, in the note scope being edited
 *  (the form without its notes, or one note alone — see note-scope / screen-rows.applyScreenEdit). */
function onScreen(s: ScopeState, edit: (view: FormDocument) => FormDocument): FormDocument {
  return applyScopedEdit(s.document, s.activeNoteId, (scoped) =>
    applyScreenEdit(scoped, s.activeBreakpoint, edit, newOid),
  )
}

/** The document as the tab being edited shows it (that scope; that screen's rows; no `rowsAt`). */
function screenDocument(s: ScopeState): FormDocument {
  return projectForScreen(scopeDocument(s.document, s.activeNoteId), s.activeBreakpoint)
}

/** The content editor's block id, or null when that block is not in the scope the canvas edits. */
function editorInScope(document: FormDocument, noteId: string | null, editorId: string | null): string | null {
  if (editorId === null) return null
  return findBlock(scopeDocument(document, noteId), editorId) ? editorId : null
}

/** A note holds only text, header, image and divider blocks. */
function allowedInScope(activeNoteId: string | null, type: Block['type']): boolean {
  return activeNoteId === null || (NOTE_BLOCK_TYPES as readonly string[]).includes(type)
}

export type PreviewMode = 'edit' | 'preview'

interface FormDocumentState {
  openNodeId: string | null
  document: FormDocument
  selection: string | null
  activeBreakpoint: BreakpointKey
  isDirty: boolean
  clipboard: Block | null
  previewMode: PreviewMode
  // Host-chrome action-button labels, buffered for the modal's Save/Cancel transaction.
  actionDraft: ActionLabelDraft | null
  actionDirty: boolean
  // Which text/header block the WYSIWYG content editor dialog is open for (null = closed).
  contentEditorBlockId: string | null
  /** The note the canvas edits (null = the form). UI state: not part of undo history. */
  activeNoteId: string | null
  openForNode: (nodeId: string, document: FormDocument) => void
  close: () => void
  selectBlock: (blockId: string | null) => void
  updateBlock: (blockId: string, patch: Partial<Block>) => void
  deleteBlock: (blockId: string) => void
  insertBlock: (type: PaletteBlockType) => void
  moveBlock: (blockId: string, target: MoveTarget) => void
  /** Column commands (right-click menu + Inspector): no-ops when they would change nothing. */
  moveIntoRowAbove: (blockId: string) => void
  moveToOwnRow: (blockId: string) => void
  arrangeColumns: (blockId: string, columns: number) => void
  resizeSpan: (leftId: string, rightId: string, deltaCols: number) => void
  moveRow: (rowId: string, target: RowTarget) => void
  insertBlockAt: (type: PaletteBlockType, target: MoveTarget) => void
  duplicateBlock: (blockId: string) => void
  copy: (blockId: string) => void
  cut: (blockId: string) => void
  paste: () => void
  /** Tablet/Phone tab: drop that screen's own rows so it shows the rows it inherits (one undo step). */
  resetScreenRows: () => void
  setActiveBreakpoint: (bp: BreakpointKey) => void
  setDocument: (document: FormDocument) => void
  setPreviewMode: (mode: PreviewMode) => void
  seedActions: (draft: ActionLabelDraft | null) => void
  updateActionDraft: (draft: ActionLabelDraft) => void
  openContentEditor: (blockId: string) => void
  closeContentEditor: () => void
  /** Edit one note on the canvas (null = the form). Also clears the selection. */
  setActiveNote: (noteId: string | null) => void
  /** Append an empty note; returns its id. One undo step; does NOT change activeNoteId.
   *  An invalid title (see isValidNoteTitle) changes nothing and returns ''. */
  addNote: (title: string) => string
  renameNote: (noteId: string, title: string) => void
  /** Remove a note and unlink every link to it (one undo step). If it was active, back to the form. */
  deleteNote: (noteId: string) => void
}

export const useFormDocumentStore = create<FormDocumentState>()(
  temporal(
    (set, get) => ({
      openNodeId: null,
      document: emptyDocument(),
      selection: null,
      activeBreakpoint: 'base',
      isDirty: false,
      clipboard: null,
      previewMode: 'edit',
      actionDraft: null,
      actionDirty: false,
      contentEditorBlockId: null,
      activeNoteId: null,

      openForNode: (nodeId, document) => {
        set({
          openNodeId: nodeId,
          document,
          selection: null,
          activeBreakpoint: 'base',
          isDirty: false,
          previewMode: 'edit',
          actionDraft: null,
          actionDirty: false,
          contentEditorBlockId: null,
          activeNoteId: null,
        })
        useFormDocumentStore.temporal.getState().clear()
      },
      close: () =>
        set({
          openNodeId: null,
          document: emptyDocument(),
          selection: null,
          activeBreakpoint: 'base',
          isDirty: false,
          previewMode: 'edit',
          actionDraft: null,
          actionDirty: false,
          contentEditorBlockId: null,
          activeNoteId: null,
        }),
      selectBlock: (blockId) => set({ selection: blockId }),
      updateBlock: (blockId, patch) =>
        set({ document: updateBlockInDocument(get().document, blockId, patch), isDirty: true }),
      deleteBlock: (blockId) =>
        set((s) => {
          const document = onScreen(s, (view) => deleteBlockFromDocument(view, blockId))
          if (document === s.document) return s
          return { document, selection: s.selection === blockId ? null : s.selection, isDirty: true }
        }),
      insertBlock: (type) => {
        if (!allowedInScope(get().activeNoteId, type)) return
        const block = createDefaultBlock(type)
        set((s) => ({
          document: onScreen(s, (view) => insertBlockIntoDocument(view, block)),
          selection: block.id,
          isDirty: true,
        }))
      },
      moveBlock: (blockId, target) =>
        set((s) => {
          const document = onScreen(s, (view) => moveBlockOp(view, blockId, target, s.activeBreakpoint))
          if (document === s.document) return s // no-op: no new reference, no undo entry
          return { document, selection: blockId, isDirty: true }
        }),
      // Targets are found in the rows of the tab being edited (Desktop, Tablet or Phone).
      moveIntoRowAbove: (blockId) => {
        const target = rowAboveTarget(screenDocument(get()), blockId)
        if (target) get().moveBlock(blockId, target)
      },
      moveToOwnRow: (blockId) => {
        const target = ownRowTarget(screenDocument(get()), blockId)
        if (target) get().moveBlock(blockId, target)
      },
      arrangeColumns: (blockId, columns) =>
        set((s) => {
          const document = onScreen(s, (view) => arrangeColumnsOp(view, blockId, columns, s.activeBreakpoint))
          return document === s.document ? s : { document, selection: blockId, isDirty: true }
        }),
      resizeSpan: (leftId, rightId, deltaCols) =>
        set((s) => {
          const document = onScreen(s, (view) => resizeSpanOp(view, leftId, rightId, deltaCols, s.activeBreakpoint))
          return document === s.document ? s : { document, isDirty: true }
        }),
      moveRow: (rowId, target) =>
        set((s) => {
          const document = onScreen(s, (view) => moveRowOp(view, rowId, target))
          if (document === s.document) return s
          return { document, isDirty: true }
        }),
      insertBlockAt: (type, target) => {
        if (!allowedInScope(get().activeNoteId, type)) return
        const block = createDefaultBlock(type)
        set((s) => ({
          document: onScreen(s, (view) => insertBlockAtOp(view, block, target, s.activeBreakpoint)),
          selection: block.id,
          isDirty: true,
        }))
      },
      duplicateBlock: (blockId) =>
        set((s) => {
          let newId = blockId
          const document = onScreen(s, (view) => {
            const r = duplicateBlockInDocument(view, blockId)
            newId = r.newId
            return r.document
          })
          return { document, selection: newId, isDirty: true }
        }),
      copy: (blockId) => {
        const b = findBlock(get().document, blockId)
        if (b) set({ clipboard: structuredClone(b) })
      },
      cut: (blockId) =>
        set((s) => {
          const b = findBlock(s.document, blockId)
          if (!b) return s
          return {
            clipboard: structuredClone(b),
            document: onScreen(s, (view) => deleteBlockFromDocument(view, blockId)),
            selection: s.selection === blockId ? null : s.selection,
            isDirty: true,
          }
        }),
      paste: () =>
        set((s) => {
          if (!s.clipboard || !allowedInScope(s.activeNoteId, s.clipboard.type)) return s
          const block = cloneBlockWithFreshIdentity(s.clipboard)
          if (block.type === 'text' || block.type === 'header') {
            // Links survive only in the form scope, and only to notes this form has.
            const noteIds = new Set(noteSections(s.document).map((n) => n.id))
            block.content = rewriteNoteLinks(block.content, (id) =>
              s.activeNoteId === null && noteIds.has(id) ? id : null,
            )
          }
          return {
            document: onScreen(s, (view) => insertBlockIntoDocument(view, block)),
            selection: block.id,
            isDirty: true,
          }
        }),
      resetScreenRows: () =>
        set((s) => {
          const bp = s.activeBreakpoint
          if (bp === 'base') return s
          const document = applyScopedEdit(s.document, s.activeNoteId, (scoped) => resetScreenRowsOp(scoped, bp))
          return document === s.document ? s : { document, isDirty: true }
        }),
      setActiveBreakpoint: (bp) => set({ activeBreakpoint: bp }),
      setDocument: (document) => set({ document, isDirty: true }),
      setPreviewMode: (previewMode) => set({ previewMode }),
      seedActions: (draft) => set({ actionDraft: draft, actionDirty: false }),
      updateActionDraft: (draft) => set({ actionDraft: draft, actionDirty: true }),
      openContentEditor: (blockId) => set({ contentEditorBlockId: blockId }),
      closeContentEditor: () => set({ contentEditorBlockId: null }),
      setActiveNote: (noteId) =>
        set((s) => ({
          activeNoteId: noteId,
          selection: null,
          contentEditorBlockId: editorInScope(s.document, noteId, s.contentEditorBlockId),
        })),
      addNote: (title) => {
        if (!isValidNoteTitle(title)) return ''
        const { document, noteId } = addNoteOp(get().document, title, newOid)
        set({ document, isDirty: true })
        return noteId
      },
      renameNote: (noteId, title) =>
        set((s) => {
          const document = renameNoteOp(s.document, noteId, title)
          return document === s.document ? s : { document, isDirty: true }
        }),
      deleteNote: (noteId) =>
        set((s) => {
          const document = deleteNoteOp(s.document, noteId)
          if (document === s.document) return s
          const wasActive = s.activeNoteId === noteId
          const activeNoteId = wasActive ? null : s.activeNoteId
          return {
            document,
            isDirty: true,
            activeNoteId,
            selection: wasActive ? null : s.selection,
            contentEditorBlockId: editorInScope(document, activeNoteId, s.contentEditorBlockId),
          }
        }),
    }),
    {
      limit: 100,
      // Only the document is undoable; UI/ephemeral state (selection, breakpoint, dirty, openNodeId, clipboard) is not.
      partialize: (state) => ({ document: state.document }),
      // Record an undo entry only when the document reference actually changes — otherwise
      // selectBlock / setActiveBreakpoint / copy / no-op cut+paste push phantom entries that
      // light up the Undo button and add dead Ctrl+Z presses. All real mutations mint a new
      // document reference; all phantom sources leave it referentially identical.
      equality: (a, b) => a.document === b.document,
    },
  ),
)

// activeNoteId is UI state outside undo history, so an undo/redo (or any document swap) can take
// away the note being edited: fall back to the form (and close a content editor left on a block
// of that note). The document is unchanged, so zundo's equality records no entry for this set.
useFormDocumentStore.subscribe((state) => {
  if (state.activeNoteId !== null && !findNote(state.document, state.activeNoteId)) {
    useFormDocumentStore.setState({
      activeNoteId: null,
      selection: null,
      contentEditorBlockId: editorInScope(state.document, null, state.contentEditorBlockId),
    })
  }
})
