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
import DOMPurify from 'dompurify'
import { sanitizeHtml } from '../sanitize'

const notes = new Set(['n1'])

function q(html: string, selector: string): Element {
  const t = document.createElement('template')
  t.innerHTML = html
  const el = t.content.querySelector(selector)
  if (!el) throw new Error(`no ${selector} in ${html}`)
  return el
}

describe('sanitizeHtml link pass', () => {
  it('web link gets a new tab', () => {
    const a = q(sanitizeHtml('<a href="https://sop.example/114">SOP</a>'), 'a')
    expect(a.getAttribute('href')).toBe('https://sop.example/114')
    expect(a.getAttribute('target')).toBe('_blank')
    expect(a.getAttribute('rel')).toBe('noopener noreferrer')
  })

  it('a stored target is replaced', () => {
    const a = q(sanitizeHtml('<a href="https://sop.example" target="_self">SOP</a>'), 'a')
    expect(a.getAttribute('target')).toBe('_blank')
    expect(a.getAttribute('rel')).toBe('noopener noreferrer')
  })

  it('records whether DOMPurify itself keeps a stored target', () => {
    const raw = DOMPurify.sanitize('<a href="https://x.y" target="_self">t</a>', { USE_PROFILES: { html: true } })
    // Fact recorded in the task report: with the html profile DOMPurify drops target.
    expect(raw.includes('target')).toBe(false)
  })

  it.each(['javascript:alert(1)', 'www.site.com/sop', '/docs/sop.pdf', 'data:text/html,x', ' JaVaScRiPt:alert(1)'])(
    'href %s is unwrapped, text stays',
    (href) => {
      const out = sanitizeHtml(`<a href="${href}">SOP</a>`)
      expect(out).not.toContain('<a')
      expect(out).not.toContain('href')
      expect(out).toBe('SOP')
    },
  )

  it('an unsafe href around inner markup keeps the markup', () => {
    expect(sanitizeHtml('<a href="javascript:x"><strong>b</strong></a>')).toBe('<strong>b</strong>')
  })

  it('a bare anchor becomes text', () => {
    expect(sanitizeHtml('<a>text</a>')).toBe('text')
  })

  it('a dropped href leaves no target or rel behind', () => {
    const out = sanitizeHtml('<a href="javascript:alert(1)" target="_blank" rel="noopener">SOP</a>')
    expect(out).not.toContain('target')
    expect(out).not.toContain('rel')
    expect(out).not.toContain('<a')
  })

  it('mailto is kept', () => {
    const a = q(sanitizeHtml('<a href="mailto:a@b.example">mail</a>'), 'a')
    expect(a.getAttribute('href')).toBe('mailto:a@b.example')
    expect(a.getAttribute('target')).toBe('_blank')
  })

  it('an href with leading whitespace and an https scheme is kept', () => {
    const a = q(sanitizeHtml('<a href="  HTTPS://x.example">x</a>'), 'a')
    expect(a.hasAttribute('href')).toBe(true)
  })

  it('note link becomes a button', () => {
    const a = q(sanitizeHtml('<a data-note="n1">coupling</a>', { noteIds: notes }), 'a')
    expect(a.getAttribute('role')).toBe('button')
    expect(a.getAttribute('tabindex')).toBe('0')
    expect(a.classList.contains('tfk-note-link')).toBe(true)
    expect(a.hasAttribute('href')).toBe(false)
    expect(a.getAttribute('data-note')).toBe('n1')
  })

  it('note link with an href loses the href and target', () => {
    const a = q(sanitizeHtml('<a href="https://x.example" target="_blank" data-note="n1">c</a>', { noteIds: notes }), 'a')
    expect(a.hasAttribute('href')).toBe(false)
    expect(a.hasAttribute('target')).toBe(false)
    expect(a.getAttribute('role')).toBe('button')
  })

  it('unknown note id becomes plain text', () => {
    expect(sanitizeHtml('<a data-note="zzz"><strong>b</strong></a>', { noteIds: notes })).toBe('<strong>b</strong>')
  })

  it('a note id that is not a note (no noteIds match) is plain text, even with an href', () => {
    const out = sanitizeHtml('<a href="https://x.example" data-note="step-1">go</a>', { noteIds: notes })
    expect(out).toBe('go')
  })

  it('note link with no noteIds option becomes plain text', () => {
    expect(sanitizeHtml('<a data-note="n1">c</a>')).toBe('c')
  })

  it('note link with an empty noteIds set becomes plain text', () => {
    expect(sanitizeHtml('<a data-note="n1">c</a>', { noteIds: new Set() })).toBe('c')
  })

  it('data-size keeps the seven steps and drops others', () => {
    for (const s of ['xs', 'sm', 'md', 'lg', 'xl', '2xl', '3xl']) {
      expect(q(sanitizeHtml(`<span data-size="${s}">t</span>`), 'span').getAttribute('data-size')).toBe(s)
    }
    const huge = q(sanitizeHtml('<span data-size="huge">t</span>'), 'span')
    expect(huge.hasAttribute('data-size')).toBe(false)
    expect(huge.textContent).toBe('t')
  })

  it('data-size-tablet and data-size-phone keep the seven steps and drop others', () => {
    for (const s of ['xs', 'sm', 'md', 'lg', 'xl', '2xl', '3xl']) {
      const span = q(sanitizeHtml(`<span data-size-tablet="${s}" data-size-phone="${s}">t</span>`), 'span')
      expect(span.getAttribute('data-size-tablet')).toBe(s)
      expect(span.getAttribute('data-size-phone')).toBe(s)
    }
    const onlyPhone = q(sanitizeHtml('<span data-size-phone="sm">t</span>'), 'span')
    expect(onlyPhone.getAttribute('data-size-phone')).toBe('sm')
  })

  it('an invalid per-device size is dropped and the valid ones on the same span are kept', () => {
    const span = q(sanitizeHtml('<span data-size="lg" data-size-tablet="huge" data-size-phone="sm">t</span>'), 'span')
    expect(span.getAttribute('data-size')).toBe('lg')
    expect(span.hasAttribute('data-size-tablet')).toBe(false)
    expect(span.getAttribute('data-size-phone')).toBe('sm')
    const allBad = q(sanitizeHtml('<span data-size="x" data-size-tablet="y" data-size-phone="">t</span>'), 'span')
    expect(Array.from(allBad.attributes).map((a) => a.name)).toEqual([])
    expect(allBad.textContent).toBe('t')
  })

  it('existing desktop-only content is unchanged', () => {
    expect(sanitizeHtml('a <span data-size="lg">big</span> b')).toBe('a <span data-size="lg">big</span> b')
  })

  it('script and handlers still never survive', () => {
    const a = sanitizeHtml('<img src=x onerror=alert(1)><a href="https://x.example" onclick="x()">k</a><script>alert(1)</script>')
    expect(a).not.toContain('onerror')
    expect(a).not.toContain('onclick')
    expect(a).not.toContain('<script')
    expect(a).toContain('https://x.example')
  })

  it('a quote-breaking href yields no onmouseover attribute', () => {
    const out = sanitizeHtml('<a href="https://x.y/&quot; onmouseover=&quot;alert(1)">x</a>')
    const a = q(out, 'a')
    expect(a.hasAttribute('onmouseover')).toBe(false)
    expect(Array.from(a.attributes).map((x) => x.name).sort()).toEqual(['href', 'rel', 'target'])
  })

  it('form, area and map elements are removed and their text kept', () => {
    const out = sanitizeHtml(
      '<form action="https://evil.example/go"><button>Send</button> form text</form>' +
        '<map name="m"><area shape="rect" coords="0,0,9,9" href="https://evil.example/a">map text</map>',
    )
    expect(out).not.toContain('<form')
    expect(out).not.toContain('action')
    expect(out).not.toContain('<map')
    expect(out).not.toContain('<area')
    expect(out).not.toContain('evil.example')
    expect(out).toContain('form text')
    expect(out).toContain('map text')
  })

  it('a token link is unwrapped by default', () => {
    expect(sanitizeHtml('<a href="{{SopUrl}}">site procedure</a>')).toBe('site procedure')
  })

  it('keepTokenLinks: a token link is kept as an inert styled link with no href', () => {
    const a = q(sanitizeHtml('<a href="{{SopUrl}}">site procedure</a>', { keepTokenLinks: true }), 'a')
    expect(a.hasAttribute('href')).toBe(false)
    expect(a.hasAttribute('target')).toBe(false)
    expect(a.hasAttribute('rel')).toBe(false)
    expect(a.hasAttribute('tabindex')).toBe(false)
    expect(a.hasAttribute('role')).toBe(false)
    expect(a.classList.contains('tfk-token-link')).toBe(true)
    expect(a.textContent).toBe('site procedure')
  })

  it('keepTokenLinks: any href containing {{ is kept inert', () => {
    const a = q(sanitizeHtml('<a href="https://x.example/{{Path}}">p</a>', { keepTokenLinks: true }), 'a')
    expect(a.hasAttribute('href')).toBe(false)
    expect(a.classList.contains('tfk-token-link')).toBe(true)
  })

  it('keepTokenLinks: ordinary links and unsafe links are unchanged', () => {
    const a = q(sanitizeHtml('<a href="https://sop.example">SOP</a>', { keepTokenLinks: true }), 'a')
    expect(a.getAttribute('href')).toBe('https://sop.example')
    expect(a.getAttribute('target')).toBe('_blank')
    expect(a.classList.contains('tfk-token-link')).toBe(false)
    expect(sanitizeHtml('<a href="javascript:alert(1)">x</a>', { keepTokenLinks: true })).toBe('x')
  })

  it('one-argument callers keep working on plain markup', () => {
    expect(sanitizeHtml('<p>hi <em>there</em></p>')).toBe('<p>hi <em>there</em></p>')
  })
})
