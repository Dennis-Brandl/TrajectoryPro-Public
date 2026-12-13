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
import { describe, it, expect } from 'vitest'
import { findNote, noteLinkCounts, noteLinkIds, noteSections, rewriteNoteLinks, INLINE_SIZES, NOTE_BLOCK_TYPES } from '../notes'
import { findNoteProblems } from '../authoring-checks'
import type { FormDocument } from '../types'

const A = '<a data-note="111">coupling</a>'

function doc(): FormDocument {
  return {
    version: 2,
    sections: [
      {
        id: 's1',
        role: 'content',
        rows: [
          {
            id: 'r1',
            blocks: [
              { id: 'b1', type: 'text', content: 'See <a data-note="n1">one</a> and <a data-note="n1">again</a>' },
              { id: 'b2', type: 'header', content: '<a data-note="n3">h</a>' },
            ],
          },
        ],
      },
      { id: 'n1', role: 'note', title: 'Drive coupling', rows: [{ id: 'nr1', blocks: [{ id: 'nb1', type: 'text', content: 'in note <a data-note="n3">x</a>' }] }] },
      { id: 'n2', role: 'note', title: 'Drive coupling', rows: [] },
      { id: 'n3', role: 'note', title: 'Other', rows: [{ id: 'nr3', blocks: [{ id: 'nb3', type: 'divider' }] }] },
    ],
  }
}

describe('note helpers', () => {
  it('exports the fixed vocabularies', () => {
    expect(NOTE_BLOCK_TYPES).toEqual(['text', 'header', 'image', 'divider'])
    expect(INLINE_SIZES).toEqual(['xs', 'sm', 'md', 'lg', 'xl', '2xl', '3xl'])
  })
  it('noteSections and findNote', () => {
    expect(noteSections(doc()).map((s) => s.id)).toEqual(['n1', 'n2', 'n3'])
    expect(findNote(doc(), 'n3')?.title).toBe('Other')
    expect(findNote(doc(), 's1')).toBeUndefined()
    expect(findNote(doc(), 'zzz')).toBeUndefined()
  })
  it('a note whose title is blank or whitespace is not a note (invalid documents only)', () => {
    const d = doc()
    d.sections.push(
      { id: 'blank', role: 'note', title: '', rows: [] },
      { id: 'ws', role: 'note', title: '   ', rows: [] },
      { id: 'untitled', role: 'note', rows: [] },
    )
    expect(noteSections(d).map((s) => s.id)).toEqual(['n1', 'n2', 'n3'])
    expect(findNote(d, 'blank')).toBeUndefined()
    expect(findNote(d, 'ws')).toBeUndefined()
    expect(findNote(d, 'untitled')).toBeUndefined()
  })
  it('noteLinkIds finds ids in order', () =>
    expect(noteLinkIds(`x ${A} y <a class="k" data-note="222"><strong>b</strong></a>`)).toEqual(['111', '222']))
  it('noteLinkIds keeps duplicates', () => expect(noteLinkIds(`${A}${A}`)).toEqual(['111', '111']))
  it('rewriteNoteLinks remaps', () =>
    expect(rewriteNoteLinks(A, () => '999')).toBe('<a data-note="999">coupling</a>'))
  it('rewriteNoteLinks unlinks and keeps inner markup', () =>
    expect(rewriteNoteLinks('<a data-note="1"><strong>b</strong></a>', () => null)).toBe('<strong>b</strong>'))
  it('rewriteNoteLinks leaves web links alone', () =>
    expect(rewriteNoteLinks('<a href="https://x.y">z</a>', () => null)).toBe('<a href="https://x.y">z</a>'))
  it('noteLinkCounts counts across form and notes', () => {
    const counts = noteLinkCounts(doc())
    expect(counts.get('n1')).toBe(2)
    expect(counts.get('n3')).toBe(2)
    expect(counts.has('n2')).toBe(false)
    expect(counts.size).toBe(2)
  })
})

describe('findNoteProblems', () => {
  it('warns on an unlinked note and an empty note', () => {
    expect(findNoteProblems(doc())).toEqual([
      { blockId: 'n2', message: 'Note "Drive coupling" is not linked from any text.' },
      { blockId: 'n2', message: 'Note "Drive coupling" is empty.' },
    ])
  })
  it('is quiet when every note is linked and has content', () => {
    const d = doc()
    d.sections = d.sections.filter((s) => s.id !== 'n2')
    expect(findNoteProblems(d)).toEqual([])
  })
})
