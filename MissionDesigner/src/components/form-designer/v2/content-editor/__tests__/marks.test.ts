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
import { describe, it, expect, afterEach } from 'vitest'
import { Editor } from '@tiptap/core'
import { contentEditorExtensions } from '../ContentEditorDialog'
import { normalizeLinkInput } from '../LinkPopover'
import { tokensToSpans, spansToTokens } from '@/lib/form-document/param-tokens'

let editor: Editor | null = null
afterEach(() => {
  editor?.destroy()
  editor = null
})

/** Load HTML the way the dialog does and return what Save would read back. */
function roundTrip(html: string): string {
  editor = new Editor({ extensions: contentEditorExtensions(), content: tokensToSpans(html) })
  return spansToTokens(editor.getHTML())
}

function parse(html: string): HTMLElement {
  const div = document.createElement('div')
  div.innerHTML = html
  return div
}

describe('content editor marks', () => {
  it('an inline size span round-trips', () => {
    const out = parse(roundTrip('<span data-size="lg">x</span>'))
    const span = out.querySelector('span[data-size]')
    expect(span?.getAttribute('data-size')).toBe('lg')
    expect(span?.textContent).toBe('x')
  })

  it('a note link round-trips as a note link, not a web link', () => {
    editor = new Editor({ extensions: contentEditorExtensions(), content: '<a data-note="n1">x</a>' })
    const marks = editor.state.doc.firstChild!.firstChild!.marks.map((m) => m.type.name)
    expect(marks).toEqual(['noteLink'])
    const a = parse(editor.getHTML()).querySelector('a')!
    expect(a.getAttribute('data-note')).toBe('n1')
    expect(a.hasAttribute('href')).toBe(false)
  })

  it('a web link round-trips with no target or rel', () => {
    const a = parse(roundTrip('<a href="https://sop.example/114">x</a>')).querySelector('a')!
    expect(a.getAttribute('href')).toBe('https://sop.example/114')
    expect(a.hasAttribute('target')).toBe(false)
    expect(a.hasAttribute('rel')).toBe(false)
  })

  it('a {{Name}} token as the whole href survives the dialog boundary', () => {
    const out = roundTrip('<a href="{{SopUrl}}">x</a>')
    const a = parse(out).querySelector('a')!
    expect(a.getAttribute('href')).toBe('{{SopUrl}}')
    expect(a.textContent).toBe('x')
    expect(out).not.toContain('data-param-token')
  })

  it('colour and size on the same text carry both', () => {
    editor = new Editor({ extensions: contentEditorExtensions(), content: '<p>ab</p>' })
    editor.chain().setTextSelection({ from: 1, to: 3 }).setColor('#b91c1c').setInlineSize('lg').run()
    const spans = Array.from(parse(editor.getHTML()).querySelectorAll('span'))
    expect(spans.length === 1 || spans.length === 2).toBe(true)
    expect(spans.some((s) => s.getAttribute('data-size') === 'lg')).toBe(true)
    expect(spans.some((s) => s.style.color !== '')).toBe(true)
    // Both wrap the same text.
    for (const s of spans) expect(s.textContent).toBe('ab')
  })

  it('unsetInlineSize removes the size', () => {
    editor = new Editor({ extensions: contentEditorExtensions(), content: '<p><span data-size="lg">ab</span></p>' })
    editor.chain().setTextSelection({ from: 1, to: 3 }).unsetInlineSize().run()
    expect(editor.getHTML()).not.toContain('data-size')
  })

  it('a web link keeps only its href: target, rel, class and title are never stored', () => {
    const a = parse(
      roundTrip('<a href="https://x.y" target="_blank" rel="noopener" class="y" title="t">x</a>'),
    ).querySelector('a')!
    expect(a.getAttributeNames()).toEqual(['href'])
    expect(a.getAttribute('href')).toBe('https://x.y')
  })

  it('an address with another scheme or none is not a link after load and save; its text stays', () => {
    for (const href of ['ftp://x', '/docs/a.pdf', 'tel:123']) {
      const out = roundTrip(`<p>see <a href="${href}">doc</a></p>`)
      expect(out).not.toContain('<a')
      expect(out).toContain('see doc')
      editor?.destroy()
      editor = null
    }
  })

  it('an address that is or contains a {{Name}} token stays a link', () => {
    for (const href of ['{{SopUrl}}', 'https://{{Host}}/a', 'mailto:a@b.c', 'HTTP://x.y']) {
      const a = parse(roundTrip(`<a href="${href}">x</a>`)).querySelector('a')
      expect(a?.getAttribute('href')).toBe(href)
      editor?.destroy()
      editor = null
    }
  })

  it('an unknown size value is not kept', () => {
    expect(roundTrip('<span data-size="huge">x</span>')).not.toContain('data-size')
  })
})

describe('tokensToSpans leaves attributes alone', () => {
  it('converts text-run tokens but not a token inside an href', () => {
    const out = tokensToSpans('<a href="{{SopUrl}}">See {{Lot}}</a>')
    expect(out).toContain('href="{{SopUrl}}"')
    expect(out).toContain('<span data-param-token="Lot">')
    expect(out).not.toContain('data-param-token="SopUrl"')
  })
})

describe('normalizeLinkInput', () => {
  it('adds https:// to an address without a scheme', () => {
    expect(normalizeLinkInput('www.site.com')).toBe('https://www.site.com')
  })
  it('leaves mailto:, http(s): and {{…}} alone', () => {
    expect(normalizeLinkInput('mailto:a@b.c')).toBe('mailto:a@b.c')
    expect(normalizeLinkInput('{{SopUrl}}')).toBe('{{SopUrl}}')
    expect(normalizeLinkInput('http://x.y')).toBe('http://x.y')
    expect(normalizeLinkInput('HTTPS://x.y')).toBe('HTTPS://x.y')
  })
  it('returns null for blank input', () => {
    expect(normalizeLinkInput('  ')).toBeNull()
    expect(normalizeLinkInput('')).toBeNull()
  })
})
