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
import { render, screen, fireEvent, waitFor, cleanup, act } from '@testing-library/react'
import { afterEach } from 'vitest'
import { useFormDocumentStore } from '@/stores/formDocumentStore'
import { useFlowStore } from '@/stores/flowStore'
import type { FormDocument } from '@mission/form-schema'
import type { Editor, TiptapEditorHTMLElement } from '@tiptap/core'
import { ContentEditorDialog } from '../ContentEditorDialog'
import { FORM_LINK_COLOR } from '@/lib/form-document/link-color'

afterEach(cleanup)

// jsdom has no Range layout. The toolbar's chain().focus() later scrolls the selection into
// view, which asks ProseMirror for coordinates through Range.getClientRects; without these the
// call throws after the test has finished (an unhandled error, not a failed assertion).
const emptyRect = () => ({ x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) })
if (!('getClientRects' in Range.prototype)) {
  Object.assign(Range.prototype, {
    getClientRects: () => Object.assign([], { item: () => null }),
    getBoundingClientRect: emptyRect,
  })
}

const DOC: FormDocument = {
  version: 2,
  sections: [
    {
      id: 'sec1',
      role: 'content',
      rows: [
        {
          id: 'r1',
          blocks: [
            { id: 'b1', type: 'text', content: 'Lot {{Lot}}', size: 'md' },
            { id: 'b2', type: 'text', content: 'hi' },
            { id: 'b3', type: 'text', content: '<p>A</p><p>B</p>' },
            { id: 'b4', type: 'text', content: 'hi', fontWeight: 'bold' },
            { id: 'b5', type: 'header', content: 'Head', fontWeight: 'bold', size: 'xl' },
            { id: 'b6', type: 'text', content: 'Hello {{A<B}} World' },
          ],
        },
      ],
    },
    {
      id: 'nt',
      role: 'note',
      title: 'Why',
      rows: [{ id: 'nr', blocks: [{ id: 'nb', type: 'text', content: 'in note' }] }],
    },
  ],
} as unknown as FormDocument

function findSavedBlock(blockId: string) {
  return useFormDocumentStore.getState().document.sections[0].rows[0].blocks.find((b) => b.id === blockId) as {
    content: string
    fontWeight?: string
  }
}

function openFor(blockId: string, inputs: Array<{ id: string; name: string }> = []) {
  useFlowStore.setState({
    nodes: [
      {
        id: 'n1',
        type: 'userInteractionStep',
        position: { x: 0, y: 0 },
        data: { label: 'UI', stepType: 'userInteractionStep', inputs },
      },
    ],
  } as never)
  useFormDocumentStore.getState().openForNode('n1', structuredClone(DOC))
  useFormDocumentStore.getState().openContentEditor(blockId)
}

describe('ContentEditorDialog', () => {
  beforeEach(() => useFormDocumentStore.getState().close())

  it('renders the toolbar and loads content with {{Lot}} as a chip', async () => {
    openFor('b1')
    render(<ContentEditorDialog />)
    expect(screen.getByLabelText('Size')).not.toBeNull()
    expect(screen.getByLabelText('Bold')).not.toBeNull()
    expect(screen.getByLabelText('Italic')).not.toBeNull()
    expect(screen.getByLabelText('Align center')).not.toBeNull()
    await waitFor(() => expect(document.querySelector('[data-param-token="Lot"]')).not.toBeNull())
  })

  it('Save serializes chips back to {{tokens}} and closes; Cancel leaves content untouched', async () => {
    openFor('b1')
    render(<ContentEditorDialog />)
    await waitFor(() => expect(document.querySelector('[data-param-token="Lot"]')).not.toBeNull())
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    const saved = useFormDocumentStore.getState().document.sections[0].rows[0].blocks[0] as { content: string }
    expect(saved.content).toContain('{{Lot}}')
    expect(saved.content).not.toContain('data-param-token')
    expect(useFormDocumentStore.getState().contentEditorBlockId).toBeNull()
  })

  it('size and align patch the block immediately (live, before Save)', () => {
    openFor('b1')
    render(<ContentEditorDialog />)
    fireEvent.change(screen.getByLabelText('Size'), { target: { value: 'xl' } })
    fireEvent.click(screen.getByLabelText('Align center'))
    const b = useFormDocumentStore.getState().document.sections[0].rows[0].blocks[0] as {
      size?: string
      align?: string
    }
    expect(b.size).toBe('xl')
    expect(b.align).toBe('center')
  })

  it('inserting a parameter from the dropdown adds a chip that survives Save as a token', async () => {
    openFor('b1', [{ id: 'oid-1', name: 'Batch' }])
    render(<ContentEditorDialog />)
    await waitFor(() => expect(document.querySelector('[data-param-token="Lot"]')).not.toBeNull())
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Insert parameter'), { target: { value: 'Batch' } })
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    const saved = useFormDocumentStore.getState().document.sections[0].rows[0].blocks[0] as { content: string }
    expect(saved.content).toContain('{{Batch}}')
  })

  it('with no input parameters the dropdown is disabled', () => {
    openFor('b1', [])
    render(<ContentEditorDialog />)
    expect((screen.getByLabelText('Insert parameter') as HTMLSelectElement).disabled).toBe(true)
  })

  it('a no-op Save (plain content, untouched) does not dirty the document or rewrite content', async () => {
    openFor('b2')
    render(<ContentEditorDialog />)
    await waitFor(() => expect(screen.getByText('hi')).not.toBeNull())
    const docBefore = useFormDocumentStore.getState().document
    const dirtyBefore = useFormDocumentStore.getState().isDirty
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    const state = useFormDocumentStore.getState()
    expect(findSavedBlock('b2').content).toBe('hi')
    expect(state.document).toBe(docBefore)
    expect(state.isDirty).toBe(dirtyBefore)
    expect(state.contentEditorBlockId).toBeNull()
  })

  it('multi-paragraph content is left as authored on Save (not unwrapped)', async () => {
    openFor('b3', [{ id: 'oid-1', name: 'Extra' }])
    render(<ContentEditorDialog />)
    await waitFor(() => expect(screen.getByText('A')).not.toBeNull())
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Insert parameter'), { target: { value: 'Extra' } })
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    const saved = findSavedBlock('b3')
    expect((saved.content.match(/<p\b/g) ?? []).length).toBe(2)
    expect(saved.content).toContain('{{Extra}}')
  })

  it('legacy block-level bold on a TEXT block migrates to inline <strong> + fontWeight:normal on Save', async () => {
    openFor('b4')
    render(<ContentEditorDialog />)
    await waitFor(() => expect(screen.getByText('hi')).not.toBeNull())
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    const saved = findSavedBlock('b4')
    expect(saved.content).toContain('<strong>hi</strong>')
    expect(saved.fontWeight).toBe('normal')
  })

  it('does not migrate legacy bold on HEADER blocks (F3 is text-only)', async () => {
    openFor('b5')
    render(<ContentEditorDialog />)
    await waitFor(() => expect(screen.getByText('Head')).not.toBeNull())
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    const saved = findSavedBlock('b5')
    expect(saved.content).not.toContain('<strong>')
    expect(saved.fontWeight).toBe('bold')
  })

  it('a param name containing < round-trips without swallowing surrounding text (F1 residual fix)', async () => {
    openFor('b6', [{ id: 'oid-1', name: 'A<B' }])
    render(<ContentEditorDialog />)
    await waitFor(() => expect(document.querySelector('[data-param-token="A<B"]')).not.toBeNull())
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    const saved = findSavedBlock('b6')
    expect(saved.content).toBe('Hello {{A<B}} World')
  })
})

// ── deferred final-review minors M1 + M4 (2026-08-11 ticket bundle) ──

describe('ContentEditorDialog deferred-minor fixes', () => {
  it('M1: the Bold button aria-pressed tracks the editor state after toggling (shouldRerenderOnTransaction)', async () => {
    openFor('b1')
    render(<ContentEditorDialog />)
    const bold = screen.getByLabelText('Bold') as HTMLButtonElement
    expect(bold.getAttribute('aria-pressed')).toBe('false')
    // Toggling bold at the cursor sets a stored mark -> isActive('bold') true. Without
    // shouldRerenderOnTransaction the component never re-rendered, so the indicator froze.
    await act(async () => {
      fireEvent.click(bold)
    })
    await waitFor(() => expect(screen.getByLabelText('Bold').getAttribute('aria-pressed')).toBe('true'))
  })

  it('M4: a header without an explicit size shows the renderer default xl, a text block md', () => {
    const doc = {
      version: 2,
      sections: [
        {
          id: 'sec1',
          role: 'content',
          rows: [
            {
              id: 'r1',
              blocks: [
                { id: 'h1', type: 'header', content: 'Title' },
                { id: 't1', type: 'text', content: 'Body' },
              ],
            },
          ],
        },
      ],
    } as unknown as FormDocument
    useFlowStore.setState({
      nodes: [
        {
          id: 'n1',
          type: 'userInteractionStep',
          position: { x: 0, y: 0 },
          data: { label: 'UI', stepType: 'userInteractionStep', inputs: [] },
        },
      ],
    } as never)
    useFormDocumentStore.getState().openForNode('n1', structuredClone(doc))
    useFormDocumentStore.getState().openContentEditor('h1')
    render(<ContentEditorDialog />)
    expect((screen.getByLabelText('Size') as HTMLSelectElement).value).toBe('xl')
    cleanup()
    useFormDocumentStore.getState().openContentEditor('t1')
    render(<ContentEditorDialog />)
    expect((screen.getByLabelText('Size') as HTMLSelectElement).value).toBe('md')
  })
})

// ── Task 8 (2026-12-12): full toolbar — inline size, underline, lists, links and notes ──

function editorOf(): Editor {
  return (document.querySelector('.ProseMirror') as TiptapEditorHTMLElement).editor!
}

/** Opens the dialog for `blockId`, waits for its text, and selects all of it. */
async function openAndSelect(blockId: string, text: string) {
  openFor(blockId)
  render(<ContentEditorDialog />)
  await waitFor(() => expect(screen.getByText(text)).not.toBeNull())
  await act(async () => {
    editorOf().commands.setTextSelection({ from: 1, to: 1 + text.length })
  })
}

describe('ContentEditorDialog toolbar', () => {
  beforeEach(() => useFormDocumentStore.getState().close())

  it('the toolbar has its controls in order', async () => {
    openFor('b2')
    render(<ContentEditorDialog />)
    const labels = [
      'Size',
      'Bold',
      'Italic',
      'Underline',
      'Strikethrough',
      'Open color picker',
      'Bullet list',
      'Numbered list',
      'Link',
      'Note',
      'Clear formatting',
      'Align left',
      'Align center',
      'Align right',
      'Insert parameter',
    ]
    const els = labels.map((l) => screen.getByLabelText(l))
    for (let i = 1; i < els.length; i++) {
      expect(els[i - 1].compareDocumentPosition(els[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }
  })

  it('with text selected, Size sets an inline size and leaves the block size alone', async () => {
    await openAndSelect('b2', 'hi')
    expect(screen.getByText('Selected text')).not.toBeNull()
    expect(screen.getByRole('option', { name: 'Same as block' })).not.toBeNull()
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Size'), { target: { value: 'lg' } })
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    const saved = findSavedBlock('b2') as { content: string; size?: string }
    expect(saved.content).toContain('data-size="lg"')
    expect(saved.size).toBeUndefined()
  })

  it('Same as block removes an inline size', async () => {
    openFor('b2')
    useFormDocumentStore.getState().updateBlock('b2', { content: '<span data-size="lg">hi</span>' } as never)
    render(<ContentEditorDialog />)
    await waitFor(() => expect(screen.getByText('hi')).not.toBeNull())
    await act(async () => {
      editorOf().commands.setTextSelection({ from: 1, to: 3 })
    })
    expect((screen.getByLabelText('Size') as HTMLSelectElement).value).toBe('lg')
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Size'), { target: { value: '' } })
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(findSavedBlock('b2').content).toBe('hi')
  })

  it('with nothing selected, Size changes the block size and not the content', async () => {
    openFor('b2')
    render(<ContentEditorDialog />)
    await waitFor(() => expect(screen.getByText('hi')).not.toBeNull())
    expect(screen.getByText('Whole block')).not.toBeNull()
    fireEvent.change(screen.getByLabelText('Size'), { target: { value: 'xl' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    const saved = findSavedBlock('b2') as { content: string; size?: string }
    expect(saved.size).toBe('xl')
    expect(saved.content).toBe('hi')
  })

  it('Underline writes <u>', async () => {
    await openAndSelect('b2', 'hi')
    await act(async () => {
      fireEvent.click(screen.getByLabelText('Underline'))
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(findSavedBlock('b2').content).toContain('<u>')
  })

  it('Bullet list writes <ul>', async () => {
    await openAndSelect('b2', 'hi')
    await act(async () => {
      fireEvent.click(screen.getByLabelText('Bullet list'))
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(findSavedBlock('b2').content).toContain('<ul>')
  })

  it('Clear formatting removes marks from the selection', async () => {
    openFor('b2')
    useFormDocumentStore.getState().updateBlock('b2', { content: '<strong><u>hi</u></strong>' } as never)
    render(<ContentEditorDialog />)
    await waitFor(() => expect(screen.getByText('hi')).not.toBeNull())
    await act(async () => {
      editorOf().commands.setTextSelection({ from: 1, to: 3 })
    })
    await act(async () => {
      fireEvent.click(screen.getByLabelText('Clear formatting'))
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(findSavedBlock('b2').content).toBe('hi')
  })

  it('Link is disabled with nothing selected and the caret outside a link', async () => {
    openFor('b2')
    render(<ContentEditorDialog />)
    await waitFor(() => expect(screen.getByText('hi')).not.toBeNull())
    expect((screen.getByLabelText('Link') as HTMLButtonElement).disabled).toBe(true)
  })

  it('Link + an address without a scheme + Apply writes an https link with no target', async () => {
    await openAndSelect('b2', 'hi')
    await act(async () => {
      fireEvent.click(screen.getByLabelText('Link'))
    })
    const field = screen.getByLabelText('Address') as HTMLInputElement
    expect(field.placeholder).toBe('https://')
    fireEvent.change(field, { target: { value: 'www.site.com' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Apply' }))
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    const content = findSavedBlock('b2').content
    expect(content).toContain('href="https://www.site.com"')
    expect(content).not.toContain('target=')
    expect(content).not.toContain('rel=')
  })

  it('Remove link on a link takes the link away', async () => {
    openFor('b2')
    useFormDocumentStore.getState().updateBlock('b2', { content: '<a href="https://a.b">hi</a>' } as never)
    render(<ContentEditorDialog />)
    await waitFor(() => expect(screen.getByText('hi')).not.toBeNull())
    await act(async () => {
      editorOf().commands.setTextSelection(2)
    })
    await act(async () => {
      fireEvent.click(screen.getByLabelText('Link'))
    })
    expect((screen.getByLabelText('Address') as HTMLInputElement).value).toBe('https://a.b')
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Remove link' }))
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(findSavedBlock('b2').content).toBe('hi')
  })

  it('Note + New note… + a title + Create adds the note and links the selection to it', async () => {
    await openAndSelect('b2', 'hi')
    await act(async () => {
      fireEvent.click(screen.getByLabelText('Note'))
    })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'New note…' }))
    })
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Guard' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Create' }))
    })
    const note = useFormDocumentStore
      .getState()
      .document.sections.find((s) => s.role === 'note' && (s as { title?: string }).title === 'Guard')
    expect(note).toBeDefined()
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(findSavedBlock('b2').content).toContain(`data-note="${note!.id}"`)
  })

  it('Cancel after New note… keeps the note and leaves the content unchanged', async () => {
    await openAndSelect('b2', 'hi')
    await act(async () => {
      fireEvent.click(screen.getByLabelText('Note'))
    })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'New note…' }))
    })
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Guard' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Create' }))
    })
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    const state = useFormDocumentStore.getState()
    expect(state.document.sections.some((s) => (s as { title?: string }).title === 'Guard')).toBe(true)
    expect(findSavedBlock('b2').content).toBe('hi')
    expect(state.contentEditorBlockId).toBeNull()
  })

  it('picking an existing note from the list links the selection to it', async () => {
    await openAndSelect('b2', 'hi')
    await act(async () => {
      fireEvent.click(screen.getByLabelText('Note'))
    })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Why' }))
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(findSavedBlock('b2').content).toBe('<a data-note="nt">hi</a>')
  })

  it('Edit note saves the content and puts that note on the canvas', async () => {
    openFor('b2')
    useFormDocumentStore.getState().updateBlock('b2', { content: '<a data-note="nt">hi</a> there' } as never)
    render(<ContentEditorDialog />)
    await waitFor(() => expect(screen.getByText('hi')).not.toBeNull())
    // An unsaved change first, so the test proves Edit note saved it.
    await act(async () => {
      const ed = editorOf()
      ed.commands.insertContentAt(ed.state.doc.content.size - 1, ' and more')
      ed.commands.setTextSelection(2)
    })
    await act(async () => {
      fireEvent.click(screen.getByLabelText('Note'))
    })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Edit note' }))
    })
    const state = useFormDocumentStore.getState()
    expect(findSavedBlock('b2').content).toBe('<a data-note="nt">hi</a> there and more')
    expect(state.activeNoteId).toBe('nt')
    expect(state.contentEditorBlockId).toBeNull()
  })

  it('Note is absent while editing a block inside a note', async () => {
    openFor('nb')
    render(<ContentEditorDialog />)
    await waitFor(() => expect(screen.getByText('in note')).not.toBeNull())
    expect(screen.queryByLabelText('Note')).toBeNull()
    expect(screen.getByLabelText('Link')).not.toBeNull()
  })

  it('the editing area draws with the block look on the form surface', async () => {
    openFor('b5')
    render(<ContentEditorDialog />)
    await waitFor(() => expect(screen.getByText('Head')).not.toBeNull())
    const area = screen.getByTestId('content-editor-area')
    expect(area.className).toContain('tfk-heading')
    expect(area.className).toContain('tfk-bold')
    expect(area.style.fontSize).toBe('var(--form-type-size-xl)')
  })
})

// ── Final fix wave (2026-12-12): D2 link colour, D5 dangling note links, D7 trailing paragraph, D8 swatch ──

describe('ContentEditorDialog final fixes', () => {
  beforeEach(() => useFormDocumentStore.getState().close())

  it('D2: the editing area draws links in the readable form link colour', async () => {
    openFor('b2')
    render(<ContentEditorDialog />)
    await waitFor(() => expect(screen.getByText('hi')).not.toBeNull())
    expect(screen.getByTestId('content-editor-area').style.getPropertyValue('--form-color-link')).toBe(FORM_LINK_COLOR)
  })

  it('D5: Save unlinks a note link to a note this form does not have (pasted from another form)', async () => {
    openFor('b2')
    useFormDocumentStore.getState().updateBlock('b2', {
      content: '<p>See <a data-note="other-form-note">x</a> and <a data-note="nt">y</a></p><p>z</p>',
    } as never)
    render(<ContentEditorDialog />)
    await waitFor(() => expect(screen.getByText('z')).not.toBeNull())
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    const saved = findSavedBlock('b2').content
    expect(saved).not.toContain('other-form-note')
    expect(saved).toContain('See x and ')
    expect(saved).toContain('<a data-note="nt">y</a>')
  })

  it('D7: Save drops trailing empty paragraphs after a list, and keeps a blank line in the middle', async () => {
    openFor('b2')
    useFormDocumentStore.getState().updateBlock('b2', {
      content: '<p>Check:</p><p></p><ul><li><p>Guard fitted</p></li><li><p>Area clear</p></li></ul>',
    } as never)
    render(<ContentEditorDialog />)
    await waitFor(() => expect(screen.getByText('Area clear')).not.toBeNull())
    // TipTap's trailing node puts an empty paragraph after the list.
    expect(editorOf().getHTML().endsWith('</ul><p></p>')).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(findSavedBlock('b2').content).toBe(
      '<p>Check:</p><p></p><ul><li><p>Guard fitted</p></li><li><p>Area clear</p></li></ul>',
    )
  })

  it('D8: the colour swatch shows the selection colour while text is selected, the block colour otherwise', async () => {
    await openAndSelect('b2', 'hi')
    const swatch = () => screen.getByLabelText('Open color picker') as HTMLButtonElement
    fireEvent.click(swatch())
    await act(async () => {
      fireEvent.click(screen.getByLabelText('Select color #ef4444'))
    })
    expect(swatch().style.background).toBe('rgb(239, 68, 68)')
    await act(async () => {
      editorOf().commands.setTextSelection(1)
    })
    // Nothing selected: the swatch is the whole-block colour again (the block has none: default).
    expect(swatch().style.background).toBe('rgb(30, 41, 59)')
    expect((findSavedBlock('b2') as { color?: string }).color).toBeUndefined()
  })
})

// ── Task 18 (2026-12-12): the size of selected text is stored per device tab ──

describe('ContentEditorDialog selected-text size per device', () => {
  beforeEach(() => useFormDocumentStore.getState().close())

  const sizeSelect = () => screen.getByLabelText('Size') as HTMLSelectElement
  const choose = async (v: string) => {
    await act(async () => {
      fireEvent.change(sizeSelect(), { target: { value: v } })
    })
  }
  const tab = async (bp: 'base' | 'tablet' | 'phone') => {
    await act(async () => {
      useFormDocumentStore.getState().setActiveBreakpoint(bp)
    })
  }

  it('Phone stores data-size-phone only; Desktop keeps it; clearing on Phone removes only the phone value', async () => {
    openFor('b2')
    useFormDocumentStore.getState().setActiveBreakpoint('phone')
    render(<ContentEditorDialog />)
    await waitFor(() => expect(screen.getByText('hi')).not.toBeNull())
    await act(async () => {
      editorOf().commands.setTextSelection({ from: 1, to: 3 })
    })
    await choose('md')
    expect(editorOf().getHTML()).toBe('<p><span data-size-phone="md">hi</span></p>')
    expect(sizeSelect().value).toBe('md')

    await tab('base')
    expect(sizeSelect().value).toBe('')
    expect((sizeSelect().selectedOptions[0] as HTMLOptionElement).textContent).toBe('Same as block')
    await choose('xl')
    expect(editorOf().getHTML()).toBe('<p><span data-size="xl" data-size-phone="md">hi</span></p>')

    await tab('tablet')
    expect(sizeSelect().value).toBe('xl')
    expect(screen.getByText('(from Desktop)')).not.toBeNull()

    await tab('phone')
    expect(sizeSelect().value).toBe('md')
    await choose('')
    expect(sizeSelect().value).toBe('xl')
    expect(screen.getByText('(from Desktop)')).not.toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(findSavedBlock('b2').content).toBe('<span data-size="xl">hi</span>')
  })

  it('Phone inherits from Tablet when Tablet has a value', async () => {
    openFor('b2')
    useFormDocumentStore.getState().updateBlock('b2', {
      content: '<span data-size="xl" data-size-tablet="lg">hi</span>',
    } as never)
    useFormDocumentStore.getState().setActiveBreakpoint('phone')
    render(<ContentEditorDialog />)
    await waitFor(() => expect(screen.getByText('hi')).not.toBeNull())
    await act(async () => {
      editorOf().commands.setTextSelection({ from: 1, to: 3 })
    })
    expect(sizeSelect().value).toBe('lg')
    expect(screen.getByText('(from Tablet)')).not.toBeNull()
  })

  it('setting a size on part of a span keeps the other devices values on that part', async () => {
    openFor('b2')
    useFormDocumentStore.getState().updateBlock('b2', {
      content: '<span data-size-phone="sm">hi there</span>',
    } as never)
    render(<ContentEditorDialog />)
    await waitFor(() => expect(screen.getByText('hi there')).not.toBeNull())
    await act(async () => {
      editorOf().commands.setTextSelection({ from: 1, to: 3 })
    })
    await choose('lg')
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(findSavedBlock('b2').content).toBe(
      '<span data-size="lg" data-size-phone="sm">hi</span><span data-size-phone="sm"> there</span>',
    )
  })

  it('Same as block on Desktop removes only the desktop value; a span with no value left is dropped', async () => {
    openFor('b2')
    useFormDocumentStore.getState().updateBlock('b2', {
      content: '<span data-size="lg" data-size-tablet="sm">hi</span> <span data-size="xl">yo</span>',
    } as never)
    render(<ContentEditorDialog />)
    await waitFor(() => expect(screen.getByText('yo')).not.toBeNull())
    await act(async () => {
      editorOf().commands.setTextSelection({ from: 1, to: 7 })
    })
    await choose('')
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(findSavedBlock('b2').content).toBe('<span data-size-tablet="sm">hi</span> yo')
  })

  it('existing desktop-only content is unchanged by open and Save', async () => {
    openFor('b2')
    useFormDocumentStore.getState().updateBlock('b2', { content: 'a <span data-size="lg">big</span> b' } as never)
    useFormDocumentStore.getState().setActiveBreakpoint('phone')
    render(<ContentEditorDialog />)
    await waitFor(() => expect(screen.getByText('big')).not.toBeNull())
    await act(async () => {
      editorOf().commands.setTextSelection({ from: 3, to: 6 })
    })
    expect(sizeSelect().value).toBe('lg')
    expect(screen.getByText('(from Desktop)')).not.toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(findSavedBlock('b2').content).toBe('a <span data-size="lg">big</span> b')
  })

  it('open and Save keep all three attributes, around a token and inside text with a note link', async () => {
    const content =
      'Lot <span data-size="lg" data-size-tablet="md" data-size-phone="sm">{{Lot}} big</span> <a data-note="nt">why</a>'
    openFor('b2', [{ id: 'oid-1', name: 'Lot' }])
    useFormDocumentStore.getState().updateBlock('b2', { content } as never)
    render(<ContentEditorDialog />)
    await waitFor(() => expect(screen.getByText('why')).not.toBeNull())
    const docBefore = useFormDocumentStore.getState().document
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(findSavedBlock('b2').content).toBe(content)
    expect(useFormDocumentStore.getState().document).toBe(docBefore)
  })

  it('the editing area follows the device tab and draws that tab s selected-text sizes', async () => {
    openFor('b2')
    useFormDocumentStore.getState().setActiveBreakpoint('tablet')
    render(<ContentEditorDialog />)
    await waitFor(() => expect(screen.getByText('hi')).not.toBeNull())
    const area = screen.getByTestId('content-editor-area')
    expect(area.getAttribute('data-device')).toBe('tablet')
    const css = Array.from(document.querySelectorAll('style'))
      .map((s) => s.textContent ?? '')
      .join('\n')
    const tabletRule = '.tfk-content-editor-area[data-device="tablet"] [data-size-tablet="md"]'
    const phoneTablet = '.tfk-content-editor-area[data-device="phone"] [data-size-tablet="md"]'
    const phoneRule = '.tfk-content-editor-area[data-device="phone"] [data-size-phone="md"]'
    expect(css).toContain(tabletRule)
    // Phone inherits a tablet value, and its own value is declared after so it wins.
    expect(css.indexOf(phoneTablet)).toBeGreaterThan(-1)
    expect(css.indexOf(phoneRule)).toBeGreaterThan(css.indexOf(phoneTablet))
    await tab('phone')
    expect(screen.getByTestId('content-editor-area').getAttribute('data-device')).toBe('phone')
  })
})
