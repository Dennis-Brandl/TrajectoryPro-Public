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
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { render } from '@testing-library/react'
import { FormDocumentView } from '../FormDocumentView'
import type { FormDocument } from '@mission/form-schema'

function docWith(blocks: FormDocument['sections'][0]['rows'][0]['blocks']): FormDocument {
  return { version: 2, sections: [{ id: 's1', role: 'content', rows: [{ id: 'r1', blocks }] }] }
}

describe('text and header blocks', () => {
  it('renders sanitized HTML: formatting kept, scripts and event handlers stripped', () => {
    const { container } = render(
      <FormDocumentView
        document={docWith([
          { id: 'b1', type: 'text', content: '<p>Keep <b>bold</b></p><img src="x" onerror="alert(1)"><script>evil()</script>' },
        ])}
      />,
    )
    const block = container.querySelector('[data-block-id="b1"]')!
    expect(block.querySelector('b')).not.toBeNull()
    expect(block.querySelector('script')).toBeNull()
    const img = block.querySelector('img')
    expect(img?.getAttribute('onerror') ?? null).toBeNull()
  })

  it('applies size, weight, align classes and color style', () => {
    const { container } = render(
      <FormDocumentView
        document={docWith([
          { id: 'b1', type: 'text', content: 'x', size: 'lg', fontWeight: 'bold', align: 'center', color: '#ff0000' },
        ])}
      />,
    )
    const el = container.querySelector('[data-block-id="b1"] .tfk-text')!
    expect(el.className).toContain('tfk-size-lg')
    expect(el.className).toContain('tfk-bold')
    expect(el.className).toContain('tfk-text-center')
    expect((el as HTMLElement).style.color).toBe('rgb(255, 0, 0)')
  })

  it('header renders an h2 with heading class, default size xl and bold', () => {
    const { container } = render(
      <FormDocumentView document={docWith([{ id: 'b1', type: 'header', content: 'Title' }])} />,
    )
    const h2 = container.querySelector('[data-block-id="b1"] h2')!
    expect(h2).not.toBeNull()
    expect(h2.className).toContain('tfk-heading')
    expect(h2.className).toContain('tfk-size-xl')
    expect(h2.className).toContain('tfk-bold')
    expect(h2.textContent).toBe('Title')
  })
})

describe('per-device size classes', () => {
  it('radio with sizeAt.phone gets base and phone classes only', () => {
    const doc: FormDocument = {
      version: 2,
      sections: [{ id: 's', role: 'content', rows: [{ id: 'r', blocks: [
        { id: 'q', type: 'radio', label: 'Q', fieldName: 'q', options: [{ value: 'a', label: 'A' }], size: 'lg', sizeAt: { phone: 'sm' } } as never,
      ] }] }],
    }
    const { container } = render(<FormDocumentView document={doc} />)
    const fs = container.querySelector('fieldset')!
    expect(fs.classList.contains('tfk-size-lg')).toBe(true)
    expect(fs.classList.contains('tfk-size-phone-sm')).toBe(true)
    expect(fs.className).not.toMatch(/tfk-size-tablet/)
  })
})

describe('inline sizes, links and notes', () => {
  const css = readFileSync(resolve(__dirname, '../controls.css'), 'utf8')
  const noteDoc = (content: string, type: 'text' | 'header' = 'text', withNote = true): FormDocument => ({
    version: 2,
    sections: [
      { id: 's1', role: 'content', rows: [{ id: 'r1', blocks: [{ id: 'b1', type, content } as never] }] },
      ...(withNote
        ? [{ id: 'n1', role: 'note' as const, title: 'Why', rows: [{ id: 'nr', blocks: [{ id: 'nb', type: 'text' as const, content: 'Because' }] }] }]
        : []),
    ],
  })

  it('keeps data-size on an inline span in text and header blocks', () => {
    for (const type of ['text', 'header'] as const) {
      const { container, unmount } = render(
        <FormDocumentView document={noteDoc('a <span data-size="xl">big</span>', type, false)} />,
      )
      expect(container.querySelector('[data-block-id="b1"] span')?.getAttribute('data-size')).toBe('xl')
      unmount()
    }
  })

  it('a note link to an existing note section becomes a button-like link', () => {
    const { container } = render(<FormDocumentView document={noteDoc('see <a data-note="n1">why</a>')} />)
    const a = container.querySelector('[data-block-id="b1"] a')!
    expect(a.className).toContain('tfk-note-link')
    expect(a.getAttribute('role')).toBe('button')
    expect(a.getAttribute('tabindex')).toBe('0')
  })

  it('a note link whose note is missing renders as plain text', () => {
    const { container } = render(<FormDocumentView document={noteDoc('see <a data-note="gone">why</a>')} />)
    expect(container.querySelector('[data-block-id="b1"] a')).toBeNull()
    expect(container.querySelector('[data-block-id="b1"]')!.textContent).toContain('see why')
  })

  it('header note links also resolve', () => {
    const { container } = render(<FormDocumentView document={noteDoc('<a data-note="n1">T</a>', 'header')} />)
    expect(container.querySelector('[data-block-id="b1"] h2 a')?.className).toContain('tfk-note-link')
  })

  it('web links open a new tab', () => {
    const { container } = render(
      <FormDocumentView document={noteDoc('<a href="https://example.com">x</a>', 'text', false)} />,
    )
    const a = container.querySelector('[data-block-id="b1"] a')!
    expect(a.getAttribute('target')).toBe('_blank')
  })

  it('authored colour survives with the link nested either way, and the stylesheet handles both', () => {
    const inner = '<a href="https://example.com"><span style="color:#b91c1c">x</span></a>'
    const outer = '<span style="color:#b91c1c"><a href="https://example.com">x</a></span>'
    for (const html of [inner, outer]) {
      const { container, unmount } = render(<FormDocumentView document={noteDoc(html, 'text', false)} />)
      const span = container.querySelector('[data-block-id="b1"] span') as HTMLElement
      expect(span.style.color).not.toBe('')
      expect(container.querySelector('[data-block-id="b1"] a')).not.toBeNull()
      unmount()
    }
    expect(css).toContain('.tfk-text a [style*="color"]')
    expect(css).toContain('.tfk-text [style*="color"] > a { color: inherit; }')
    expect(css).toContain('.tfk-heading [style*="color"] > a { color: inherit; }')
  })

  it('the stylesheet sizes every inline step and styles links', () => {
    for (const step of ['xs', 'sm', 'md', 'lg', 'xl', '2xl', '3xl']) {
      expect(css).toContain(`.tfk-text [data-size="${step}"]`)
      expect(css).toContain(`.tfk-heading [data-size="${step}"]`)
    }
    expect(css).toContain('a.tfk-note-link')
    expect(css).toContain('.tfk-text a:focus-visible')
  })

  it('the stylesheet gives lists in text and header blocks their markers back under a reset', () => {
    const rule = (selector: string) => {
      const start = css.indexOf(selector)
      expect(start, selector).toBeGreaterThanOrEqual(0)
      return css.slice(start, css.indexOf('}', start))
    }
    const ul = rule('.tfk-text ul, .tfk-heading ul {')
    expect(ul).toContain('list-style: disc')
    expect(ul).toContain('padding-inline-start: 1.5em')
    expect(ul).toContain('margin: 0')
    const ol = rule('.tfk-text ol, .tfk-heading ol {')
    expect(ol).toContain('list-style: decimal')
    expect(ol).toContain('padding-inline-start: 1.5em')
    expect(ol).toContain('margin: 0')
    expect(rule('.tfk-text ul ul, .tfk-heading ul ul {')).toContain('list-style: circle')
    expect(rule('.tfk-text li > p, .tfk-heading li > p {')).toContain('margin: 0')
  })
})
