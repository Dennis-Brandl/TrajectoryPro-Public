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
import { INLINE_SIZES, INLINE_SIZE_ATTRS, type BreakpointKey, type TypeToken } from '@mission/form-schema'

/** The mark's attribute for each device tab: `size` (desktop, `data-size`), `sizeTablet`, `sizePhone`. */
export const INLINE_SIZE_MARK_ATTR = { base: 'size', tablet: 'sizeTablet', phone: 'sizePhone' } as const

export interface InlineSizeAttrs {
  size: TypeToken | null
  sizeTablet: TypeToken | null
  sizePhone: TypeToken | null
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    inlineSize: {
      /** Give the selection one of the seven type steps on the desktop (`data-size`). */
      setInlineSize: (size: TypeToken) => ReturnType
      /** Set (or with null, remove) the selection's size on one device tab only; the other devices'
       *  values on each part of the selection are kept. A part left with no value loses the mark. */
      setInlineSizeAt: (bp: BreakpointKey, size: TypeToken | null) => ReturnType
      /** Take the selection back to the block's own size on every device. */
      unsetInlineSize: () => ReturnType
    }
  }
}

function sizeOf(el: HTMLElement, attr: string): TypeToken | null {
  const v = el.getAttribute(attr)
  return (INLINE_SIZES as readonly string[]).includes(v ?? '') ? (v as TypeToken) : null
}

function sizeAttr(bp: BreakpointKey) {
  const html = INLINE_SIZE_ATTRS[bp]
  return {
    default: null,
    parseHTML: (el: HTMLElement) => sizeOf(el, html),
    renderHTML: (attrs: Record<string, TypeToken | null>) => {
      const v = attrs[INLINE_SIZE_MARK_ATTR[bp]]
      return v ? { [html]: v } : {}
    },
  }
}

const hasAnySize = (el: HTMLElement) =>
  (Object.values(INLINE_SIZE_ATTRS) as string[]).some((attr) => sizeOf(el, attr) !== null)

/** Inline text size, stored as `<span data-size="lg" data-size-tablet="md" data-size-phone="sm">`
 *  (any of the three; desktop, tablet and below, phone). A value outside the seven steps is not
 *  read; a span with none is not a size. Not consuming, so a span that also carries
 *  `style="color…"` is read by TextStyle as well. */
export const InlineSize = Mark.create({
  name: 'inlineSize',
  addAttributes() {
    return {
      size: sizeAttr('base'),
      sizeTablet: sizeAttr('tablet'),
      sizePhone: sizeAttr('phone'),
    }
  },
  parseHTML() {
    return (Object.values(INLINE_SIZE_ATTRS) as string[]).map((attr) => ({
      tag: `span[${attr}]`,
      consuming: false,
      getAttrs: (el: HTMLElement) => (hasAnySize(el) ? null : false),
    }))
  },
  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes), 0]
  },
  addCommands() {
    return {
      setInlineSize:
        (size) =>
        ({ commands }) =>
          commands.setInlineSizeAt('base', size),
      setInlineSizeAt:
        (bp, size) =>
        ({ state, tr, dispatch }) => {
          const type = state.schema.marks[this.name]
          if (!type) return false
          if (!dispatch) return true
          const key = INLINE_SIZE_MARK_ATTR[bp]
          const doc = tr.doc
          for (const range of tr.selection.ranges) {
            const from = range.$from.pos
            const to = range.$to.pos
            if (from === to) continue
            // Each inline node keeps its own values for the other devices. Mark steps never move
            // positions, so walking the unchanged `doc` while `tr` changes is safe.
            doc.nodesBetween(from, to, (node, pos) => {
              if (!node.isInline) return
              const start = Math.max(pos, from)
              const end = Math.min(pos + node.nodeSize, to)
              if (start >= end) return
              const cur = (type.isInSet(node.marks)?.attrs ?? {}) as Partial<InlineSizeAttrs>
              const next: InlineSizeAttrs = {
                size: cur.size ?? null,
                sizeTablet: cur.sizeTablet ?? null,
                sizePhone: cur.sizePhone ?? null,
                [key]: size,
              }
              tr.removeMark(start, end, type)
              if (next.size || next.sizeTablet || next.sizePhone) tr.addMark(start, end, type.create(next))
            })
          }
          return true
        },
      unsetInlineSize:
        () =>
        ({ commands }) =>
          commands.unsetMark(this.name),
    }
  },
})
