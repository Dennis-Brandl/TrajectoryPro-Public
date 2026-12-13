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
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { Button } from '@mission/ui'
import { useEditor, EditorContent } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { Link } from '@tiptap/extension-link'
import { TextStyle, Color } from '@tiptap/extension-text-style'
import {
  Bold,
  Italic,
  Underline,
  Strikethrough,
  List,
  ListOrdered,
  Link as LinkIcon,
  StickyNote,
  RemoveFormatting,
  AlignLeft,
  AlignCenter,
  AlignRight,
} from 'lucide-react'
import { INLINE_SIZES, noteSections, resolveInlineSize, resolveSize, rewriteNoteLinks } from '@mission/form-schema'
import type { Block, BreakpointKey, SizeAt, TypeToken } from '@mission/form-schema'
import '@mission/form-tokens/css/light'
import '@mission/form-renderer/controls.css'
import { useFormDocumentStore } from '@/stores/formDocumentStore'
import { useFlowStore } from '@/stores/flowStore'
import { findBlock } from '@/lib/form-document/document-ops'
import { tokensToSpans, spansToTokens } from '@/lib/form-document/param-tokens'
import { FORM_LINK_COLOR } from '@/lib/form-document/link-color'
import { ColorPickerField } from '../inspector/shared/ColorPickerField'
import { DeviceSizeField } from '../inspector/shared/DeviceSizeField'
import { ParamToken } from './ParamToken'
import { InlineSize, INLINE_SIZE_MARK_ATTR, type InlineSizeAttrs } from './InlineSize'
import { NoteLink } from './NoteLink'
import { LinkPopover } from './LinkPopover'
import { NotePopover } from './NotePopover'
import type { StepNodeData } from '@/types/nodes'

/** Only http, https and mailto addresses, or one that starts with a {{Name}} token (checked again
 *  after substitution at display time), are links. Anything else (ftp:, tel:, a relative path)
 *  is not read as a link, so its text is kept and no href is stored. */
const isStoredLinkAddress = (url: string) => {
  const u = String(url)
  return u.startsWith('{{') || /^(https?|mailto):/i.test(u)
}

/** An attribute the web link must never read from HTML nor write: the renderer adds its own
 *  target/rel, so a link copied from the canvas or Preview and pasted here stays plain. */
const neverStored = { default: null, parseHTML: () => null, renderHTML: () => ({}) }

/** StarterKit's Link declares target/rel/class with no parseHTML, so the HTMLAttributes option
 *  only changes their defaults; an existing or pasted target would still be stored. This Link
 *  keeps href only: target, rel, class and title are dropped. */
const StoredLink = Link.extend({
  addAttributes() {
    return { ...this.parent?.(), target: neverStored, rel: neverStored, class: neverStored, title: neverStored }
  },
}).configure({
  openOnClick: false,
  autolink: false,
  protocols: ['http', 'https', 'mailto'],
  HTMLAttributes: { target: null, rel: null, class: null },
  isAllowedUri: (url) => isStoredLinkAddress(url),
})

/** The editor's extensions (2026-12-12). StarterKit 3.32 bundles Underline, Strike and the lists;
 *  its own Link is replaced by StoredLink (never opens on click, never autolinks, stores only
 *  href — see above). */
export function contentEditorExtensions() {
  return [StarterKit.configure({ link: false }), StoredLink, TextStyle, Color, ParamToken, InlineSize, NoteLink]
}

const TOOL_CLS = 'border border-border disabled:opacity-40 disabled:cursor-not-allowed'
const TOOL_STYLE = { width: 32, height: 32, borderRadius: 6, cursor: 'pointer' } as const

function ToolButton({
  label,
  pressed,
  disabled,
  onClick,
  children,
}: {
  label: string
  pressed?: boolean
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
      className={TOOL_CLS}
      style={TOOL_STYLE}
    >
      {children}
    </button>
  )
}

// Stable reference for the no-inputs case: `?? []` inline would mint a new array on every
// render, and since this component is unconditionally mounted in the designer modal, that
// makes the useFlowStore selector's snapshot never compare equal — infinite update loop via
// useSyncExternalStore ("Maximum update depth exceeded"), even while the dialog itself renders
// null. Surfaced by FormDocumentDesignerModal.test.tsx nodes that omit data.inputs entirely.
const EMPTY_INPUTS: Array<{ id: string; name: string }> = []

/** The editing area is not inside a `tfk` container of the device's width, so it draws the
 *  selected-text sizes of the device tab being edited itself: `data-device` on the area picks
 *  these rules (phone ?? tablet ?? data-size; phone after tablet so it wins). Desktop needs none:
 *  controls.css draws `data-size`. */
const DEVICE_SIZE_CSS = [
  ...INLINE_SIZES.map(
    (t) =>
      `.tfk-content-editor-area[data-device="tablet"] [data-size-tablet="${t}"]{font-size:var(--form-type-size-${t})}`,
  ),
  ...INLINE_SIZES.map(
    (t) =>
      `.tfk-content-editor-area[data-device="phone"] [data-size-tablet="${t}"]{font-size:var(--form-type-size-${t})}`,
  ),
  ...INLINE_SIZES.map(
    (t) =>
      `.tfk-content-editor-area[data-device="phone"] [data-size-phone="${t}"]{font-size:var(--form-type-size-${t})}`,
  ),
].join('\n')

/** Size select for selected text on the device tab being edited: shows that tab's resolved size
 *  (phone ?? tablet ?? desktop), with DeviceSizeField's "(from Desktop)" / "(from Tablet)" hint
 *  while Tablet or Phone inherits; "Same as block" removes only this tab's value. */
function SelectedTextSizeField({
  attrs,
  bp,
  onChange,
}: {
  attrs: Partial<InlineSizeAttrs>
  bp: BreakpointKey
  onChange: (size: TypeToken | null) => void
}) {
  const desktop = attrs.size ?? undefined
  const tablet = attrs.sizeTablet ?? undefined
  const value = resolveInlineSize(desktop, tablet, attrs.sizePhone ?? undefined, bp) ?? ''
  const overridden = bp !== 'base' && (attrs[INLINE_SIZE_MARK_ATTR[bp]] ?? null) !== null
  const inheritedFrom = bp === 'phone' && tablet !== undefined ? 'Tablet' : 'Desktop'
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
      {bp !== 'base' && !overridden && value !== '' && (
        <span className="text-muted-foreground" style={{ fontSize: 11, marginLeft: 6 }}>
          {`(from ${inheritedFrom})`}
        </span>
      )}
      <select
        aria-label="Size"
        value={value}
        onChange={(e) => onChange(e.target.value === '' ? null : (e.target.value as TypeToken))}
        className="bg-background border border-border"
        style={{ fontSize: 13, padding: '4px 8px', borderRadius: 4 }}
      >
        <option value="">Same as block</option>
        {INLINE_SIZES.map((t) => (
          <option key={t} value={t}>
            {t}
          </option>
        ))}
      </select>
    </div>
  )
}

/** Save writes plain block content, not the <p>-wrapped shape TipTap's getHTML() always
 *  produces for a single-paragraph doc — collapsing '<p>text</p>' back to 'text' keeps
 *  single-line blocks stable across repeated open/Save cycles instead of growing a <p>
 *  wrapper it never had. Multi-paragraph content (more than one top-level <p>) is left
 *  exactly as authored. */
function unwrapSingleParagraph(html: string): string {
  const pTagCount = (html.match(/<p\b/g) ?? []).length
  if (pTagCount === 1 && html.startsWith('<p>') && html.endsWith('</p>')) {
    return html.slice('<p>'.length, -'</p>'.length)
  }
  return html
}

/** TipTap's trailing node leaves an empty paragraph after a closing list; empty paragraphs at
 *  the very end are dropped. A blank line in the middle is kept. */
function dropTrailingEmptyParagraphs(html: string): string {
  return html.replace(/(?:<p><\/p>)+$/, '')
}

/** WYSIWYG editor for text/header block content (spec 2026-08-11 §3). Opens via
 *  formDocumentStore.contentEditorBlockId (canvas double-click or the inspector's
 *  "Edit content…" button). Block-level controls (size / align / base color on empty
 *  selection) patch the block LIVE through updateBlock — undoable in the designer;
 *  content commits on Save only, Cancel discards. */
export function ContentEditorDialog() {
  const blockId = useFormDocumentStore((s) => s.contentEditorBlockId)
  const document = useFormDocumentStore((s) => s.document)
  const openNodeId = useFormDocumentStore((s) => s.openNodeId)
  const activeBreakpoint = useFormDocumentStore((s) => s.activeBreakpoint)
  const block = blockId ? (findBlock(document, blockId) as Block | undefined) : undefined
  const isTextual = block?.type === 'text' || block?.type === 'header'
  // A note link inside a note is not allowed (spec §5.1), so Note is hidden there.
  const inNote =
    document.sections.find((s) => s.rows.some((r) => r.blocks.some((x) => x.id === blockId)))?.role === 'note'
  const notes = useMemo(() => noteSections(document), [document])
  const [popover, setPopover] = useState<'link' | 'note' | null>(null)

  // The step's input parameters — token names are the input's `name` (the exported spec id).
  const inputs = useFlowStore((s) => {
    const node = s.nodes.find((n) => n.id === openNodeId)
    return ((node?.data as StepNodeData | undefined)?.inputs ?? EMPTY_INPUTS) as Array<{ id: string; name: string }>
  })

  const extensions = useMemo(() => contentEditorExtensions(), [])
  const editor = useEditor({
    extensions,
    content: '',
    // TipTap v3 defaults shouldRerenderOnTransaction to FALSE, so the toolbar's
    // editor.isActive('bold'/'italic')-driven aria-pressed would freeze at its mount value —
    // toggling still worked, the indicator lied (deferred final-review finding M1). A dialog
    // re-rendering per transaction is cheap; correctness wins.
    shouldRerenderOnTransaction: true,
  })

  // Load content whenever the dialog opens for a block. Legacy TEXT blocks (not headers)
  // saved with block-level fontWeight:'bold' predate inline bold support in this editor —
  // migrate-on-open wraps the loaded content in <strong> so it looks identical; Save then
  // writes fontWeight:'normal' alongside the content so the block never round-trips through
  // both representations at once (spec 2026-08-11 §3, F3 final-review fix).
  useEffect(() => {
    if (!editor || !isTextual || !block) return
    const raw = (block as { content: string }).content
    const legacyBold = block.type === 'text' && (block as { fontWeight?: string }).fontWeight === 'bold'
    editor.commands.setContent(tokensToSpans(legacyBold ? `<strong>${raw}</strong>` : raw))
    setPopover(null)
  }, [editor, blockId]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!block || !isTextual) return null
  const b = block as {
    id: string
    content: string
    size?: TypeToken
    sizeAt?: SizeAt
    align?: string
    color?: string
    fontWeight?: string
  }
  const store = useFormDocumentStore.getState()
  const patch = (p: Record<string, unknown>) => store.updateBlock(b.id, p as Partial<Block>)
  // Same condition as the load-time migration above, re-read at Save time (fontWeight is
  // never touched by this dialog's own controls, so it's stable for the life of the dialog).
  const isLegacyBoldMigration = block.type === 'text' && b.fontWeight === 'bold'

  const save = () => {
    if (editor) {
      // A note link to a note this form does not have (e.g. pasted from another form) is
      // saved as plain text.
      const noteIds = new Set(notes.map((n) => n.id))
      const content = unwrapSingleParagraph(
        rewriteNoteLinks(dropTrailingEmptyParagraphs(spansToTokens(editor.getHTML())), (id) =>
          noteIds.has(id) ? id : null,
        ),
      )
      // A pending bold migration always writes (it changes fontWeight even when the text
      // itself is untouched); otherwise skip the write entirely when content is unchanged —
      // a no-op Save must not dirty the designer or mint an undo entry.
      if (isLegacyBoldMigration || content !== b.content) {
        const contentPatch: Record<string, unknown> = { content }
        if (isLegacyBoldMigration) contentPatch.fontWeight = 'normal'
        store.updateBlock(b.id, contentPatch as Partial<Block>)
      }
    }
    store.closeContentEditor()
  }

  const applyColor = (c: string) => {
    if (!editor || editor.state.selection.empty) patch({ color: c })
    else editor.chain().focus().setColor(c).run()
  }

  const insertParam = (name: string) => {
    editor?.chain().focus().insertContent({ type: 'paramToken', attrs: { name } }).run()
  }

  const hasSelection = editor ? !editor.state.selection.empty : false
  // The swatch shows the selection's own colour while text is selected, else the block colour.
  const blockColor = b.color ?? '#1e293b'
  const selectionColor = hasSelection ? (editor?.getAttributes('textStyle').color as string | undefined) : undefined
  const swatchColor = selectionColor ?? blockColor
  const inlineSizeAttrs = (editor?.getAttributes('inlineSize') ?? {}) as Partial<InlineSizeAttrs>
  const inLink = editor?.isActive('link') ?? false
  const inNoteLink = editor?.isActive('noteLink') ?? false
  const togglePopover = (p: 'link' | 'note') => setPopover((cur) => (cur === p ? null : p))
  const sizeFallback: TypeToken = block.type === 'header' ? 'xl' : 'md'
  // The editing area draws like the block on the canvas: the renderer's text/heading class, the
  // block's size on the device tab being edited, its weight, alignment and colour, on the form
  // surface. controls.css (imported above) supplies the link and data-size rules.
  const areaClass = [
    block.type === 'header' ? 'tfk-heading' : 'tfk-text',
    block.type === 'header' ? (b.fontWeight === 'normal' ? '' : 'tfk-bold') : '',
    b.align ? `tfk-text-${b.align}` : '',
    'tfk-content-editor-area',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <Dialog.Root open onOpenChange={(o) => !o && store.closeContentEditor()}>
      <Dialog.Portal>
        {/* z-[110]: one layer above the full-bleed designer modal (z-[100]). */}
        <Dialog.Overlay className="fixed inset-0 z-[110] bg-black/40" />
        <Dialog.Content
          aria-label="Edit content"
          aria-describedby={undefined}
          onKeyDown={(e) => e.stopPropagation()}
          onEscapeKeyDown={(e) => {
            // Escape closes an open Link/Note panel first, not the whole dialog.
            if (popover !== null) {
              e.preventDefault()
              setPopover(null)
            }
          }}
          className="bg-background fixed left-1/2 top-1/2 z-[110] w-[720px] max-w-[92vw] -translate-x-1/2 -translate-y-1/2 rounded-lg shadow-xl"
        >
          <Dialog.Title style={{ fontSize: 14, fontWeight: 600, padding: '12px 16px 0' }}>
            Edit {block.type === 'header' ? 'header' : 'text'} content
          </Dialog.Title>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 16px', flexWrap: 'wrap' }}>
            {/* Size acts on the selection when there is one (inline data-size / data-size-tablet /
                data-size-phone for the device tab being edited), else on the whole
                block (the per-device control, display defaults mirroring the renderer's own:
                HeaderBlockView falls back to 'xl', TextBlockView to 'md' — final-review M4). */}
            <span className="text-muted-foreground" style={{ fontSize: 11 }}>
              {hasSelection ? 'Selected text' : 'Whole block'}
            </span>
            {hasSelection ? (
              <SelectedTextSizeField
                attrs={inlineSizeAttrs}
                bp={activeBreakpoint}
                onChange={(v) => editor?.chain().focus().setInlineSizeAt(activeBreakpoint, v).run()}
              />
            ) : (
              <DeviceSizeField
                inline
                ariaLabel="Size"
                size={b.size}
                sizeAt={b.sizeAt}
                fallback={sizeFallback}
                onChange={(p) => patch(p as Record<string, unknown>)}
              />
            )}
            <ToolButton
              label="Bold"
              pressed={editor?.isActive('bold') ?? false}
              onClick={() => editor?.chain().focus().toggleBold().run()}
            >
              <Bold size={16} />
            </ToolButton>
            <ToolButton
              label="Italic"
              pressed={editor?.isActive('italic') ?? false}
              onClick={() => editor?.chain().focus().toggleItalic().run()}
            >
              <Italic size={16} />
            </ToolButton>
            <ToolButton
              label="Underline"
              pressed={editor?.isActive('underline') ?? false}
              onClick={() => editor?.chain().focus().toggleUnderline().run()}
            >
              <Underline size={16} />
            </ToolButton>
            <ToolButton
              label="Strikethrough"
              pressed={editor?.isActive('strike') ?? false}
              onClick={() => editor?.chain().focus().toggleStrike().run()}
            >
              <Strikethrough size={16} />
            </ToolButton>
            <ColorPickerField color={swatchColor} onChange={applyColor} />
            <ToolButton
              label="Bullet list"
              pressed={editor?.isActive('bulletList') ?? false}
              onClick={() => editor?.chain().focus().toggleBulletList().run()}
            >
              <List size={16} />
            </ToolButton>
            <ToolButton
              label="Numbered list"
              pressed={editor?.isActive('orderedList') ?? false}
              onClick={() => editor?.chain().focus().toggleOrderedList().run()}
            >
              <ListOrdered size={16} />
            </ToolButton>
            <ToolButton
              label="Link"
              pressed={popover === 'link'}
              disabled={!hasSelection && !inLink}
              onClick={() => togglePopover('link')}
            >
              <LinkIcon size={16} />
            </ToolButton>
            {!inNote && (
              <ToolButton
                label="Note"
                pressed={popover === 'note'}
                disabled={!hasSelection && !inNoteLink}
                onClick={() => togglePopover('note')}
              >
                <StickyNote size={16} />
              </ToolButton>
            )}
            <ToolButton label="Clear formatting" onClick={() => editor?.chain().focus().unsetAllMarks().run()}>
              <RemoveFormatting size={16} />
            </ToolButton>
            {(
              [
                ['left', AlignLeft],
                ['center', AlignCenter],
                ['right', AlignRight],
              ] as const
            ).map(([val, Icon]) => (
              <button
                key={val}
                type="button"
                aria-label={`Align ${val}`}
                aria-pressed={(b.align ?? 'left') === val}
                onClick={() => patch({ align: val })}
                className="border border-border"
                style={{ width: 32, height: 32, cursor: 'pointer' }}
              >
                <Icon size={16} />
              </button>
            ))}
            <select
              aria-label="Insert parameter"
              value=""
              disabled={inputs.length === 0}
              title={inputs.length === 0 ? 'No input parameters on this step' : undefined}
              onChange={(e) => {
                if (e.target.value) insertParam(e.target.value)
              }}
              className="bg-background border border-border"
              style={{ fontSize: 13, padding: '4px 8px', borderRadius: 4 }}
            >
              <option value="">{inputs.length === 0 ? 'No input parameters' : 'Insert parameter…'}</option>
              {inputs.map((p) => (
                <option key={p.id} value={p.name}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          {editor && popover === 'link' && (
            // key: a fresh panel (and address) each time it opens.
            <LinkPopover key="link" editor={editor} onClose={() => setPopover(null)} />
          )}
          {editor && popover === 'note' && !inNote && (
            <NotePopover
              editor={editor}
              notes={notes}
              onEditNote={(noteId) => {
                save()
                useFormDocumentStore.getState().setActiveNote(noteId)
              }}
              onClose={() => setPopover(null)}
            />
          )}
          <div
            className="border-y border-border"
            style={{
              minHeight: 180,
              maxHeight: '50vh',
              overflow: 'auto',
              padding: '8px 16px',
              background: 'var(--form-color-surface)',
            }}
          >
            <div
              data-testid="content-editor-area"
              data-device={activeBreakpoint}
              className={areaClass}
              style={
                {
                  fontSize: `var(--form-type-size-${resolveSize(b.size, b.sizeAt, activeBreakpoint, sizeFallback)})`,
                  color: b.color ?? 'var(--form-color-text)',
                  '--form-color-link': FORM_LINK_COLOR,
                } as CSSProperties
              }
            >
              <EditorContent editor={editor} />
            </div>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, padding: 12 }}>
            <button
              type="button"
              onClick={() => store.closeContentEditor()}
              className="px-4 py-2 text-sm font-medium rounded-md border border-border text-foreground hover:bg-muted"
            >
              Cancel
            </button>
            <Button type="button" onClick={save}>
              Save
            </Button>
          </div>
          {/* Chip styling for ParamToken spans inside the editor. Note links are stored as
              a[data-note] without the renderer's tfk-note-link class (the sanitizer adds that), so
              the editing area marks them dotted itself. Lists, links and desktop sizes come from
              controls.css; tablet/phone selected-text sizes from DEVICE_SIZE_CSS. */}
          <style>{`.tfk-param-chip{background:#dbeafe;color:#1d4ed8;border-radius:4px;padding:0 4px;font-size:0.9em;white-space:nowrap}
.tfk-content-editor-area a[data-note]{text-decoration-style:dotted}
.tfk-content-editor-area .ProseMirror{outline:none;min-height:160px}
${DEVICE_SIZE_CSS}`}</style>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
