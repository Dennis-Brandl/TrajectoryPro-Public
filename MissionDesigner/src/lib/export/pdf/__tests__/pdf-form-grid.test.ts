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
import { jsPDF } from 'jspdf'
import { linksToText, listsToText, renderFormDocumentGrid, stripHtml } from '../pdf-step-pages'

type Op = { fn: string; args: unknown[] }
function makeDoc() {
  const ops: Op[] = []
  const rec =
    (fn: string) =>
    (...args: unknown[]) => {
      ops.push({ fn, args })
    }
  const doc = {
    setFontSize: rec('setFontSize'),
    setTextColor: rec('setTextColor'),
    setFont: rec('setFont'),
    setDrawColor: rec('setDrawColor'),
    setFillColor: rec('setFillColor'),
    setLineWidth: rec('setLineWidth'),
    text: rec('text'),
    rect: rec('rect'),
    line: rec('line'),
    roundedRect: rec('roundedRect'),
    addImage: rec('addImage'),
    addPage: rec('addPage'),
    // A real (if crude) character-based wrap, not the identity `[t]`: finding-2's box-growth
    // test needs a long `meaning` to actually produce more than one line at a given width.
    splitTextToSize: (t: string, maxWidth?: number) => {
      const width = typeof maxWidth === 'number' ? maxWidth : 1000
      const charsPerLine = Math.max(20, Math.floor(width / 3))
      const lines: string[] = []
      for (let i = 0; i < t.length; i += charsPerLine) lines.push(t.slice(i, i + charsPerLine))
      return lines.length > 0 ? lines : [t]
    },
    internal: { pageSize: { getHeight: () => 297, getWidth: () => 210 } },
  }
  return { doc: doc as never, ops }
}

const twoUp: FormDocument = {
  version: 2,
  sections: [
    {
      id: 'content',
      role: 'content',
      rows: [
        { id: 'r1', blocks: [{ id: 'b0', type: 'header', content: 'Title' }] },
        {
          id: 'r2',
          blocks: [
            { id: 'b1', type: 'textInput', fieldName: 'f1', label: 'Left', layout: { span: { base: 6 } } },
            { id: 'b2', type: 'textInput', fieldName: 'f2', label: 'Right', layout: { span: { base: 6 } } },
          ],
        },
        {
          id: 'r3',
          blocks: [
            { id: 'b3', type: 'text', content: 'Hidden on tablet', layout: { visible: { base: true, tablet: false } } },
          ],
        },
      ],
    },
    {
      id: 'footer',
      role: 'footer',
      rows: [{ id: 'rf', blocks: [{ id: 'b4', type: 'button', label: 'Go', outputValue: 'go' }] }],
    },
  ],
}

describe('renderFormDocumentGrid', () => {
  it('lays a 6/6 row side-by-side at half grid width each', () => {
    const { doc, ops } = makeDoc()
    renderFormDocumentGrid(doc, twoUp, undefined, 40)
    const labels = ops.filter((o) => o.fn === 'text' && (o.args[0] === 'Left' || o.args[0] === 'Right'))
    expect(labels).toHaveLength(2)
    const [lx, rx] = labels.map((o) => o.args[1] as number)
    expect(rx).toBeGreaterThan(lx)
    const underlines = ops.filter((o) => o.fn === 'line')
    expect(underlines.length).toBeGreaterThanOrEqual(2)
  })
  it('skips blocks hidden at tablet (resolveAt cascade)', () => {
    const { doc, ops } = makeDoc()
    renderFormDocumentGrid(doc, twoUp, undefined, 40)
    expect(ops.some((o) => o.fn === 'text' && o.args[0] === 'Hidden on tablet')).toBe(false)
  })
  it('renders the footer button after content and returns an advanced y', () => {
    const { doc, ops } = makeDoc()
    const y = renderFormDocumentGrid(doc, twoUp, undefined, 40)
    expect(ops.some((o) => o.fn === 'roundedRect')).toBe(true)
    expect(y).toBeGreaterThan(40)
  })
  it('renders an e-signature block: label, role, and the different-user notice', () => {
    const { doc, ops } = makeDoc()
    const withEsig: FormDocument = {
      version: 2,
      sections: [
        {
          id: 'c',
          role: 'content',
          rows: [
            {
              id: 'r',
              blocks: [
                {
                  id: 'e1',
                  type: 'esignature',
                  fieldName: 'approval',
                  label: 'Approve',
                  meaning: 'I approve',
                  roleName: 'QA Lead',
                  requireDifferentUser: true,
                },
              ],
            },
          ],
        },
      ],
    }
    renderFormDocumentGrid(doc, withEsig, undefined, 40)
    const texts = ops.filter((o) => o.fn === 'text').map((o) => o.args[0])
    expect(texts).toContain('Approve')
    expect(texts).toContain('Role: QA Lead')
    expect(texts).toContain('Requires a different user than the operator')
  })

  it('renders an e-signature block with no role as "any work-center member"', () => {
    const { doc, ops } = makeDoc()
    const withEsig: FormDocument = {
      version: 2,
      sections: [
        {
          id: 'c',
          role: 'content',
          rows: [{ id: 'r', blocks: [{ id: 'e1', type: 'esignature', fieldName: 'approval' }] }],
        },
      ],
    }
    renderFormDocumentGrid(doc, withEsig, undefined, 40)
    const texts = ops.filter((o) => o.fn === 'text').map((o) => o.args[0])
    expect(texts).toContain('Role: any work-center member')
  })

  it('grows the box for a long meaning and keeps the border enclosing all its text (fix round 1, finding 2)', () => {
    const esigDoc = (meaning: string): FormDocument => ({
      version: 2,
      sections: [
        {
          id: 'c',
          role: 'content',
          rows: [{ id: 'r', blocks: [{ id: 'e1', type: 'esignature', fieldName: 'approval', meaning }] }],
        },
      ],
    })

    // renderFormDocumentGrid draws TWO outer grid-frame rects (a filled background, then a
    // border) before any per-block content; with exactly one block in this document, the
    // LAST `rect` op recorded is always that block's own bordered box (drawn inside
    // renderFormBlock's 'esignature' case), never the outer frame — fix round 2, finding 1
    // (`.find` previously grabbed the outer frame rect by mistake, making the enclosure
    // assertions below vacuous).
    const short = makeDoc()
    renderFormDocumentGrid(short.doc, esigDoc('I approve'), undefined, 40)
    const shortRects = short.ops.filter((o) => o.fn === 'rect')
    expect(shortRects.length).toBe(3) // 2 outer frame rects + this block's own box
    const shortHeight = shortRects[shortRects.length - 1].args[3] as number

    const long = makeDoc()
    const longMeaning = 'A'.repeat(200)
    renderFormDocumentGrid(long.doc, esigDoc(longMeaning), undefined, 40)
    const longRects = long.ops.filter((o) => o.fn === 'rect')
    expect(longRects.length).toBe(3)
    const blockRect = longRects[longRects.length - 1]
    const [rectX, rectY, , rectH] = blockRect.args as number[]
    const longHeight = rectH

    expect(longHeight).toBeGreaterThan(shortHeight)

    // Every text line drawn inside THIS block (at the block's own x = pdfX + 2, not the
    // outer frame's x) must land inside its rectangle, and so must the signature line —
    // nothing overflows the border.
    const blockTextX = rectX + 2
    const textYs = long.ops.filter((o) => o.fn === 'text' && o.args[1] === blockTextX).map((o) => o.args[2] as number)
    expect(textYs.length).toBeGreaterThan(0) // guards against the filter matching nothing
    for (const y of textYs) {
      expect(y).toBeGreaterThanOrEqual(rectY)
      expect(y).toBeLessThanOrEqual(rectY + rectH)
    }
    const signatureLines = long.ops.filter((o) => o.fn === 'line')
    const signatureLine = signatureLines[signatureLines.length - 1]
    const signatureLineY = signatureLine.args[1] as number
    expect(signatureLineY).toBeGreaterThanOrEqual(rectY)
    expect(signatureLineY).toBeLessThanOrEqual(rectY + rectH)
  })

  it('image blocks without bundled bytes draw the placeholder, never addImage', () => {
    const { doc, ops } = makeDoc()
    const withImg: FormDocument = {
      version: 2,
      sections: [
        {
          id: 'c',
          role: 'content',
          rows: [
            {
              id: 'r',
              blocks: [
                { id: 'i1', type: 'image', src: 'No image selected', imageOid: 'X', layout: { aspectRatio: '16/9' } },
              ],
            },
          ],
        },
      ],
    }
    renderFormDocumentGrid(doc, withImg, new Map(), 40)
    expect(ops.some((o) => o.fn === 'addImage')).toBe(false)
    expect(ops.some((o) => o.fn === 'text' && o.args[0] === 'Image')).toBe(true)
  })
})

describe('renderFormDocumentGrid: job buttons and per-device size', () => {
  const oneBlock = (block: Record<string, unknown>): FormDocument =>
    ({ version: 2, sections: [{ id: 's', role: 'content', rows: [{ id: 'r', blocks: [block] }] }] }) as never

  it('prints the step continue label on an empty-label Continue button', () => {
    const { doc, ops } = makeDoc()
    const d = oneBlock({ id: 'b', type: 'button', job: 'continue', label: '', outputValue: 'continue' })
    renderFormDocumentGrid(doc, d, undefined, 40, {
      nodeType: 'userInteractionStep',
      data: { uiParameters: [{ type: 'Button', value: 'Next step' }] } as never,
    })
    expect(ops.some((o) => o.fn === 'text' && o.args[0] === 'Next step')).toBe(true)
  })
  it('prints Continue when the step has no label', () => {
    const { doc, ops } = makeDoc()
    const d = oneBlock({ id: 'b', type: 'button', job: 'continue', outputValue: 'continue' })
    renderFormDocumentGrid(doc, d, undefined, 40, { nodeType: 'userInteractionStep', data: {} as never })
    expect(ops.some((o) => o.fn === 'text' && o.args[0] === 'Continue')).toBe(true)
  })
  it('prints the step yes label on an empty-label Yes button of a Yes/No step', () => {
    const { doc, ops } = makeDoc()
    const d = oneBlock({ id: 'b', type: 'button', job: 'yes', label: '', outputValue: 'true' })
    renderFormDocumentGrid(doc, d, undefined, 40, {
      nodeType: 'yesNoStep',
      data: { uiParameters: [{ type: 'YesNoButtons', value: 'Approve', value2: 'Reject' }] } as never,
    })
    expect(ops.some((o) => o.fn === 'text' && o.args[0] === 'Approve')).toBe(true)
  })
  it('keeps a typed label over the step label', () => {
    const { doc, ops } = makeDoc()
    const d = oneBlock({ id: 'b', type: 'button', job: 'yes', label: 'Go', outputValue: 'true' })
    renderFormDocumentGrid(doc, d, undefined, 40, { nodeType: 'yesNoStep', data: {} as never })
    expect(ops.some((o) => o.fn === 'text' && o.args[0] === 'Go')).toBe(true)
  })
  it('prints the Desktop size when a phone override exists', () => {
    const { doc, ops } = makeDoc()
    const d = oneBlock({ id: 'b', type: 'text', content: 'Hello', size: 'lg', sizeAt: { phone: 'xs' } })
    renderFormDocumentGrid(doc, d, undefined, 40)
    const i = ops.findIndex(
      (o) => o.fn === 'text' && Array.isArray(o.args[0]) && (o.args[0] as string[])[0] === 'Hello',
    )
    expect(i).toBeGreaterThan(0)
    expect(
      ops
        .slice(0, i)
        .filter((o) => o.fn === 'setFontSize')
        .pop()?.args[0],
    ).toBe(8)
  })
})

describe('linksToText', () => {
  it('prints a web link address in brackets after its text', () => {
    expect(linksToText('<a href="https://sop.example/114">SOP-114</a>')).toBe('SOP-114 [https://sop.example/114]')
  })
  it('prints the address once when the text is the address', () => {
    expect(linksToText('<a href="https://a.example">https://a.example</a>')).toBe('https://a.example')
  })
  it('leaves a note link as its text', () => {
    expect(stripHtml(linksToText('See <a data-note="n1">the coupling</a> now'))).toBe('See the coupling now')
  })
  it('prints an &amp; in the address as &', () => {
    expect(stripHtml(linksToText('<a href="https://a.example/?x=1&amp;y=2">Go</a>'))).toBe(
      'Go [https://a.example/?x=1&y=2]',
    )
  })
  it('keeps surrounding text and inline markup flattened', () => {
    expect(stripHtml(linksToText('Read <span data-size="lg"><a href="mailto:a@b.c">mail</a></span> first'))).toBe(
      'Read mail [mailto:a@b.c] first',
    )
  })
  it('per-device inline sizes print as plain text at the block size, like data-size', () => {
    expect(
      stripHtml(linksToText('Read <span data-size="lg" data-size-tablet="md" data-size-phone="sm">this</span> first')),
    ).toBe('Read this first')
  })
})

describe('linksToText: attributes', () => {
  it('finds href after another attribute', () => {
    expect(stripHtml(linksToText('<a class="x" href="https://u.example">T</a>'))).toBe('T [https://u.example]')
  })
  it('does not take data-href for an href', () => {
    expect(stripHtml(linksToText('<a data-href="https://u.example">T</a>'))).toBe('T')
  })
  it('prints a placeholder address as written', () => {
    expect(stripHtml(linksToText('<a href="{{SopUrl}}">T</a>'))).toBe('T [{{SopUrl}}]')
  })
})

describe('listsToText', () => {
  it('indents nested items and keeps later items', () => {
    expect(stripHtml(listsToText('<ul><li>a<ul><li>b</li></ul></li><li>c</li></ul>'))).toBe(
      '\u2022 a\n  \u2022 b\n\u2022 c',
    )
  })
  it('numbers a list nested in a bullet list on its own counter', () => {
    expect(stripHtml(listsToText('<ul><li>a<ol><li>x</li><li>y</li></ol></li><li>c</li></ul>'))).toBe(
      '\u2022 a\n  1. x\n  2. y\n\u2022 c',
    )
  })
  it('adds no blank lines for items wrapped in paragraphs', () => {
    expect(stripHtml(listsToText('<ul><li><p>one</p></li><li><p>two</p><ul><li><p>in</p></li></ul></li></ul>'))).toBe(
      '\u2022 one\n\u2022 two\n  \u2022 in',
    )
  })
  it('starts each bullet item on its own line', () => {
    expect(stripHtml(listsToText('<ul><li>one</li><li>two</li></ul>'))).toBe('\u2022 one\n\u2022 two')
  })
  it('numbers ordered items', () => {
    expect(stripHtml(listsToText('<ol><li>one</li><li>two</li></ol>'))).toBe('1. one\n2. two')
  })
})

describe('renderFormDocumentGrid: notes', () => {
  const withNote: FormDocument = {
    version: 2,
    sections: [
      {
        id: 'content',
        role: 'content',
        rows: [{ id: 'r', blocks: [{ id: 'b', type: 'text', content: 'Form words <a data-note="n1">coupling</a>' }] }],
      },
      {
        id: 'n1',
        role: 'note',
        title: 'Drive coupling',
        rows: [{ id: 'nr', blocks: [{ id: 'nb', type: 'text', content: 'Note body words' }] }],
      },
    ],
  }
  const flat = (ops: Op[]) =>
    ops
      .filter((o) => o.fn === 'text')
      .map((o) => (Array.isArray(o.args[0]) ? (o.args[0] as string[]).join('\n') : (o.args[0] as string)))
  it('draws the note after the form under its title, not inside the form bands', () => {
    const { doc, ops } = makeDoc()
    renderFormDocumentGrid(doc, withNote, undefined, 40)
    const texts = flat(ops)
    const formAt = texts.indexOf('Form words coupling')
    const titleAt = texts.indexOf('Note: Drive coupling')
    const bodyAt = texts.indexOf('Note body words')
    expect(formAt).toBeGreaterThanOrEqual(0)
    expect(titleAt).toBeGreaterThan(formAt)
    expect(bodyAt).toBeGreaterThan(titleAt)
    // form frame (2 rects) + note frame (2 rects): the note is not a band of the form
    expect(ops.filter((o) => o.fn === 'rect')).toHaveLength(4)
  })
  it('draws the Note title in bold and returns an advanced y', () => {
    const { doc, ops } = makeDoc()
    const y = renderFormDocumentGrid(doc, withNote, undefined, 40)
    const i = ops.findIndex((o) => o.fn === 'text' && o.args[0] === 'Note: Drive coupling')
    expect(
      ops
        .slice(0, i)
        .filter((o) => o.fn === 'setFont')
        .pop()?.args[1],
    ).toBe('bold')
    expect(y).toBeGreaterThan(80)
  })
  it('prints a note image like a form image', () => {
    const { doc, ops } = makeDoc()
    const d: FormDocument = {
      version: 2,
      sections: [
        { id: 'n1', role: 'note', title: 'Pic', rows: [{ id: 'r', blocks: [{ id: 'i', type: 'image', src: 'x' }] }] },
      ],
    } as never
    renderFormDocumentGrid(doc, d, undefined, 40)
    expect(ops.some((o) => o.fn === 'text' && o.args[0] === 'Image')).toBe(true)
  })
})

describe('renderFormDocumentGrid: note title stays with its body', () => {
  it('moves the title to the new page together with the note body', () => {
    const { doc, ops } = makeDoc()
    const d: FormDocument = {
      version: 2,
      sections: [
        {
          id: 'n1',
          role: 'note',
          title: 'Drive coupling',
          rows: [
            { id: 'nr', blocks: [{ id: 'nb', type: 'text', content: 'Note body words' }] },
            { id: 'n2', blocks: [{ id: 'nc', type: 'text', content: 'More' }] },
            { id: 'n3', blocks: [{ id: 'nd', type: 'text', content: 'Even more' }] },
          ],
        },
      ],
    } as never
    // bottom limit is 792 - 36 - 30 = 726; 30 points fit at 690, the note's grid does not
    renderFormDocumentGrid(doc, d, undefined, 690)
    const pageAt = ops.findIndex((o) => o.fn === 'addPage')
    const titleAt = ops.findIndex((o) => o.fn === 'text' && o.args[0] === 'Note: Drive coupling')
    const bodyAt = ops.findIndex(
      (o) => o.fn === 'text' && Array.isArray(o.args[0]) && o.args[0][0] === 'Note body words',
    )
    expect(pageAt).toBeGreaterThanOrEqual(0)
    expect(titleAt).toBeGreaterThan(pageAt)
    expect(bodyAt).toBeGreaterThan(titleAt)
    expect(ops.filter((o) => o.fn === 'addPage')).toHaveLength(1)
  })
})

describe('text block height (D6: measured like it is drawn)', () => {
  /** A real jsPDF (letter, pt, as pdf-export makes it), recording text and frame rect calls. */
  function realDoc() {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'letter' })
    const texts: Array<{ lines: string[]; y: number; fs: number; factor: number }> = []
    const rects: number[][] = []
    const text = doc.text.bind(doc)
    const rect = doc.rect.bind(doc)
    Object.assign(doc, {
      text: (...a: Parameters<typeof doc.text>) => {
        const opts = (a[3] ?? {}) as { lineHeightFactor?: number }
        texts.push({
          lines: ([] as string[]).concat(a[0] as string | string[]),
          y: a[2],
          fs: doc.getFontSize(),
          factor: opts.lineHeightFactor ?? doc.getLineHeightFactor(),
        })
        return text(...a)
      },
      rect: (...a: Parameters<typeof doc.rect>) => {
        rects.push([a[0], a[1], a[2], a[3]])
        return rect(...a)
      },
    })
    return { doc, texts, rects }
  }

  const listDoc: FormDocument = {
    version: 2,
    sections: [
      {
        id: 'c',
        role: 'content',
        rows: [
          { id: 'r1', blocks: [{ id: 'a', type: 'text', content: 'Inspect before start.' }] },
          {
            id: 'r2',
            blocks: [
              {
                id: 'b',
                type: 'text',
                content:
                  '<ul><li><p>Guard fitted</p></li><li><p>Area clear</p></li><li><p>Key removed</p></li></ul><p></p>',
              },
            ],
          },
        ],
      },
    ],
  }

  it('a text block holding a 3-item list measures at least 3 lines and stays inside the form box', () => {
    const { doc, texts, rects } = realDoc()
    renderFormDocumentGrid(doc, listDoc, undefined, 40)
    const list = texts.find((t) => t.lines[0] === '• Guard fitted')!
    expect(list.lines).toEqual(['• Guard fitted', '• Area clear', '• Key removed'])
    const [, top, , height] = rects[rects.length - 1]!
    const lineStep = list.fs * list.factor
    // Three lines of text need at least three line steps of box.
    expect(height).toBeGreaterThanOrEqual(3 * lineStep)
    // The last line's baseline plus its descent is inside the frame.
    const lastBaseline = list.y + (list.lines.length - 1) * lineStep
    expect(lastBaseline + list.fs * 0.25).toBeLessThanOrEqual(top + height)
  })
})
