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
import { chunkParagraph, quoteFound } from './chunk.ts';

describe('chunkParagraph', () => {
  it('returns a short paragraph whole', () => {
    expect(chunkParagraph('Heat it to 105°C. Hold it.', 250)).toEqual(['Heat it to 105°C. Hold it.']);
  });

  it('splits only at sentence ends and packs sentences up to the limit', () => {
    const text = 'Put a heel in the reactor. Heat it to 105°C. Add the catalyst now. Agitate at high speed.';
    expect(chunkParagraph(text, 10)).toEqual(['Put a heel in the reactor. Heat it to 105°C.', 'Add the catalyst now. Agitate at high speed.']);
  });

  it('never splits inside a number, a tolerance or an abbreviation', () => {
    const text = 'Raise it to 135°C +/- 3°C and hold. Add 1.5 kg of RM2 approx. 4 cm deep. Use no. 3 filter e.g. the fine one. Stop.';
    const chunks = chunkParagraph(text, 5);
    expect(chunks).toEqual(['Raise it to 135°C +/- 3°C and hold.', 'Add 1.5 kg of RM2 approx. 4 cm deep.', 'Use no. 3 filter e.g. the fine one.', 'Stop.']);
    expect(chunks.join(' ')).toBe(text);
  });

  it('keeps one sentence longer than the limit whole', () => {
    const long = `Add ${Array.from({ length: 30 }, (_, i) => `item${i}`).join(', ')} in that order.`;
    expect(chunkParagraph(`${long} Then stop.`, 10)).toEqual([long, 'Then stop.']);
  });
});

describe('quoteFound', () => {
  const para = 'Put a heel charge of 20% of RM6 in the reactor  and heat it to 105°C. The product can then be sampled if the lab OK’s the product.';
  it('finds a quote whatever the spacing, case and end punctuation', () => {
    expect(quoteFound('put a heel charge of 20% of RM6 in the reactor and heat it to 105°C.', para)).toBe(true);
    expect(quoteFound('"heat it to 105°C",', para)).toBe(true);
    expect(quoteFound("if the lab OK's the product", para)).toBe(true);
  });
  it('does not find words that are not there, or an empty quote', () => {
    expect(quoteFound('heat it to 110°C', para)).toBe(false);
    expect(quoteFound('', para)).toBe(false);
    expect(quoteFound(' . ', para)).toBe(false);
  });
});
