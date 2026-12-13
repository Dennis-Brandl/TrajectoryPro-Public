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
import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen, act } from '@testing-library/react'
import type { FormDocument } from '@mission/form-schema'
import { FormDocumentCanvas } from '../FormDocumentCanvas'
import { useFormDocumentStore } from '@/stores/formDocumentStore'
import { useFlowStore } from '@/stores/flowStore'
import { createSpanDragController } from '../dnd/useSpanDrag'

/** A form whose only Tablet rows are in its note. */
const doc = (): FormDocument => ({
  version: 2,
  sections: [
    { id: 'c', role: 'content', rows: [{ id: 'r1', blocks: [{ id: 'a', type: 'text', content: 'form text' }] }] },
    {
      id: 'n1',
      role: 'note',
      title: 'Why',
      rows: [
        { id: 'nr1', blocks: [{ id: 'x', type: 'text', content: 'note x' }] },
        { id: 'nr2', blocks: [{ id: 'y', type: 'text', content: 'note y' }] },
      ],
      rowsAt: { tablet: [{ id: 't', blockIds: ['y', 'x'] }] },
    },
  ],
})

const drawnBlocks = (container: HTMLElement) =>
  Array.from(container.querySelectorAll('[data-block-id]')).map((b) => b.getAttribute('data-block-id'))
const status = () => screen.queryByRole('status', { name: 'Rows on this screen' })

beforeEach(() => {
  useFormDocumentStore.getState().close()
})

describe('FormDocumentCanvas note scope', () => {
  it('draws the form without its notes, or the active note alone', () => {
    useFormDocumentStore.getState().openForNode('n', doc())
    const { container } = render(<FormDocumentCanvas />)
    expect(drawnBlocks(container)).toEqual(['a'])
    act(() => useFormDocumentStore.getState().setActiveNote('n1'))
    expect(drawnBlocks(container)).toEqual(['x', 'y'])
    expect(screen.queryByText(/This form is empty/)).toBeNull()
  })

  it('an empty note shows its own empty hint although the form has blocks', () => {
    useFormDocumentStore.getState().openForNode('n', doc())
    const id = useFormDocumentStore.getState().addNote('Empty')
    render(<FormDocumentCanvas />)
    expect(screen.queryByText(/This form is empty/)).toBeNull()
    act(() => useFormDocumentStore.getState().setActiveNote(id))
    expect(screen.getByText('This note is empty. Add text or a picture from the palette.')).toBeTruthy()
    expect(screen.queryByText(/This form is empty/)).toBeNull()
  })

  it('an empty form still shows the form hint', () => {
    useFormDocumentStore.getState().openForNode('n', { version: 2, sections: [{ id: 'c', role: 'content', rows: [] }] })
    render(<FormDocumentCanvas />)
    expect(screen.queryByText(/This form is empty/)).not.toBeNull()
    expect(screen.queryByText(/This note is empty/)).toBeNull()
  })

  it('a note is drawn at the width of its popup on that screen type', () => {
    useFormDocumentStore.getState().openForNode('n', doc())
    render(<FormDocumentCanvas />)
    const frame = () => screen.getByTestId('bp-frame').style.width
    expect(frame()).toBe('1152px')
    act(() => useFormDocumentStore.getState().setActiveNote('n1'))
    expect(frame()).toBe('512px')
    act(() => useFormDocumentStore.getState().setActiveBreakpoint('tablet'))
    expect(frame()).toBe('512px')
    act(() => useFormDocumentStore.getState().setActiveBreakpoint('phone'))
    expect(frame()).toBe('390px')
  })

  it('names the note on the canvas while it is being edited', () => {
    useFormDocumentStore.getState().openForNode('n', doc())
    render(<FormDocumentCanvas />)
    expect(screen.queryByText(/^Note: /)).toBeNull()
    act(() => useFormDocumentStore.getState().setActiveNote('n1'))
    expect(screen.getByText('Note: Why')).toBeTruthy()
  })

  it('in form scope a note link draws as a note link (dotted), though the canvas holds no note sections', () => {
    const d = doc()
    ;(d.sections[0].rows[0].blocks[0] as { content: string }).content = 'see <a data-note="n1">why</a>'
    useFormDocumentStore.getState().openForNode('n', d)
    const { container } = render(<FormDocumentCanvas />)
    const a = container.querySelector('[data-block-id="a"] a')
    expect(a?.classList.contains('tfk-note-link')).toBe(true)
    expect(a?.getAttribute('data-note')).toBe('n1')
  })

  it('in note scope a note link inside the note draws as plain text (no knownNoteIds)', () => {
    const d = doc()
    ;(d.sections[1].rows[0].blocks[0] as { content: string }).content = 'see <a data-note="n1">why</a>'
    useFormDocumentStore.getState().openForNode('n', d)
    const { container } = render(<FormDocumentCanvas />)
    act(() => useFormDocumentStore.getState().setActiveNote('n1'))
    const block = container.querySelector('[data-block-id="x"]')!
    expect(block.textContent).toContain('see why')
    expect(block.querySelector('a.tfk-note-link')).toBeNull()
    expect(block.querySelector('a')).toBeNull()
  })

  it('Back to form on the note banner returns the canvas to the form', () => {
    useFormDocumentStore.getState().openForNode('n', doc())
    render(<FormDocumentCanvas />)
    expect(screen.queryByRole('button', { name: 'Back to form' })).toBeNull()
    act(() => useFormDocumentStore.getState().setActiveNote('n1'))
    act(() => screen.getByRole('button', { name: 'Back to form' }).click())
    expect(useFormDocumentStore.getState().activeNoteId).toBeNull()
    expect(screen.queryByText(/^Note: /)).toBeNull()
  })

  it("hides a fixed step's button strip while a note is on the canvas", () => {
    useFlowStore.setState({
      nodes: [{ id: 'n', type: 'userInteractionStep', position: { x: 0, y: 0 }, data: { buttonBar: {} } }] as never,
    })
    useFormDocumentStore.getState().openForNode('n', doc())
    useFormDocumentStore.getState().seedActions({ kind: 'continue', label: 'Proceed' })
    render(<FormDocumentCanvas />)
    expect(screen.queryByTestId('fixed-bar-strip')).not.toBeNull()
    act(() => useFormDocumentStore.getState().setActiveNote('n1'))
    expect(screen.queryByTestId('fixed-bar-strip')).toBeNull()
    useFlowStore.setState({ nodes: [] })
  })

  it("the rows status line describes the scope being edited, and its reset clears only that scope's rows", () => {
    useFormDocumentStore.getState().openForNode('n', doc())
    useFormDocumentStore.getState().setActiveBreakpoint('tablet')
    render(<FormDocumentCanvas />)
    expect(status()?.textContent).toContain('Rows: same as Desktop')
    act(() => useFormDocumentStore.getState().setActiveNote('n1'))
    expect(status()?.textContent).toContain("Rows: this screen's own")
    act(() => screen.getByRole('button', { name: 'Use Desktop rows' }).click())
    const note = useFormDocumentStore.getState().document.sections.find((s) => s.id === 'n1')!
    expect(note.rowsAt).toBeUndefined()
    expect(note.role).toBe('note')
    expect(note.title).toBe('Why')
  })

  it('a span drag in note scope keeps the note a note', () => {
    useFormDocumentStore.getState().openForNode('n', {
      version: 2,
      sections: [
        {
          id: 'n1',
          role: 'note',
          title: 'Why',
          rows: [
            {
              id: 'nr1',
              blocks: [
                { id: 'x', type: 'text', content: 'x', layout: { span: { base: 6 } } },
                { id: 'y', type: 'text', content: 'y', layout: { span: { base: 6 } } },
              ],
            },
          ],
        },
      ],
    })
    useFormDocumentStore.getState().setActiveNote('n1')
    const ctl = createSpanDragController()
    ctl.begin({ rowId: 'nr1', leftId: 'x', rightId: 'y', startX: 0, colWidthPx: 10, leftSpan: 6, rightSpan: 6 })
    ctl.move(20)
    ctl.end()
    const note = useFormDocumentStore.getState().document.sections[0]
    expect(note.role).toBe('note')
    expect(note.title).toBe('Why')
    expect(note.rows[0].blocks.map((b) => b.layout?.span)).toEqual([{ base: 8 }, { base: 4 }])
  })
})
