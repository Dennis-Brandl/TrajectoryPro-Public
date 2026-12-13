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
import DOMPurify from 'dompurify'
import { INLINE_SIZES, INLINE_SIZE_ATTRS } from '@mission/form-schema'

export interface SanitizeOptions {
  /** Note ids a note link may open here. Omit or empty: every note link becomes plain text. */
  noteIds?: ReadonlySet<string>
  /**
   * Editors only (HOST-CONTRACT §10): keep a web link whose address holds a `{{token}}` as an
   * inert styled link (no href, class `tfk-token-link`) instead of plain text. A runtime host
   * substitutes tokens first and never sets this.
   */
  keepTokenLinks?: boolean
}

const SAFE_SCHEME = /^(https?|mailto):/i

/**
 * Runs on DOMPurify's output and only removes or sets fixed attributes, so it cannot
 * reintroduce anything DOMPurify removed.
 */
function linkPass(clean: string, noteIds: ReadonlySet<string> | undefined, keepTokenLinks: boolean): string {
  const t = document.createElement('template')
  t.innerHTML = clean
  for (const a of Array.from(t.content.querySelectorAll('a'))) {
    const note = a.getAttribute('data-note')
    if (note !== null) {
      if (noteIds?.has(note)) {
        a.removeAttribute('href')
        a.removeAttribute('target')
        a.setAttribute('role', 'button')
        a.setAttribute('tabindex', '0')
        a.classList.add('tfk-note-link')
      } else a.replaceWith(...Array.from(a.childNodes))
      continue
    }
    const href = a.getAttribute('href')
    if (keepTokenLinks && href !== null && href.includes('{{')) {
      // Nothing substitutes the token here, so there is no address to follow: drawn, not clickable.
      for (const name of ['href', 'target', 'rel', 'role', 'tabindex']) a.removeAttribute(name)
      a.classList.add('tfk-token-link')
    } else if (href !== null && SAFE_SCHEME.test(href.trim())) {
      a.setAttribute('target', '_blank')
      a.setAttribute('rel', 'noopener noreferrer')
    } else a.replaceWith(...Array.from(a.childNodes))
  }
  // Inline sizes: desktop, tablet and phone are checked one by one; a value outside the seven
  // steps is dropped and the others on the same element are kept.
  for (const attr of Object.values(INLINE_SIZE_ATTRS)) {
    for (const el of Array.from(t.content.querySelectorAll(`[${attr}]`))) {
      if (!(INLINE_SIZES as readonly string[]).includes(el.getAttribute(attr) ?? '')) {
        el.removeAttribute(attr)
      }
    }
  }
  return t.innerHTML
}

/**
 * The single sanctioned HTML sink for authored rich-text content.
 * Everything rendered via dangerouslySetInnerHTML MUST pass through here.
 */
export function sanitizeHtml(html: string, options?: SanitizeOptions): string {
  // dompurify reports isSupported = false both when there is no window.document at all
  // and when the DOM it found is too degraded to sanitize with. In the latter case
  // `sanitize` still exists and quietly returns its input untouched ("Return dirty HTML
  // if DOMPurify cannot run"), which would hand unsanitized markup straight to
  // dangerouslySetInnerHTML. A security control that fails open must not fail silently.
  if (!DOMPurify.isSupported) {
    throw new Error('sanitizeHtml requires a DOM: refusing to pass unsanitized HTML through')
  }
  // form, area and map could make hand-written HTML navigate the task tab (a form action with a
  // button, or an image map), so they are removed; their text stays.
  const clean = DOMPurify.sanitize(html, { USE_PROFILES: { html: true }, FORBID_TAGS: ['form', 'area', 'map'] })
  if (!clean.includes('<a') && !clean.includes('data-size')) return clean
  return linkPass(clean, options?.noteIds, options?.keepTokenLinks === true)
}
