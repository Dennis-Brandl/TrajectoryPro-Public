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
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { BREAKPOINTS } from '@mission/form-tokens'

const cssPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../layout.css')

describe('layout.css breakpoint boundaries', () => {
  it('container-query widths derive from BREAKPOINTS (tablet tier = desktopMin-1, phone tier = tabletMin-1)', () => {
    const css = readFileSync(cssPath, 'utf8')
    expect(css).toContain(`(max-width: ${BREAKPOINTS.desktopMinPx - 1}px)`)
    expect(css).toContain(`(max-width: ${BREAKPOINTS.tabletMinPx - 1}px)`)
  })
})

describe('layout.css button alignment', () => {
  it('Align places a button horizontally in its cell: start left, center middle, end right', () => {
    const css = readFileSync(cssPath, 'utf8')
    expect(css).toMatch(/\[data-block-type='button'\]\.tfk-align-start\s*\{[^}]*text-align:\s*left/)
    expect(css).toMatch(/\[data-block-type='button'\]\.tfk-align-center\s*\{[^}]*text-align:\s*center/)
    expect(css).toMatch(/\[data-block-type='button'\]\.tfk-align-end\s*\{[^}]*text-align:\s*right/)
  })
})

describe('layout.css image alignment', () => {
  const css = readFileSync(cssPath, 'utf8')

  it('Align places an image box horizontally in its cell: start left, center middle, end right', () => {
    expect(css).toMatch(/\[data-block-type='image'\]\.tfk-align-start \.tfk-media\s*\{[^}]*margin-inline:\s*0 auto/)
    expect(css).toMatch(/\[data-block-type='image'\]\.tfk-align-center \.tfk-media\s*\{[^}]*margin-inline:\s*auto/)
    expect(css).toMatch(/\[data-block-type='image'\]\.tfk-align-end \.tfk-media\s*\{[^}]*margin-inline:\s*auto 0/)
  })

  it('Align also places a Contain picture inside a box wider than the picture', () => {
    expect(css).toMatch(/\[data-block-type='image'\]\.tfk-align-start \.tfk-fit-contain > img\s*\{[^}]*object-position:\s*left/)
    expect(css).toMatch(/\[data-block-type='image'\]\.tfk-align-center \.tfk-fit-contain > img\s*\{[^}]*object-position:\s*center/)
    expect(css).toMatch(/\[data-block-type='image'\]\.tfk-align-end \.tfk-fit-contain > img\s*\{[^}]*object-position:\s*right/)
  })
})

describe('controls.css text alignment past the line-length cap', () => {
  const css = readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../controls.css'), 'utf8')

  it('moves the capped text box with its alignment, so Center means the center of the cell', () => {
    expect(css).toMatch(/\.tfk-text\.tfk-text-center\s*\{[^}]*margin-inline:\s*auto/)
    expect(css).toMatch(/\.tfk-text\.tfk-text-right\s*\{[^}]*margin-inline:\s*auto 0/)
  })
})

describe('controls.css per-device image scale', () => {
  const css = readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../controls.css'), 'utf8')
  const SCALED = /\.tfk-media-scaled\s*\{\s*width:\s*([^;]+);/g
  const widths = [...css.matchAll(SCALED)].map((m) => m[1]!.trim())

  it('falls back phone to tablet to desktop to 100%, in that order of rules', () => {
    expect(widths).toEqual([
      'var(--tfk-scale-base, 100%)',
      'var(--tfk-scale-tablet, var(--tfk-scale-base, 100%))',
      'var(--tfk-scale-phone, var(--tfk-scale-tablet, var(--tfk-scale-base, 100%)))',
    ])
  })
})

describe('controls.css per-device size classes', () => {
  const css = readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../controls.css'), 'utf8')
  const tokens = ['xs', 'sm', 'md', 'lg', 'xl', '2xl', '3xl']
  const tabletAt = css.indexOf('@container tfk (max-width: 1023px)')
  const phoneAt = css.indexOf('@container tfk (max-width: 599px)')

  it('has a tablet block and a phone block, phone after tablet', () => {
    expect(tabletAt).toBeGreaterThan(-1)
    expect(phoneAt).toBeGreaterThan(tabletAt)
  })
  it.each(tokens)('token %s has tablet and phone rules inside the right queries', (t) => {
    const tabletRule = css.indexOf(`.tfk-size-tablet-${t} `)
    const phoneRule = css.indexOf(`.tfk-size-phone-${t} `)
    expect(tabletRule).toBeGreaterThan(tabletAt)
    expect(tabletRule).toBeLessThan(phoneAt)
    expect(phoneRule).toBeGreaterThan(phoneAt)
  })
  it('base .tfk-size-* rules come before the tablet override block', () => {
    for (const t of tokens) {
      const base = css.indexOf(`.tfk-size-${t} `)
      expect(base).toBeGreaterThan(-1)
      expect(base).toBeLessThan(tabletAt)
    }
  })
  it('a disabled button reads as disabled and beats variant colours', () => {
    expect(css).toMatch(/\.tfk-button:disabled\s*\{[^}]*cursor:\s*not-allowed/)
    expect(css).toMatch(/\.tfk-button:disabled\s*\{[^}]*opacity/)
    expect(css.indexOf('.tfk-button:disabled')).toBeGreaterThan(css.indexOf('.tfk-button-secondary'))
  })
  it('the button font reset has zero specificity so a button size class applies', () => {
    expect(css).toContain(':where(.tfk-button) { font: inherit; }')
    const start = css.indexOf('\n.tfk-button {')
    const rule = css.slice(start, css.indexOf('}', start))
    expect(rule).not.toMatch(/font\s*:/)
  })
})

describe('layout.css note popup', () => {
  const css = readFileSync(cssPath, 'utf8')

  it('the body scrolls and is the grid size container, named tfk so the block queries measure the popup', () => {
    expect(css).toMatch(/\.tfk-note-body\s*\{[^}]*overflow:\s*auto/)
    expect(css).toMatch(/\.tfk-note-body\s*\{[^}]*container-type:\s*inline-size/)
    expect(css).toMatch(/\.tfk-note-body\s*\{[^}]*container-name:\s*tfk/)
  })

  it('is a centred panel at most 32rem wide, re-centred despite the viewport margin reset', () => {
    expect(css).toMatch(/\.tfk-note\s*\{[^}]*margin:\s*auto;/)
    expect(css).toMatch(/\.tfk-note\s*\{[^}]*width:\s*min\(32rem, 100vw - 2rem\)/)
    expect(css).toMatch(/\.tfk-note\s*\{[^}]*max-height:\s*85vh/)
    expect(css).toMatch(/\.tfk-note::backdrop\s*\{[^}]*background:\s*rgb\(0 0 0 \/ 0\.5\)/)
  })

  it('becomes a bottom sheet on a phone-wide browser viewport', () => {
    expect(css).toMatch(
      /@media \(max-width: 599px\)\s*\{\s*\.tfk-note\s*\{[^}]*width:\s*100vw;[^}]*max-width:\s*100vw;[^}]*margin:\s*auto 0 0;[^}]*border-radius:\s*var\(--form-radius-control\) var\(--form-radius-control\) 0 0/,
    )
  })
})

describe('controls.css links', () => {
  const css = readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../controls.css'), 'utf8')

  it('link focus ring sits 1px off the text (spec §T.1)', () => {
    expect(css).toMatch(/\.tfk-text a:focus-visible, \.tfk-heading a:focus-visible\s*\{[^}]*outline-offset:\s*1px;/)
  })

  it('a token link is drawn as a link but cannot be clicked', () => {
    expect(css).toMatch(/a\.tfk-token-link[^{]*\{[^}]*pointer-events:\s*none/)
  })
})

describe('controls.css per-device inline sizes (data-size-tablet / data-size-phone)', () => {
  const css = readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../controls.css'), 'utf8')
  const tokens = ['xs', 'sm', 'md', 'lg', 'xl', '2xl', '3xl']
  /** The text of the top-level @container block that holds `needle`. */
  function enclosingQuery(needle: string): string {
    const at = css.indexOf(needle)
    const open = css.lastIndexOf('@container', at)
    expect(at).toBeGreaterThan(-1)
    expect(open).toBeGreaterThan(-1)
    // No top-level block closes between the query and the rule.
    expect(css.slice(open, at)).not.toMatch(/\n\}/)
    return css.slice(open, at)
  }

  it.each(tokens)('token %s: tablet rule in the 1023px query, phone rule in the 599px query', (t) => {
    const tablet = `.tfk-text [data-size-tablet="${t}"], .tfk-heading [data-size-tablet="${t}"] { font-size: var(--form-type-size-${t}); }`
    const phone = `.tfk-text [data-size-phone="${t}"], .tfk-heading [data-size-phone="${t}"] { font-size: var(--form-type-size-${t}); }`
    expect(enclosingQuery(tablet).startsWith('@container tfk (max-width: 1023px)')).toBe(true)
    expect(enclosingQuery(phone).startsWith('@container tfk (max-width: 599px)')).toBe(true)
  })

  it('the override rules come after the data-size rules, phone after tablet, so a device value wins on the same span', () => {
    const lastDesktop = css.indexOf('.tfk-text [data-size="3xl"]')
    const lastTablet = css.indexOf('.tfk-text [data-size-tablet="3xl"]')
    expect(lastDesktop).toBeGreaterThan(-1)
    for (const t of tokens) {
      expect(css.indexOf(`.tfk-text [data-size-tablet="${t}"]`)).toBeGreaterThan(lastDesktop)
      expect(css.indexOf(`.tfk-text [data-size-phone="${t}"]`)).toBeGreaterThan(lastTablet)
    }
  })
})
