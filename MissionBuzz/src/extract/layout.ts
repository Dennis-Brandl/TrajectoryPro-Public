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

import type { ExtractedDocument, Paragraph, Section, SetAside } from '../types.ts';

/** One run of text on a page. `y` grows down the page. A table row or a two-column line has several. */
export interface LineFrag { text: string; x: number; y: number; size: number; bold?: boolean }
export interface PageLines { page: number; lines: LineFrag[]; hasText: boolean; imageCount?: number }

interface Row { page: number; region: number; y: number; x: number; size: number; bold: boolean; text: string; frags: LineFrag[] }
type Item =
  | { kind: 'row'; row: Row }
  | { kind: 'table'; page: number; region: number; paragraphs: string[] | null; note: string };

const ROW_TOLERANCE = 3;
const COLUMN_TOLERANCE = 10;
const LIST_MARKER = /^(?:[•▪◦·*–-]|\(?\d{1,2}[.)]|\(?[A-Za-z][.)])\s/;
const PAGE_NUMBER = /\bpage\s+\d+(\s+of\s+\d+)?$/i;

const tidy = (s: string): string => s.replace(/\s+/g, ' ').trim();
const lineHeight = (size: number): number => size * 1.2;
const words = (s: string): number => (s ? s.split(' ').length : 0);

function toRows(frags: LineFrag[], page: number, region: number): Row[] {
  const sorted = [...frags].sort((a, b) => a.y - b.y || a.x - b.x);
  const groups: LineFrag[][] = [];
  for (const f of sorted) {
    const last = groups[groups.length - 1];
    if (last && Math.abs(f.y - last[0].y) <= ROW_TOLERANCE) last.push(f);
    else groups.push([f]);
  }
  return groups.map((g) => {
    const fr = g.sort((a, b) => a.x - b.x);
    const main = fr.reduce((a, b) => (b.text.length > a.text.length ? b : a));
    return {
      page, region, y: main.y, x: fr[0].x, size: main.size, bold: fr.every((f) => f.bold === true),
      text: tidy(fr.map((f) => f.text).join(' ')), frags: fr,
    };
  });
}

/**
 * Running headers and footers: the top or bottom line of a page when the same line sits at the same
 * place on three or more pages (or on both pages of a two-page document), and a bottom line that carries a page number. Only the top and bottom
 * lines are looked at, so a sentence the text itself repeats on several pages is kept.
 */
function dropHeadersAndFooters(pages: PageLines[]): PageLines[] {
  const key = (r: Row): string => `${Math.round(r.y)}|${r.text.replace(/\d+/g, '#')}`;
  const edges = pages.map((p) => {
    const rows = toRows(p.lines, p.page, 0);
    return rows.length > 1 ? [rows[0], rows[rows.length - 1]] : [];
  });
  const seen = new Map<string, number>();
  for (const pair of edges) for (const k of new Set(pair.map(key))) seen.set(k, (seen.get(k) ?? 0) + 1);
  // Three pages, or both pages of a two-page document.
  const needed = pages.length === 2 ? 2 : 3;
  return pages.map((p, i) => {
    const drop = new Set<LineFrag>();
    edges[i].forEach((r, which) => {
      const pageNumberFoot = which === 1 && r.frags.some((f) => PAGE_NUMBER.test(tidy(f.text)));
      if (seen.get(key(r))! >= needed || pageNumberFoot) for (const f of r.frags) drop.add(f);
    });
    return { ...p, lines: p.lines.filter((f) => !drop.has(f)) };
  });
}

/** Two columns of prose: most rows hold exactly two long runs, the second always starting at the same x. */
function splitColumns(frags: LineFrag[]): LineFrag[][] {
  const rows = toRows(frags, 0, 0);
  const pairs = rows.filter((r) => r.frags.length === 2);
  if (pairs.length < 5 || pairs.length < rows.length * 0.5) return [frags];
  const rightXs = pairs.map((r) => r.frags[1].x).sort((a, b) => a - b);
  const median = rightXs[Math.floor(rightXs.length / 2)];
  if (rightXs.filter((x) => Math.abs(x - median) <= 12).length < pairs.length * 0.8) return [frags];
  const avg = (i: number): number => pairs.reduce((n, r) => n + r.frags[i].text.length, 0) / pairs.length;
  if (avg(0) < 25 || avg(1) < 25) return [frags];
  const cut = median - 12;
  return [frags.filter((f) => f.x < cut), frags.filter((f) => f.x >= cut)];
}

/** A table starting at rows[i]: three or more rows of three or more aligned columns. */
function readTable(rows: Row[], i: number, after = 0): { end: number; item: Item; lastStep: number } | null {
  if (rows[i].frags.length < 3) return null;
  const cols = rows[i].frags.map((f) => f.x);
  const colOf = (x: number): number => cols.findIndex((c) => Math.abs(c - x) <= COLUMN_TOLERANCE);
  const lh = lineHeight(rows[i].size);
  let full = 1;
  let j = i + 1;
  for (; j < rows.length; j++) {
    const r = rows[j];
    const gap = r.y - rows[j - 1].y;
    if (gap > 3.2 * lh) break;
    const matched = r.frags.filter((f) => colOf(f.x) >= 0).length;
    if (matched < r.frags.length) {
      if (r.frags.length < 3 || matched < 2) break;
      for (const f of r.frags) if (colOf(f.x) < 0) cols.push(f.x);
      cols.sort((a, b) => a - b);
    }
    // A long single run in the first column after a gap is the text below the table, not a cell.
    if (r.frags.length === 1 && colOf(r.frags[0].x) === 0 && gap > 1.5 * lh && r.text.length > 40) break;
    if (r.frags.length >= 3) full++;
  }
  if (full < 3) return null;

  const tableRows = rows.slice(i, j);
  const logical: string[][] = [];
  for (const r of tableRows) {
    const startsRow = r.frags.some((f) => colOf(f.x) === 0);
    if (startsRow || logical.length === 0) logical.push(cols.map(() => ''));
    const cells = logical[logical.length - 1];
    for (const f of r.frags) {
      const c = colOf(f.x);
      cells[c] = tidy(`${cells[c]} ${f.text}`);
    }
  }
  const stepNumber = (cells: string[]): number => (/^\d+\.?$/.test(cells[0]) ? parseInt(cells[0], 10) : NaN);
  const dataRows = Number.isNaN(stepNumber(logical[0])) ? logical.slice(1) : logical;
  // Steps are numbered from 1, or carry on from the step table before this one (a table that runs over a page).
  const first = dataRows.length > 0 ? stepNumber(dataRows[0]) : NaN;
  const start = first === 1 || (after > 0 && first === after + 1) ? first : NaN;
  const numbered = dataRows.length >= (start === 1 ? 2 : 1) && dataRows.every((cells, k) => stepNumber(cells) === start + k);
  const paragraphs = numbered
    ? dataRows.map((cells, k) => {
        const rest = cells.slice(2).filter((c) => c !== '');
        return `${start + k}. ${cells[1] ?? ''}${rest.length ? ` (${rest.join('; ')})` : ''}`;
      })
    : null;
  const note = `${logical.length} rows starting "${tableRows[0].text.slice(0, 60)}", not read as steps`;
  return { end: j, item: { kind: 'table', page: rows[i].page, region: rows[i].region, paragraphs, note }, lastStep: numbered ? start + dataRows.length - 1 : 0 };
}

export function layoutDocument(fileName: string, rawPages: PageLines[]): ExtractedDocument {
  const setAside: SetAside[] = [];
  const pages = dropHeadersAndFooters(rawPages.map((p) => ({ ...p, lines: p.lines.filter((f) => tidy(f.text) !== '') })));

  // Reading order: page by page, left column before right column.
  const items: Item[] = [];
  const allRows: Row[] = [];
  let region = 0;
  // The number of the last row of the step table just read; 0 when the last thing read was not a step table.
  let lastStep = 0;
  for (const p of pages) {
    if (p.imageCount && p.imageCount > 0) setAside.push({ kind: 'figure', page: p.page, note: 'not read' });
    for (const column of splitColumns(p.lines)) {
      region++;
      const rows = toRows(column, p.page, region);
      for (let i = 0; i < rows.length; ) {
        const table = readTable(rows, i, lastStep);
        if (table) { items.push(table.item); i = table.end; lastStep = table.lastStep; }
        else { items.push({ kind: 'row', row: rows[i] }); allRows.push(rows[i]); i++; lastStep = 0; }
      }
    }
  }

  // The size and weight most of the text is set in.
  const bySize = new Map<number, number>();
  let boldChars = 0;
  let chars = 0;
  for (const r of allRows) {
    const s = Math.round(r.size * 2) / 2;
    bySize.set(s, (bySize.get(s) ?? 0) + r.text.length);
    chars += r.text.length;
    if (r.bold) boldChars += r.text.length;
  }
  const bodySize = [...bySize.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 12;
  const bodyBold = chars > 0 && boldChars > chars / 2;

  // The usual distance between lines. In a double-spaced document it is about twice the type size.
  const gaps = new Map<number, number>();
  for (let k = 1; k < allRows.length; k++) {
    const g = allRows[k].y - allRows[k - 1].y;
    // Only a full line that stops in the middle of a sentence says how far apart the lines of a paragraph are.
    const upper = allRows[k - 1].text;
    const midSentence = upper.length >= 40 && !/[.!?:]["')\]]?$/.test(upper);
    if (midSentence && allRows[k].region === allRows[k - 1].region && g > 0) gaps.set(Math.round(g), (gaps.get(Math.round(g)) ?? 0) + 1);
  }
  const pitch = [...gaps.entries()].sort((a, b) => b[1] - a[1])[0];
  const usualGap = pitch && pitch[1] >= 2 ? pitch[0] : 0;
  /** Lines closer than this belong to one paragraph. */
  const joinGap = (size: number): number => Math.max(1.5 * lineHeight(size), 1.25 * usualGap);

  const rowAt = (k: number): Row | undefined => {
    const it = items[k];
    return it && it.kind === 'row' ? it.row : undefined;
  };
  /** A short line with space above and below it: a heading only if its neighbours are not the same kind of line. */
  const standsAlone = (k: number): boolean => {
    const r = rowAt(k);
    if (!r) return false;
    const n = words(r.text);
    if (n === 0 || n > 8 || LIST_MARKER.test(r.text) || /[.;,:]$/.test(r.text) || !/^[A-Z0-9]/.test(r.text)) return false;
    const prev = rowAt(k - 1);
    const next = rowAt(k + 1);
    const limit = joinGap(r.size);
    const gapBefore = !prev || prev.region !== r.region || r.y - prev.y > limit;
    const gapAfter = !!next && next.region === r.region && next.y - r.y > limit;
    return gapBefore && gapAfter;
  };
  const isHeading = (k: number): boolean => {
    const r = rowAt(k)!;
    const n = words(r.text);
    if (n === 0 || n > 12) return false;
    const numbered = LIST_MARKER.test(r.text);
    // A numbered line is a heading ("5. Procedure") only when it is set apart by its type and is short.
    // A longer one is the title of a step ("1. Charge 500 kg of RM6 to the reactor") and stays in the text.
    if (numbered && n >= 5) return false;
    if (r.size >= bodySize * 1.15) return true;
    if (r.bold && !bodyBold && !/[.;,]$/.test(r.text)) return true;
    if (numbered) return false;
    // Several short lines in a row, each standing alone, are terse instructions, not headings.
    return standsAlone(k) && !standsAlone(k - 1) && !standsAlone(k + 1);
  };

  const sections: Section[] = [];
  const perPage = new Map<number, number>();
  let open: { text: string; page: number; last: Row } | null = null;
  let lastHeadingRow: Row | null = null;

  const section = (): Section => {
    if (sections.length === 0) sections.push({ id: 's1', heading: '', paragraphs: [] });
    return sections[sections.length - 1];
  };
  const addParagraph = (text: string, page: number, fromTable: boolean): void => {
    const n = (perPage.get(page) ?? 0) + 1;
    perPage.set(page, n);
    const paragraph: Paragraph = { id: `p${page}-${n}`, page, text, fromTable };
    section().paragraphs.push(paragraph);
  };
  const close = (): void => {
    if (open) addParagraph(open.text, open.page, false);
    open = null;
  };
  const append = (text: string, next: string): string =>
    /[A-Za-z]-$/.test(text) && /^[a-z]/.test(next) ? text.slice(0, -1) + next : `${text} ${next}`;

  for (let k = 0; k < items.length; k++) {
    const it = items[k];
    if (it.kind === 'table') {
      close();
      lastHeadingRow = null;
      if (it.paragraphs) for (const t of it.paragraphs) addParagraph(t, it.page, true);
      else setAside.push({ kind: 'table', page: it.page, note: it.note });
      continue;
    }
    const r = it.row;
    if (isHeading(k)) {
      close();
      const prev = lastHeadingRow as Row | null;
      const continues = prev !== null && prev.region === r.region && prev.size === r.size
        && r.y - prev.y <= 1.5 * lineHeight(r.size) && section().paragraphs.length === 0;
      if (continues) section().heading = `${section().heading} ${r.text}`;
      else sections.push({ id: `s${sections.length + 1}`, heading: r.text, paragraphs: [] });
      lastHeadingRow = r;
      continue;
    }
    lastHeadingRow = null;
    const cur = open as { text: string; page: number; last: Row } | null;
    if (cur) {
      const sameRegion = cur.last.region === r.region;
      const near = sameRegion && r.y - cur.last.y <= joinGap(Math.max(r.size, cur.last.size));
      const carried = !sameRegion && !/[.!?:]["')\]]?$/.test(cur.text) && /^[a-z]/.test(r.text);
      if ((near || carried) && !LIST_MARKER.test(r.text)) {
        cur.text = append(cur.text, r.text);
        cur.last = r;
        continue;
      }
      close();
    }
    open = { text: r.text, page: r.page, last: r };
  }
  close();

  // Section ids count every section, including one made only to hold text before the first heading.
  sections.forEach((s, i) => { s.id = `s${i + 1}`; });
  return { fileName, pageCount: rawPages.length, sections, setAside };
}
