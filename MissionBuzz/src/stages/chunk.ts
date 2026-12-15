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

const ABBREVIATIONS = new Set(['e.g', 'i.e', 'approx', 'no', 'nos', 'fig', 'vs', 'etc', 'gm', 'gms', 'min', 'max', 'temp', 'dia', 'ca', 'wt', 'vol', 'qty', 'ref', 'dept', 'mr', 'mrs', 'dr', 'st', 'inc', 'ltd']);

/** The sentences of a paragraph. A full stop inside a number, after an abbreviation or after a list number does not end one. */
export function sentences(text: string): string[] {
  const out: string[] = [];
  let start = 0;
  const ender = /[.!?]["')\]]*\s+/g;
  for (let m = ender.exec(text); m; m = ender.exec(text)) {
    const end = m.index + m[0].length;
    const next = text[end];
    if (next === undefined || !/[A-Z0-9("'“‘#]/.test(next)) continue;
    const before = text.slice(start, m.index);
    const lastWord = (before.split(/\s+/).pop() ?? '').toLowerCase().replace(/^[("']+/, '');
    if (text[m.index] === '.' && (ABBREVIATIONS.has(lastWord) || /^\(?\d{1,2}$/.test(before.trim()))) continue;
    out.push(text.slice(start, end).trim());
    start = end;
  }
  const rest = text.slice(start).trim();
  if (rest) out.push(rest);
  return out;
}

const wordCount = (s: string): number => s.split(/\s+/).filter(Boolean).length;

/** Splits a long paragraph into pieces of at most `maxWords` words, cutting at sentence ends only. */
export function chunkParagraph(text: string, maxWords: number): string[] {
  const tidy = text.replace(/\s+/g, ' ').trim();
  if (wordCount(tidy) <= maxWords) return tidy ? [tidy] : [];
  const chunks: string[] = [];
  let current = '';
  for (const s of sentences(tidy)) {
    if (current && wordCount(current) + wordCount(s) > maxWords) { chunks.push(current); current = ''; }
    current = current ? `${current} ${s}` : s;
  }
  if (current) chunks.push(current);
  return chunks;
}

const plain = (s: string): string => s
  .replace(/[‘’`]/g, "'").replace(/[“”]/g, '"').replace(/[–—−]/g, '-')
  .replace(/\s+/g, ' ').toLowerCase()
  .replace(/^[\s.,;:!?"'()[\]-]+|[\s.,;:!?"'()[\]-]+$/g, '');

/** True when the quoted words really are in the paragraph, whatever the spacing, case and end punctuation. */
export function quoteFound(quote: string, paragraph: string): boolean {
  const q = plain(quote);
  return q !== '' && plain(paragraph).includes(q);
}
