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

import { describe, expect, it } from 'vitest';
import { layoutDocument, type LineFrag, type PageLines } from './layout.ts';

const ln = (text: string, x: number, y: number, size = 12, bold = false): LineFrag => ({ text, x, y, size, bold });
const pg = (page: number, lines: LineFrag[], imageCount = 0): PageLines => ({ page, lines, hasText: lines.length > 0, imageCount });

/** Body lines 14.5 apart starting at y, so the heading rules have a body size to compare with. */
const body = (texts: string[], y: number, x = 72): LineFrag[] => texts.map((t, i) => ln(t, x, y + i * 14.5));

describe('layoutDocument: headings and sections', () => {
  it('makes a larger line a heading and puts earlier text in a section with no heading', () => {
    const doc = layoutDocument('a.pdf', [pg(1, [
      ...body(['This text comes before any heading at all.'], 100),
      ln('Making the Grease', 72, 140, 16),
      ...body(['Put the heel in the reactor', 'and heat it to 105°C.'], 170),
    ])]);
    expect(doc.sections.map((s) => [s.id, s.heading])).toEqual([['s1', ''], ['s2', 'Making the Grease']]);
    expect(doc.sections[0].paragraphs.map((p) => p.text)).toEqual(['This text comes before any heading at all.']);
    expect(doc.sections[1].paragraphs.map((p) => p.text)).toEqual(['Put the heel in the reactor and heat it to 105°C.']);
    expect(doc.pageCount).toBe(1);
    expect(doc.fileName).toBe('a.pdf');
  });

  it('makes a short line standing alone a heading', () => {
    const doc = layoutDocument('a.pdf', [pg(1, [
      ...body(['The plant was bought last year and is being upgraded now.'], 100),
      ln('Cleaning rules', 72, 140),
      ...body(['The reactor must be cleaned before a different product is made.'], 180),
    ])]);
    expect(doc.sections.map((s) => s.heading)).toEqual(['', 'Cleaning rules']);
  });

  it('does not make a heading of short lines in a block, or of a short last line', () => {
    const doc = layoutDocument('a.pdf', [pg(1, [
      ...body(['From: The Chief Mogul', 'To: The Batch Control Team', 'Subject: New Plant Upgrade'], 100),
      ...body(['Allow the product to cool until the temperature drops below', '100°C.'], 170),
      ...body(['Transfer the contents to a clean tank.'], 230),
    ])]);
    expect(doc.sections.map((s) => s.heading)).toEqual(['']);
    expect(doc.sections[0].paragraphs).toHaveLength(3);
  });

  it('makes a bold short line a heading even with no gap after it', () => {
    const doc = layoutDocument('a.pdf', [pg(1, [
      ...body(['Risable is a layered product made of several materials in order.'], 100),
      ln('Process', 72, 140, 12, true),
      ...body(['Risable is made in the lab using the following procedure.'], 154.5),
    ])]);
    expect(doc.sections.map((s) => s.heading)).toEqual(['', 'Process']);
  });

  it('makes a numbered line a heading when it is larger or bold, and keeps a numbered line of body text a list item', () => {
    const doc = layoutDocument('a.pdf', [pg(1, [
      ln('4. Rules', 72, 100, 14, true),
      ...body(['Operators must wear goggles whenever the manway is open.'], 124),
      ln('5. Procedure', 72, 160, 12, true),
      ...body(['1. Charge the water to the blend tank.', '2. Heat the water.'], 176),
    ])]);
    expect(doc.sections.map((s) => s.heading)).toEqual(['4. Rules', '5. Procedure']);
    expect(doc.sections[1].paragraphs.map((p) => p.text)).toEqual(['1. Charge the water to the blend tank.', '2. Heat the water.']);
  });
});

describe('layoutDocument: paragraphs', () => {
  it('joins close lines with one space and starts a new paragraph after a gap', () => {
    const doc = layoutDocument('a.pdf', [pg(1, [
      ...body(['Add  the solution at the', 'fastest rate possible.'], 100),
      ...body(['Rinse the feed piping.'], 160),
    ])]);
    expect(doc.sections[0].paragraphs.map((p) => p.text)).toEqual(['Add the solution at the fastest rate possible.', 'Rinse the feed piping.']);
  });

  it('joins a word hyphenated at a line end, but keeps a hyphen before a number', () => {
    const doc = layoutDocument('a.pdf', [pg(1, body(['Raise the temper-', 'ature to 135°C +/-', '3°C and hold.'], 100))]);
    expect(doc.sections[0].paragraphs[0].text).toBe('Raise the temperature to 135°C +/- 3°C and hold.');
  });

  it('starts a new paragraph at a list marker', () => {
    const doc = layoutDocument('a.pdf', [pg(1, body(['The rules are these and they matter a great deal:', '1. Weigh the material.', '2. Record the weight.'], 100))]);
    expect(doc.sections[0].paragraphs.map((p) => p.text)).toEqual(['The rules are these and they matter a great deal:', '1. Weigh the material.', '2. Record the weight.']);
  });

  it('carries a paragraph over a page break when the sentence is not finished', () => {
    const doc = layoutDocument('a.pdf', [
      pg(1, body(['Continue agitation until the temperature of the'], 700)),
      pg(2, body(['product is below 75°C.', 'Then sample it.'], 72)),
    ]);
    expect(doc.sections[0].paragraphs.map((p) => p.text)).toEqual(['Continue agitation until the temperature of the product is below 75°C. Then sample it.']);
    expect(doc.sections[0].paragraphs[0].page).toBe(1);
  });

  it('numbers paragraphs by page and sections in order', () => {
    const doc = layoutDocument('a.pdf', [
      pg(1, [...body(['First paragraph on page one is here.'], 100), ...body(['Second paragraph on page one is here.'], 160)]),
      pg(2, [ln('Next Part', 72, 72, 16), ...body(['Only paragraph on page two is here.'], 110)]),
    ]);
    expect(doc.sections.map((s) => s.id)).toEqual(['s1', 's2']);
    expect(doc.sections.flatMap((s) => s.paragraphs.map((p) => p.id))).toEqual(['p1-1', 'p1-2', 'p2-1']);
    expect(doc.sections.flatMap((s) => s.paragraphs.map((p) => p.fromTable))).toEqual([false, false, false]);
  });
});

describe('layoutDocument: headers, footers and columns', () => {
  it('drops a line repeated at the same place on three or more pages', () => {
    const own = ['The reactor is on the first floor.', 'The tanks are on the sixth floor.', 'The scale is beside the premix tank.'];
    const pages = [1, 2, 3].map((n) => pg(n, [
      ln('Plant Upgrade Memo', 72, 30, 9),
      ...body([own[n - 1]], 100),
      ln(`Page ${n} of 3`, 280, 760, 9),
    ]));
    const doc = layoutDocument('a.pdf', pages);
    const all = doc.sections.flatMap((s) => [s.heading, ...s.paragraphs.map((p) => p.text)]).join(' | ');
    expect(all).not.toMatch(/Plant Upgrade Memo/);
    expect(all).not.toMatch(/of 3/);
    expect(doc.sections.flatMap((s) => s.paragraphs)).toHaveLength(3);
  });

  it('drops a top line that is the same on both pages of a two-page document', () => {
    const doc = layoutDocument('a.pdf', [1, 2].map((n) => pg(n, [
      ln('SOP-0417 Lemon Cleaner Revision 3', 72, 36, 9),
      ...body([`Text of page ${n === 1 ? 'one' : 'two'} goes here and it is long enough.`, 'It has a second line that ends here.'], 100),
    ])));
    expect(JSON.stringify(doc.sections)).not.toContain('SOP-0417');
    expect(doc.sections.flatMap((s) => s.paragraphs)).toHaveLength(2);
  });

  it('keeps a line of the text that repeats on three pages when it is not the top or bottom line', () => {
    const names = ['Quick Release Grease', 'Velvet Rubber Coating Base', 'Baby Blue Bunting Bleach'];
    const pages = names.map((name, i) => pg(i + 1, [
      ln('Product:', 72, 64, 14), ln(name, 140, 64, 14),
      ...body(['Note: all material quantities are in % of total batch weight.'], 94),
      ...body([`Put a heel charge in the reactor for ${name} and heat it.`], 123),
    ]));
    const doc = layoutDocument('a.pdf', pages);
    expect(doc.sections.map((s) => s.heading)).toEqual(names.map((n) => `Product: ${n}`));
    for (const s of doc.sections) expect(s.paragraphs[0].text).toBe('Note: all material quantities are in % of total batch weight.');
  });

  it('drops a page-number line at the foot of a single page', () => {
    const doc = layoutDocument('a.pdf', [pg(1, [...body(['Pour in a layer of the red material first.'], 100), ln('Handout.docx', 140, 760), ln('Page 1 of 1', 330, 760)])]);
    expect(doc.sections.flatMap((s) => s.paragraphs.map((p) => p.text))).toEqual(['Pour in a layer of the red material first.']);
  });

  it('reads two columns left column first, then right column', () => {
    const left = ['Put a heel charge of RM6 in the reactor', 'and heat it to the first temperature.', 'Add the catalyst and agitate at high', 'speed for at least fifteen minutes.', 'Add the solution as fast as possible', 'while holding the temperature up.'];
    const right = ['Once the addition is complete, rinse', 'the feed piping with a charge of RM6.', 'Raise the temperature of the product', 'and hold it for fifty seven minutes.', 'Keep agitation slow enough so that', 'no vortex is visible at any time.'];
    const lines: LineFrag[] = [];
    left.forEach((t, i) => { lines.push(ln(t, 72, 100 + i * 14.5)); lines.push(ln(right[i], 320, 100 + i * 14.5)); });
    const doc = layoutDocument('a.pdf', [pg(1, lines)]);
    expect(doc.sections[0].paragraphs.map((p) => p.text)).toEqual([left.join(' '), right.join(' ')]);
  });
});

describe('layoutDocument: tables and figures', () => {
  it('sets an ordinary table aside', () => {
    const rows = [['Material', 'Code', 'Amount'], ['Red', '#778754', '200 gm'], ['Yellow', '#778755', '105 gm'], ['Blue', '#675901', '75 gm']];
    const lines = rows.flatMap((r, i) => [ln(r[0], 72, 140 + i * 20), ln(r[1], 200, 140 + i * 20), ln(r[2], 330, 140 + i * 20)]);
    const doc = layoutDocument('a.pdf', [pg(1, [...body(['The product is made with the following materials.'], 100), ...lines])]);
    expect(doc.setAside).toHaveLength(1);
    expect(doc.setAside[0]).toMatchObject({ kind: 'table', page: 1 });
    expect(doc.sections.flatMap((s) => s.paragraphs.map((p) => p.text))).toEqual(['The product is made with the following materials.']);
  });

  it('turns a numbered step table into one paragraph per row, joining wrapped cells', () => {
    const lines = [
      ln('Step', 97, 140), ln('Description', 136, 140), ln('Measure', 289, 140), ln('Range', 440, 140),
      ln('1', 105, 160), ln('Pour in a layer of #778754', 136, 160), ln('1 cm high', 289, 160), ln('+/- 10 gm.', 440, 160),
      ln('2', 105, 180), ln('Put on a thin layer of #778755', 136, 180), ln('between 0.1 and 0.25 cm', 289, 180),
      ln('3', 105, 200), ln('Make three circular incursions', 136, 200), ln('0.6 cm in diameter to a', 289, 200),
      ln('of #554145', 136, 213.5), ln('depth of 4 cm.', 289, 213.5),
    ];
    const doc = layoutDocument('a.pdf', [pg(1, [...body(['The product is made using the following procedure.'], 100), ...lines])]);
    const paras = doc.sections.flatMap((s) => s.paragraphs);
    expect(paras.map((p) => p.text)).toEqual([
      'The product is made using the following procedure.',
      '1. Pour in a layer of #778754 (1 cm high; +/- 10 gm.)',
      '2. Put on a thin layer of #778755 (between 0.1 and 0.25 cm)',
      '3. Make three circular incursions of #554145 (0.6 cm in diameter to a depth of 4 cm.)',
    ]);
    expect(paras.map((p) => p.fromTable)).toEqual([false, true, true, true]);
    expect(doc.setAside).toEqual([]);
  });

  it('notes the figures on a page as not read', () => {
    const doc = layoutDocument('a.pdf', [pg(1, body(['A diagram of the plant equipment is attached.'], 100), 2)]);
    expect(doc.setAside).toEqual([{ kind: 'figure', page: 1, note: 'not read' }]);
  });

  it('returns no sections for pages with no text', () => {
    const doc = layoutDocument('a.pdf', [pg(1, [])]);
    expect(doc.sections).toEqual([]);
    expect(doc.pageCount).toBe(1);
  });
});

describe('layoutDocument: text that must not be lost (review findings)', () => {
  it('keeps a bold numbered step title as text, with its detail, and not as a heading', () => {
    const doc = layoutDocument('a.pdf', [pg(1, [
      ln('5. Procedure', 72, 80, 14, true),
      ln('1. Charge 500 kg of RM6 to the reactor', 72, 110, 12, true),
      ...body(['Use the bottom valve and record the weight on the batch sheet before going on.'], 124.5),
      ln('2. Heat the reactor contents to 135°C', 72, 160, 12, true),
      ...body(['Open the steam valve slowly and watch the jacket pressure gauge all the time.'], 174.5),
    ])]);
    expect(doc.sections.map((s) => s.heading)).toEqual(['5. Procedure']);
    expect(doc.sections[0].paragraphs.map((p) => p.text)).toEqual([
      '1. Charge 500 kg of RM6 to the reactor Use the bottom valve and record the weight on the batch sheet before going on.',
      '2. Heat the reactor contents to 135°C Open the steam valve slowly and watch the jacket pressure gauge all the time.',
    ]);
  });

  it('keeps terse instruction lines with blank lines between them as paragraphs', () => {
    const terse = ['Charge 500 kg RM6 to the reactor', 'Heat to 135°C', 'Hold 57 minutes', 'Cool below 100°C', 'Transfer to tank T2'];
    const doc = layoutDocument('a.pdf', [pg(1, [ln('Procedure', 72, 80, 16, true), ...terse.map((t, i) => ln(t, 72, 120 + i * 30))])]);
    expect(doc.sections.map((s) => s.heading)).toEqual(['Procedure']);
    expect(doc.sections[0].paragraphs.map((p) => p.text)).toEqual(terse);
  });

  it('reads a step table that continues on the next page as steps', () => {
    const row = (n: number, text: string, y: number): LineFrag[] => [ln(`${n}`, 97, y), ln(text, 136, y), ln('1 cm', 289, y)];
    const head = (y: number): LineFrag[] => [ln('Step', 97, y), ln('Description', 136, y), ln('Measure', 289, y)];
    const doc = layoutDocument('a.pdf', [
      pg(1, [...body(['The product is made as follows.'], 100), ...head(140), ...row(1, 'Pour a layer', 160), ...row(2, 'Add a thin layer', 180), ...row(3, 'Mix in a layer', 200)]),
      pg(2, [...head(80), ...row(4, 'Put on a layer', 100), ...row(5, 'Add an incursion', 120), ...row(6, 'Add a capping layer', 140)]),
    ]);
    expect(doc.setAside).toEqual([]);
    expect(doc.sections.flatMap((s) => s.paragraphs.filter((p) => p.fromTable).map((p) => p.text))).toEqual([
      '1. Pour a layer (1 cm)', '2. Add a thin layer (1 cm)', '3. Mix in a layer (1 cm)', '4. Put on a layer (1 cm)', '5. Add an incursion (1 cm)', '6. Add a capping layer (1 cm)',
    ]);
  });

  it('still sets aside a numbered table that does not carry on from a step table', () => {
    const row = (n: number, text: string, y: number): LineFrag[] => [ln(`${n}`, 97, y), ln(text, 136, y), ln('1 cm', 289, y)];
    const doc = layoutDocument('a.pdf', [pg(1, [...body(['Readings were as follows.'], 100), ...row(4, 'North wall', 140), ...row(5, 'South wall', 160), ...row(6, 'Roof', 180)])]);
    expect(doc.setAside).toHaveLength(1);
  });

  it('joins the lines of a double-spaced paragraph', () => {
    const text = ['Put a heel charge of RM6 in the reactor and heat', 'it to 105°C. Add five grams of SuperCat and then', 'agitate at high speed for at least 15 minutes and', 'record the time on the batch sheet.'];
    const doc = layoutDocument('a.pdf', [pg(1, text.map((t, i) => ln(t, 72, 100 + i * 27.6)))]);
    expect(doc.sections.flatMap((s) => s.paragraphs.map((p) => p.text))).toEqual([text.join(' ')]);
  });
});

