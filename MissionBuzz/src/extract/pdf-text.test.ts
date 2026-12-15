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

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { layoutDocument } from './layout.ts';
import { NoTextLayerError, readPdfLines, symbolText } from './pdf-text.ts';

const fixture = (name: string): string => path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'test', 'fixtures', name);

describe('readPdfLines', () => {
  it('reads the text of a simple PDF, keeping the degree sign', async () => {
    const pages = await readPdfLines(fixture('simple.pdf'));
    expect(pages).toHaveLength(1);
    expect(pages[0].hasText).toBe(true);
    const doc = layoutDocument('simple.pdf', pages);
    expect(doc.pageCount).toBe(1);
    expect(doc.sections.map((s) => s.heading)).toEqual(['Mixing Room Notes', 'Procedure: Simple Syrup']);
    expect(doc.sections[1].paragraphs[0].text).toBe('Put 20 kg of water in the kettle and heat it to 85°C. Add 30 kg of sugar and agitate for at least 10 minutes.');
    expect(doc.sections[1].paragraphs).toHaveLength(2);
  });

  it('gives y growing down the page and marks bold text', async () => {
    const [page] = await readPdfLines(fixture('simple.pdf'));
    const heading = page.lines.find((l) => l.text === 'Mixing Room Notes')!;
    const body = page.lines.find((l) => l.text.startsWith('The mixing room'))!;
    expect(heading.y).toBeLessThan(body.y);
    expect(heading.bold).toBe(true);
    expect(body.bold).toBe(false);
    expect(heading.size).toBeCloseTo(16, 0);
  });

  it('reads two columns in order and drops the running header and page numbers', async () => {
    const doc = layoutDocument('two-column.pdf', await readPdfLines(fixture('two-column.pdf')));
    const texts = doc.sections.flatMap((s) => s.paragraphs.map((p) => p.text));
    expect(texts).toHaveLength(6);
    expect(texts[0]).toMatch(/^Put a heel charge of RM6 in the reactor and heat it .* holding the temperature up\.$/);
    expect(texts[1]).toMatch(/^Once the addition is complete, rinse the feed piping/);
    expect(texts.join(' ')).not.toMatch(/Plant Upgrade Memo|Page \d/);
  });

  it('reads a numbered step table as steps and notes the figure', async () => {
    const doc = layoutDocument('step-table.pdf', await readPdfLines(fixture('step-table.pdf')));
    expect(doc.sections.map((s) => s.heading)).toEqual(['Process']);
    expect(doc.sections[0].paragraphs.map((p) => p.text)).toEqual([
      'The product is made in the lab using the following procedure.',
      '1. Pour in a layer of #778754 (1 cm high; +/- 10 gm.)',
      '2. Put on a thin layer of #778755 (between 0.1 and 0.25 cm)',
      '3. Make three circular incursions of #554145 (0.6 cm in diameter to a depth of 4 cm.)',
    ]);
    expect(doc.setAside).toEqual([{ kind: 'figure', page: 1, note: 'not read' }]);
  });

  it('refuses a page that is only a picture, naming the page', async () => {
    const err = await readPdfLines(fixture('no-text.pdf')).catch((e) => e);
    expect(err).toBeInstanceOf(NoTextLayerError);
    expect(err.pages).toEqual([1]);
    expect(err.message).toMatch(/page 1/i);
  });

  it('refuses a file over the size limit, naming the limit', async () => {
    await expect(readPdfLines(fixture('simple.pdf'), { maxBytes: 500, maxPages: 100 })).rejects.toThrow(/500 bytes/);
    const defaults = await readPdfLines(fixture('simple.pdf')).then(() => 'ok');
    expect(defaults).toBe('ok');
  });

  it('refuses a file over the page limit, naming the limit', async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    for (let i = 0; i < 4; i++) doc.addPage([612, 792]).drawText(`Sheet ${i}`, { x: 72, y: 700, size: 12, font });
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'buzz-')), 'four.pdf');
    fs.writeFileSync(file, await doc.save());
    await expect(readPdfLines(file, { maxBytes: 25 * 1024 * 1024, maxPages: 3 })).rejects.toThrow(/3 pages/);
    fs.rmSync(path.dirname(file), { recursive: true });
  });

  it('says so when the file is not a PDF', async () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'buzz-')), 'not.pdf');
    fs.writeFileSync(file, 'this is not a pdf');
    await expect(readPdfLines(file)).rejects.toThrow(/not a PDF/i);
    fs.rmSync(path.dirname(file), { recursive: true });
  });
});

describe('symbolText', () => {
  it('turns the Symbol-font private characters Word writes into the real ones', () => {
    expect(symbolText('105C')).toBe('105°C');
    expect(symbolText(' 3')).toBe('± 3');
    expect(symbolText('plain 20%')).toBe('plain 20%');
  });
});
