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
import type { FormDocument, Section } from './types'

/** The only block types a note may hold. */
export const NOTE_BLOCK_TYPES = ['text', 'header', 'image', 'divider'] as const

/** Inline text sizes, stored as `<span data-size="lg">`. */
export const INLINE_SIZES = ['xs', 'sm', 'md', 'lg', 'xl', '2xl', '3xl'] as const

/**
 * The attribute that holds an inline size for each device, e.g.
 * `<span data-size="lg" data-size-tablet="md" data-size-phone="sm">`. Desktop is `data-size`;
 * tablet applies at tablet width and below, phone at phone width. Resolve with
 * `resolveInlineSize` (phone ?? tablet ?? desktop, then the block's own size).
 */
export const INLINE_SIZE_ATTRS = {
  base: 'data-size',
  tablet: 'data-size-tablet',
  phone: 'data-size-phone',
} as const

/**
 * A note section with a title that is not blank. A note whose title is missing or only
 * whitespace (an invalid document) is not a note: links to it are plain text (Solo `notes()`).
 */
function isNote(s: Section): boolean {
  return s.role === 'note' && (s.title ?? '').trim() !== ''
}

/** Every note section, in document order. */
export function noteSections(doc: FormDocument): Section[] {
  return doc.sections.filter(isNote)
}

export function findNote(doc: FormDocument, noteId: string): Section | undefined {
  return doc.sections.find((s) => s.id === noteId && isNote(s))
}

const NOTE_LINK_RE = /<a\b[^>]*\bdata-note="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g

/** Ids named by `<a data-note="…">` in one HTML string, in order, duplicates kept. */
export function noteLinkIds(html: string): string[] {
  return Array.from(html.matchAll(NOTE_LINK_RE), (m) => m[1]!)
}

/** Rewrite every note link: `map(id)` returns the new id, or null to unlink (keep the inner HTML, drop the <a>). */
export function rewriteNoteLinks(html: string, map: (id: string) => string | null): string {
  return html.replace(NOTE_LINK_RE, (_m, id: string, inner: string) => {
    const next = map(id)
    return next === null ? inner : `<a data-note="${next}">${inner}</a>`
  })
}

/** How many links in the whole document (form and notes) point at each note id. */
export function noteLinkCounts(doc: FormDocument): Map<string, number> {
  const counts = new Map<string, number>()
  for (const section of doc.sections)
    for (const row of section.rows)
      for (const block of row.blocks) {
        if (block.type !== 'text' && block.type !== 'header') continue
        for (const id of noteLinkIds(block.content)) counts.set(id, (counts.get(id) ?? 0) + 1)
      }
  return counts
}
