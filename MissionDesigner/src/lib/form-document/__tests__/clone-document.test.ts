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
import { describe, expect, it } from 'vitest'
import type { FormDocument } from '@mission/form-schema'
import { noteLinkIds, noteSections } from '@mission/form-schema'
import { cloneFormDocument } from '../clone-document'

const source: FormDocument = {
  version: 2,
  sections: [
    {
      id: 'content',
      role: 'content',
      rows: [
        {
          id: 'r1',
          blocks: [
            { id: 'b1', type: 'textInput', fieldName: 'Text_abc123', label: 'Name' },
            { id: 'b2', type: 'image', src: 'photo.png', imageOid: 'OLDOID', layout: { aspectRatio: '16/9' } },
          ],
        },
      ],
    },
  ],
}

describe('cloneFormDocument', () => {
  it('regenerates every section/row/block id and image imageOid', () => {
    const clone = cloneFormDocument(source)
    expect(clone.sections[0].id).not.toBe('content')
    expect(clone.sections[0].rows[0].id).not.toBe('r1')
    const [b1, b2] = clone.sections[0].rows[0].blocks
    expect(b1.id).not.toBe('b1')
    expect(b2.id).not.toBe('b2')
    expect((b2 as { imageOid?: string }).imageOid).not.toBe('OLDOID')
  })
  it('KEEPS fieldNames (v1 cloneFormLayouts parity) and all other content', () => {
    const clone = cloneFormDocument(source)
    const b1 = clone.sections[0].rows[0].blocks[0] as { fieldName: string; label?: string }
    expect(b1.fieldName).toBe('Text_abc123')
    expect(b1.label).toBe('Name')
    expect((clone.sections[0].rows[0].blocks[1] as { src: string }).src).toBe('photo.png')
  })
  it('remaps the Tablet/Phone rows (rowsAt) onto the clone block and row ids', () => {
    const withRows: FormDocument = {
      version: 2,
      sections: [
        {
          id: 'content',
          role: 'content',
          rows: [
            { id: 'r1', blocks: [{ id: 'b1', type: 'text', content: '1' }] },
            { id: 'r2', blocks: [{ id: 'b2', type: 'text', content: '2' }] },
          ],
          rowsAt: {
            tablet: [{ id: 'r1', blockIds: ['b2', 'b1'] }],
            phone: [
              { id: 'p1', gap: 'sm', blockIds: ['b1', 'stale'] },
              { id: 'p2', blockIds: ['b2'] },
            ],
          },
        },
      ],
    }
    const clone = cloneFormDocument(withRows)
    const s = clone.sections[0]
    const [nb1, nb2] = s.rows.map((r) => r.blocks[0].id)
    expect(s.rowsAt?.tablet).toEqual([{ id: s.rows[0].id, blockIds: [nb2, nb1] }]) // shared row id stays shared
    const phone = s.rowsAt?.phone ?? []
    expect(phone.map((r) => r.blockIds)).toEqual([[nb1], [nb2]]) // stale id dropped
    expect(phone[0].gap).toBe('sm')
    expect(phone.map((r) => r.id)).not.toContain('p1')
    expect(phone.map((r) => r.id)).not.toContain('p2')
    expect(withRows.sections[0].rowsAt?.tablet?.[0].blockIds).toEqual(['b2', 'b1']) // source untouched
  })
  it('does not mutate the source', () => {
    const before = JSON.stringify(source)
    cloneFormDocument(source)
    expect(JSON.stringify(source)).toBe(before)
  })
  it('leaves a converted-from-v1 image block with no imageOid still without one (no phantom OID minted)', () => {
    const noOidSource: FormDocument = {
      version: 2,
      sections: [
        {
          id: 'content',
          role: 'content',
          rows: [
            {
              id: 'r1',
              blocks: [{ id: 'b1', type: 'image', src: 'photo.png', layout: { aspectRatio: '16/9' } }],
            },
          ],
        },
      ],
    }
    const clone = cloneFormDocument(noOidSource)
    const b1 = clone.sections[0].rows[0].blocks[0] as { imageOid?: string }
    expect(b1.imageOid).toBeUndefined()
    expect('imageOid' in b1).toBe(false)
  })
  describe('note links', () => {
    const withNote = (headerContent: string): FormDocument => ({
      version: 2,
      sections: [
        {
          id: 'content',
          role: 'content',
          rows: [
            {
              id: 'r1',
              blocks: [
                { id: 'h1', type: 'header', content: headerContent },
                { id: 't1', type: 'text', content: 'See <a data-note="n1">the <b>note</b></a> here' },
              ],
            },
          ],
        },
        {
          id: 'n1',
          role: 'note',
          title: 'Why',
          rows: [{ id: 'nr1', blocks: [{ id: 'nt1', type: 'text', content: 'Because' }] }],
        },
      ],
    })
    it("points every link at the clone's new note id", () => {
      const clone = cloneFormDocument(withNote('Top <a data-note="n1">link</a>'))
      const [note] = noteSections(clone)
      expect(note.id).not.toBe('n1')
      const [h, t] = clone.sections[0].rows[0].blocks as { content: string }[]
      expect(noteLinkIds(h.content)).toEqual([note.id])
      expect(noteLinkIds(t.content)).toEqual([note.id])
      expect(JSON.stringify(clone)).not.toContain('data-note=\\"n1\\"')
    })
    it('turns a link to a note that is not in the document into plain text, keeping inner markup', () => {
      const clone = cloneFormDocument(withNote('Top <a data-note="gone">a <i>missing</i> note</a>'))
      const h = clone.sections[0].rows[0].blocks[0] as { content: string }
      expect(h.content).toBe('Top a <i>missing</i> note')
    })
    it('keeps per-device inline sizes, also on a span around a remapped note link', () => {
      const span = '<span data-size="lg" data-size-tablet="md" data-size-phone="sm">'
      const clone = cloneFormDocument(
        withNote(`${span}<a data-note="n1">big</a></span> <span data-size-phone="xs">s</span>`),
      )
      const [note] = noteSections(clone)
      const h = clone.sections[0].rows[0].blocks[0] as { content: string }
      expect(h.content).toBe(`${span}<a data-note="${note.id}">big</a></span> <span data-size-phone="xs">s</span>`)
    })
  })
})
