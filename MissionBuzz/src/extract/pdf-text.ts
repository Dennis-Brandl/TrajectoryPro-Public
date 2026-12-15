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
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { DEFAULTS } from '../config.ts';
import type { LineFrag, PageLines } from './layout.ts';

export class NoTextLayerError extends Error {
  pages: number[];
  constructor(pages: number[]) {
    super(`No text could be read from page ${pages.join(', ')}. Scanned pages are not supported; the PDF needs a text layer.`);
    this.name = 'NoTextLayerError';
    this.pages = pages;
  }
}

/** A file Buzz cannot take. The message is a fixed sentence with no words of the document, safe to show and store. */
export class PdfProblem extends Error {}

export interface PdfLimits { maxBytes: number; maxPages: number }

// Word writes characters set in the Symbol font as private-use code points (U+F0xx).
const SYMBOL: Record<number, string> = {
  0x2d: '−', 0x6d: 'μ', 0xa2: '′', 0xa3: '≤', 0xae: '→', 0xb0: '°', 0xb1: '±', 0xb2: '″', 0xb3: '≥',
  0xb4: '×', 0xb5: '∝', 0xb7: '•', 0xb8: '÷', 0xb9: '≠', 0xba: '≡', 0xbb: '≈', 0xd7: '⋅',
};
export function symbolText(text: string): string {
  return text.replace(/[-]/g, (ch) => {
    const code = ch.charCodeAt(0) - 0xf000;
    return SYMBOL[code] ?? (code < 0x7f ? String.fromCharCode(code) : '');
  });
}

interface Piece { text: string; x: number; y: number; right: number; size: number; bold: boolean }

/** Joins the pieces of one printed line that touch, and keeps apart those a wide gap separates (table cells, columns). */
function joinPieces(pieces: Piece[]): LineFrag[] {
  const sorted = [...pieces].sort((a, b) => a.y - b.y || a.x - b.x);
  const rows: Piece[][] = [];
  for (const p of sorted) {
    const row = rows[rows.length - 1];
    if (row && Math.abs(p.y - row[0].y) <= 3) row.push(p);
    else rows.push([p]);
  }
  const out: LineFrag[] = [];
  for (const row of rows) {
    row.sort((a, b) => a.x - b.x);
    let cur: (Piece & { longest: number }) | null = null;
    const flush = (): void => {
      if (cur && cur.text.trim() !== '') out.push({ text: cur.text.replace(/\s+/g, ' ').trim(), x: cur.x, y: cur.y, size: cur.size, bold: cur.bold });
      cur = null;
    };
    for (const p of row) {
      if (cur === null) { cur = { ...p, longest: p.text.trim().length }; continue; }
      const c: Piece & { longest: number } = cur;
      const size = Math.max(c.size, p.size);
      const gap = p.x - c.right;
      if (gap > 0.5 * size) { flush(); cur = { ...p, longest: p.text.trim().length }; continue; }
      const spaced = gap > 0.15 * size && !/\s$/.test(c.text) && !/^\s/.test(p.text);
      c.text += (spaced ? ' ' : '') + p.text;
      c.right = Math.max(c.right, p.right);
      if (p.text.trim() !== '') c.bold = c.text.trim() === p.text.trim() ? p.bold : c.bold && p.bold;
      if (p.text.trim().length > c.longest) { c.longest = p.text.trim().length; c.size = p.size; c.y = p.y; }
    }
    flush();
  }
  return out;
}

export async function readPdfLines(path: string, limits: PdfLimits = DEFAULTS): Promise<PageLines[]> {
  const bytes = fs.statSync(path).size;
  if (bytes > limits.maxBytes) throw new PdfProblem(`The file is ${bytes} bytes; the limit is ${limits.maxBytes} bytes.`);
  const data = new Uint8Array(fs.readFileSync(path));
  if (!Buffer.from(data.subarray(0, 1024)).includes('%PDF-')) throw new PdfProblem('The file is not a PDF.');

  const loading = getDocument({ data, verbosity: 0, useSystemFonts: false, disableFontFace: true, fontExtraProperties: true });
  let doc: Awaited<typeof loading.promise>;
  try {
    doc = await loading.promise;
  } catch {
    throw new PdfProblem('The file is not a PDF that can be read (it may be damaged or password protected).');
  }
  try {
    if (doc.numPages > limits.maxPages) throw new PdfProblem(`The file has ${doc.numPages} pages; the limit is ${limits.maxPages} pages.`);
    const pages: PageLines[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const height = page.getViewport({ scale: 1 }).height;
      const ops = await page.getOperatorList();
      const imageCount = ops.fnArray.filter((f) => f === OPS.paintImageXObject || f === OPS.paintInlineImageXObject || f === OPS.paintImageXObjectRepeat).length;
      const content = await page.getTextContent();
      const boldFont = new Map<string, boolean>();
      const isBold = (fontName: string): boolean => {
        if (!boldFont.has(fontName)) {
          let font: { name?: string; bold?: boolean } | undefined;
          try { font = page.commonObjs.get(fontName) as typeof font; } catch { /* font not loaded: treat as regular */ }
          boldFont.set(fontName, font?.bold === true || /bold|black|heavy/i.test(String(font?.name ?? '')));
        }
        return boldFont.get(fontName)!;
      };
      const pieces: Piece[] = [];
      for (const item of content.items) {
        // pdfjs bridges a wide gap with a blank item; the gap itself tells us more, so blanks are dropped.
        if (!('str' in item) || item.str.trim() === '') continue;
        const text = symbolText(item.str);
        if (text.trim() === '') continue;
        const x = item.transform[4];
        const size = Math.abs(item.transform[3]) || item.height || 12;
        pieces.push({ text, x, y: height - item.transform[5], right: x + item.width, size, bold: isBold(item.fontName) });
      }
      const lines = joinPieces(pieces);
      pages.push({ page: n, lines, hasText: lines.length > 0, imageCount });
      page.cleanup();
    }
    // A page with a picture and no text is a scanned page. A blank page is just skipped.
    const scanned = pages.filter((p) => !p.hasText && (p.imageCount ?? 0) > 0).map((p) => p.page);
    if (scanned.length > 0) throw new NoTextLayerError(scanned);
    return pages;
  } finally {
    await loading.destroy();
  }
}
