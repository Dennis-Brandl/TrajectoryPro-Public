// @vitest-environment jsdom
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
// Note popup (spec 2026-12-12 rich text, links and notes): a note link opens its note in a dialog.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, fireEvent, cleanup, screen } from '@testing-library/react'
import type { Block, FormDocument, Section } from '@mission/form-schema'
import { FormDocumentView } from '../FormDocumentView'

afterEach(cleanup)

function noteSection(blocks: Block[], over: Partial<Section> = {}): Section {
  return { id: 'n1', role: 'note', title: 'Drive coupling', rows: [{ id: 'nr1', blocks }], ...over }
}

const NOTE_TEXT: Block = { id: 'nt1', type: 'text', content: 'Check the guard bolts.' }

function docWith(note: Section | null = noteSection([NOTE_TEXT])): FormDocument {
  const content: Section = {
    id: 's1',
    role: 'content',
    rows: [{ id: 'r1', blocks: [{ id: 't1', type: 'text', content: 'Inspect the <a data-note="n1">coupling</a> now.' }] }],
  }
  return { version: 2, sections: note ? [content, note] : [content] }
}

const link = (container: HTMLElement) => container.querySelector<HTMLElement>('a.tfk-note-link')!

describe('note popup', () => {
  it('opens on click and shows title and body', () => {
    const { container } = render(<FormDocumentView document={docWith()} />)
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(link(container))
    const dialog = screen.getByRole('dialog', { name: 'Drive coupling' })
    expect(dialog.tagName).toBe('DIALOG')
    expect(dialog.classList.contains('tfk-note')).toBe(true)
    expect(dialog.querySelector('h2.tfk-note-title')!.textContent).toBe('Drive coupling')
    expect(dialog.querySelector('.tfk-note-body')!.textContent).toContain('Check the guard bolts.')
  })

  it('opens on Enter and on Space', () => {
    const { container } = render(<FormDocumentView document={docWith()} />)
    // Enter is prevented too: focus moves into the dialog, and an unprevented Enter would then
    // activate the ✕ button it lands on and close the note at once (seen in Chromium).
    expect(fireEvent.keyDown(link(container), { key: 'Enter' })).toBe(false)
    expect(screen.getByRole('dialog', { name: 'Drive coupling' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Close note' }))
    expect(screen.queryByRole('dialog')).toBeNull()

    // Space is prevented so the page does not scroll: fireEvent returns false when prevented.
    const notPrevented = fireEvent.keyDown(link(container), { key: ' ' })
    expect(notPrevented).toBe(false)
    expect(screen.getByRole('dialog', { name: 'Drive coupling' })).toBeTruthy()
  })

  it('ignores other keys on a note link', () => {
    const { container } = render(<FormDocumentView document={docWith()} />)
    fireEvent.keyDown(link(container), { key: 'a' })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('closes on the Close note button and returns focus to the link', () => {
    const { container } = render(<FormDocumentView document={docWith()} />)
    const a = link(container)
    fireEvent.click(a)
    const close = screen.getByRole('button', { name: 'Close note' })
    expect(close.textContent).toBe('✕')
    fireEvent.click(close)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(link(container))
  })

  it('closes on Escape (cancel event)', () => {
    const { container } = render(<FormDocumentView document={docWith()} />)
    fireEvent.click(link(container))
    const dialog = screen.getByRole('dialog', { name: 'Drive coupling' })
    fireEvent(dialog, new Event('cancel', { cancelable: true }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(link(container))
  })

  it('closes on a backdrop click but not on a click inside', () => {
    const { container } = render(<FormDocumentView document={docWith()} />)
    fireEvent.click(link(container))
    const dialog = screen.getByRole('dialog', { name: 'Drive coupling' })
    fireEvent.click(dialog.querySelector('.tfk-note-body')!)
    fireEvent.click(dialog.querySelector('.tfk-note-title')!)
    fireEvent.click(screen.getByText('Check the guard bolts.'))
    expect(screen.getByRole('dialog', { name: 'Drive coupling' })).toBe(dialog)
    fireEvent.click(dialog)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('a selection that starts inside the note and is released over the backdrop does not close it', () => {
    const { container } = render(<FormDocumentView document={docWith()} />)
    fireEvent.click(link(container))
    const dialog = screen.getByRole('dialog', { name: 'Drive coupling' })
    const text = screen.getByText('Check the guard bolts.')
    // The browser fires the click on the common ancestor of the press and release targets: the dialog.
    fireEvent.mouseDown(text)
    fireEvent.mouseUp(dialog)
    fireEvent.click(dialog)
    expect(screen.getByRole('dialog', { name: 'Drive coupling' })).toBe(dialog)
    // A real backdrop click (press and release on the dialog itself) still closes it.
    fireEvent.mouseDown(dialog)
    fireEvent.mouseUp(dialog)
    fireEvent.click(dialog)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('neutralises unsafe markup in a note text block', () => {
    const evil: Block = {
      id: 'nt9',
      type: 'text',
      content: 'A <img src=x onerror=alert(1)> and <a href="javascript:alert(1)">bad link</a> end.',
    }
    const { container } = render(<FormDocumentView document={docWith(noteSection([NOTE_TEXT, evil]))} />)
    fireEvent.click(link(container))
    const dialog = screen.getByRole('dialog', { name: 'Drive coupling' })
    const block = dialog.querySelector('[data-block-id="nt9"]')!
    expect(block.innerHTML).not.toContain('onerror')
    expect(block.innerHTML).not.toContain('javascript:')
    expect(block.querySelector('a')).toBeNull()
    for (const el of Array.from(block.querySelectorAll('*'))) expect(el.hasAttribute('onerror')).toBe(false)
    expect(block.textContent).toContain('bad link')
  })

  it('a web link inside a note opens in a new tab', () => {
    const web: Block = { id: 'nt8', type: 'text', content: 'See the <a href="https://example.com/vendor">vendor manual</a>.' }
    const { container } = render(<FormDocumentView document={docWith(noteSection([NOTE_TEXT, web]))} />)
    fireEvent.click(link(container))
    const a = screen.getByRole('dialog', { name: 'Drive coupling' }).querySelector('a')!
    expect(a.getAttribute('href')).toBe('https://example.com/vendor')
    expect(a.getAttribute('target')).toBe('_blank')
    expect(a.getAttribute('rel')).toBe('noopener noreferrer')
  })

  it('tokenLinks: a {{token}} web link draws as an inert token link; without it, plain text', () => {
    const doc: FormDocument = {
      version: 2,
      sections: [{ id: 's1', role: 'content', rows: [{ id: 'r1', blocks: [{ id: 't1', type: 'text', content: 'Open the <a href="{{SopUrl}}">site procedure</a>.' }] }] }],
    }
    const plain = render(<FormDocumentView document={doc} />)
    expect(plain.container.querySelector('a')).toBeNull()
    plain.unmount()
    const { container } = render(<FormDocumentView document={doc} mode="edit" tokenLinks />)
    const a = container.querySelector('a.tfk-token-link')!
    expect(a).not.toBeNull()
    expect(a.hasAttribute('href')).toBe(false)
    expect(a.textContent).toBe('site procedure')
  })

  it('tokenLinks also reaches a header block', () => {
    const doc: FormDocument = {
      version: 2,
      sections: [{ id: 's1', role: 'content', rows: [{ id: 'r1', blocks: [{ id: 'h1', type: 'header', content: '<a href="{{SopUrl}}">SOP</a>' }] }] }],
    }
    const { container } = render(<FormDocumentView document={doc} tokenLinks />)
    expect(container.querySelector('h2 a.tfk-token-link')).not.toBeNull()
  })

  it('raises no form event when opening or closing', () => {
    const onEvent = vi.fn()
    const { container } = render(<FormDocumentView document={docWith()} onEvent={onEvent} />)
    fireEvent.click(link(container))
    fireEvent.click(screen.getByRole('button', { name: 'Close note' }))
    fireEvent.keyDown(link(container), { key: 'Enter' })
    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }))
    fireEvent.keyDown(link(container), { key: ' ' })
    fireEvent.click(screen.getByRole('dialog'))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(onEvent).not.toHaveBeenCalled()
  })

  it('does not open in edit mode', () => {
    const { container } = render(<FormDocumentView document={docWith()} mode="edit" />)
    const a = link(container)
    expect(a).not.toBeNull()
    fireEvent.click(a)
    fireEvent.keyDown(a, { key: 'Enter' })
    fireEvent.keyDown(a, { key: ' ' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(container.ownerDocument.querySelector('dialog')).toBeNull()
  })

  it('closes when the note leaves the document', () => {
    const { container, rerender } = render(<FormDocumentView document={docWith()} />)
    fireEvent.click(link(container))
    expect(screen.getByRole('dialog', { name: 'Drive coupling' })).toBeTruthy()
    expect(() => rerender(<FormDocumentView document={docWith(null)} />)).not.toThrow()
    expect(container.ownerDocument.querySelector('dialog')).toBeNull()
    // The id was reset, not just hidden: putting the note back does not reopen it.
    rerender(<FormDocumentView document={docWith()} />)
    expect(container.ownerDocument.querySelector('dialog')).toBeNull()
  })

  it('a note link inside a note is plain text', () => {
    const inner: Block = { id: 'nt2', type: 'text', content: 'See <a data-note="n1">again</a> here.' }
    const { container } = render(<FormDocumentView document={docWith(noteSection([NOTE_TEXT, inner]))} />)
    fireEvent.click(link(container))
    const dialog = screen.getByRole('dialog', { name: 'Drive coupling' })
    expect(dialog.textContent).toContain('See again here.')
    expect(dialog.querySelector('.tfk-note-link')).toBeNull()
    expect(dialog.querySelector('a')).toBeNull()
  })

  it('keeps the title bar outside the scrolling body', () => {
    const { container } = render(<FormDocumentView document={docWith()} />)
    fireEvent.click(link(container))
    const dialog = screen.getByRole('dialog', { name: 'Drive coupling' })
    const close = dialog.querySelector('.tfk-note-close')!
    expect(close.closest('.tfk-note-bar')).not.toBeNull()
    expect(close.closest('.tfk-note-body')).toBeNull()
    const bar = dialog.querySelector('header.tfk-note-bar')!
    const body = dialog.querySelector('.tfk-note-body')!
    expect(bar.parentElement).toBe(dialog)
    expect(body.parentElement).toBe(dialog)
  })

  it('draws only note block types', () => {
    const forced = { id: 'bad', type: 'textInput', fieldName: 'x', label: 'Sneaky' } as unknown as Block
    const { container } = render(<FormDocumentView document={docWith(noteSection([NOTE_TEXT, forced]))} />)
    fireEvent.click(link(container))
    const dialog = screen.getByRole('dialog', { name: 'Drive coupling' })
    expect(dialog.querySelector('[data-block-id="nt1"]')).not.toBeNull()
    expect(dialog.querySelector('[data-block-id="bad"]')).toBeNull()
    expect(container.ownerDocument.querySelector('input')).toBeNull()
  })

  it('never draws a note in the desktop arrangement', () => {
    const a: Block = { id: 'na', type: 'text', content: 'Alpha' }
    const b: Block = { id: 'nb', type: 'text', content: 'Bravo' }
    const note = noteSection([a, b], {
      rowsAt: { tablet: [{ id: 'tr', blockIds: ['nb', 'na'] }], phone: [{ id: 'pr', blockIds: ['nb'] }, { id: 'pr2', blockIds: ['na'] }] },
    })
    const { container } = render(<FormDocumentView document={docWith(note)} breakpoint="base" />)
    fireEvent.click(link(container))
    const dialog = screen.getByRole('dialog', { name: 'Drive coupling' })
    const order = [...dialog.querySelectorAll('[data-block-id]')].map((el) => el.getAttribute('data-block-id'))
    expect(order).toEqual(['nb', 'na'])
    expect(dialog.querySelector('[data-row-id="nr1"]')).toBeNull()
  })

  it('is not drawn among the form sections', () => {
    const { container } = render(<FormDocumentView document={docWith()} />)
    expect(container.querySelector('[data-section-id="n1"]')).toBeNull()
    expect(container.textContent).not.toContain('Check the guard bolts.')
  })

  it('knownNoteIds: a link to a note the document does not hold still draws as a note link, and opens nothing', () => {
    const { container } = render(<FormDocumentView document={docWith(null)} knownNoteIds={new Set(['n1'])} />)
    const a = link(container)
    expect(a).not.toBeNull()
    expect(a.getAttribute('data-note')).toBe('n1')
    expect(() => fireEvent.click(a)).not.toThrow()
    expect(() => fireEvent.keyDown(a, { key: 'Enter' })).not.toThrow()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('knownNoteIds: without it such a link is plain text', () => {
    const { container } = render(<FormDocumentView document={docWith(null)} />)
    expect(container.querySelector('a')).toBeNull()
  })

  it('knownNoteIds: edit mode draws the link but never opens a note', () => {
    const { container } = render(<FormDocumentView document={docWith()} mode="edit" knownNoteIds={new Set(['n1'])} />)
    fireEvent.click(link(container))
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
