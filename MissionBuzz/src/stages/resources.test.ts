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
import { loadConfig } from '../config.ts';
import { fakeModel } from '../model/fake.ts';
import type { ExtractedDocument, SectionClass } from '../types.ts';
import { findResources, findRuleSentences } from './resources.ts';

const cfg = loadConfig({});
function docOf(sections: [SectionClass, number, string[]][]): ExtractedDocument {
  return {
    fileName: 'x.pdf', pageCount: 9, setAside: [],
    sections: sections.map(([cls, page, paragraphs], i) => ({ id: `s${i + 1}`, heading: `H${i + 1}`, class: cls, paragraphs: paragraphs.map((text, k) => ({ id: `p${page}-${k + 1}`, page, text, fromTable: false })) })),
  };
}
const MEMO = docOf([
  ['equipment', 2, ['RM6, which is also used for flushes and general cleaning, is connected to the reactor and all three tanks as shown in the diagram. V1 through V17 are air operated on/off ball valves.']],
  ['procedure', 3, ['Transfer the reactor contents to a clean tank and start agitation. Rinse the reactor and all piping with a 5% charge of RM6.']],
  ['procedure', 4, ['Continue agitation for at least 15 minutes after the end of feed and then sample for lab release.']],
  ['procedure', 5, ['After all of the suspension is in the reactor, flush piping with 10% RM5 and sample for lab release. Do not contaminate any other equipment with this product if it can be avoided. Rinse with 5% RM6 and collect the rinse as waste.']],
]);

describe('findRuleSentences', () => {
  it('finds the one restriction sentence in the memo and not its ordinary rinses', () => {
    expect(findRuleSentences(MEMO)).toEqual([{ sentence: 'Do not contaminate any other equipment with this product if it can be avoided.', page: 5, paragraphId: 'p5-1' }]);
  });

  it.each([
    'Only one reactor at a time may use the weigh tank.',
    'The scale is for the exclusive use of the dispensing room.',
    'The transfer line is shared with Reactor 2.',
    'Tank T3 is dedicated to this product.',
    'Acquire the weigh station before dispensing.',
    'Release the transfer pump when the transfer is complete.',
    'Do not start if the header is in use.',
    'The reactor must be cleaned and inspected before a different product is made.',
    'No more than two batches may be in the cooling room AT A TIME.',
  ])('takes "%s" as a candidate', (sentence) => {
    expect(findRuleSentences(docOf([['rules', 1, [`Some other sentence first. ${sentence} And one after.`]]])).map((c) => c.sentence)).toEqual([sentence]);
  });

  it.each([
    'Rinse the reactor and all piping with RM6.',
    'The reactor must be cleaned thoroughly.',
    'The results are shared with the customer every month.',
    'She is a dedicated operator.',
    'Sample for lab release.',
    'Record the exclusiveness of nothing; the onlyone word and atatime are not matches.',
  ])('does not take "%s"', (sentence) => {
    expect(findRuleSentences(docOf([['procedure', 1, [sentence]]]))).toEqual([]);
  });

  it('looks in every class of section and gives each sentence once', () => {
    const doc = docOf([['background', 1, ['Only one batch at a time may be in the kettle.']], ['equipment', 2, ['The kettle is in use most days.']], ['rules', 3, ['The scale is shared.']], ['procedure', 4, ['Acquire the scale.']]]);
    expect(findRuleSentences(doc).map((c) => [c.page, c.paragraphId])).toEqual([[1, 'p1-1'], [2, 'p2-1'], [3, 'p3-1'], [4, 'p4-1']]);
  });
});

describe('findResources', () => {
  const WEIGH = docOf([['rules', 2, ['The plant has one weigh tank. Only one reactor at a time may use the weigh tank. It sits on the first floor.']]]);

  it('asks about each candidate with the sentences around it and builds the resource', async () => {
    const model = fakeModel({ resource: [{ restricts: true, name: 'Weigh Tank', rule: 'binary exclusive use', limit: null }] });
    const out = await findResources(WEIGH, model, cfg);
    expect(out.failures).toEqual([]);
    expect(out.resources).toEqual([{ name: 'Weigh Tank', rule: 'binary exclusive use', sourceQuote: 'Only one reactor at a time may use the weigh tank.', page: 2 }]);
    expect(model.calls).toHaveLength(1);
    expect(model.calls[0].user).toContain('The plant has one weigh tank.');
    expect(model.calls[0].user).toContain('It sits on the first floor.');
    expect(model.calls[0].schema).toMatchObject({ properties: { rule: { enum: ['binary exclusive use', 'binary shared use with pool limits', 'countable use with pool limits'] } } });
  });

  it('keeps a limit, and gives nothing when the sentence does not restrict anything', async () => {
    const doc = docOf([['rules', 1, ['No more than two batches may be in the cooling room at a time.', 'The header is in use when the light is on.']]]);
    const model = fakeModel({ resource: [{ restricts: true, name: 'cooling room', rule: 'countable use with pool limits', limit: 2 }, { restricts: false, name: '', rule: 'binary exclusive use', limit: null }] });
    const out = await findResources(doc, model, cfg);
    expect(out.resources).toEqual([{ name: 'Cooling Room', rule: 'countable use with pool limits', limit: 2, sourceQuote: 'No more than two batches may be in the cooling room at a time.', page: 1 }]);
  });

  it('merges resources with the same name, keeping the first quote', async () => {
    const doc = docOf([['rules', 1, ['Only one reactor at a time may use the weigh tank.']], ['procedure', 4, ['Acquire the weigh tank before charging.']]]);
    const model = fakeModel({ resource: [{ restricts: true, name: 'weigh tank', rule: 'binary exclusive use', limit: null }, { restricts: true, name: 'Weigh-Tank', rule: 'binary exclusive use', limit: null }] });
    const out = await findResources(doc, model, cfg);
    expect(out.resources).toHaveLength(1);
    expect(out.resources[0]).toMatchObject({ name: 'Weigh Tank', page: 1 });
  });

  it('makes no model call when no sentence is a candidate', async () => {
    const model = fakeModel({});
    const out = await findResources(docOf([['procedure', 1, ['Rinse the reactor and all piping with RM6.']]]), model, cfg);
    expect(out).toEqual({ resources: [], failures: [] });
    expect(model.calls).toHaveLength(0);
  });

  it('records a failed call, and a restriction with no name, and goes on', async () => {
    const doc = docOf([['rules', 1, ['The scale is shared.', 'The header is in use.', 'Tank T3 is dedicated to this product.']]]);
    const model = fakeModel({ resource: [{ fail: 'the answer was empty' }, { restricts: true, name: ' ', rule: 'binary exclusive use', limit: null }, { restricts: true, name: 'Tank T3', rule: 'binary exclusive use', limit: null }] });
    const seen: string[] = [];
    const out = await findResources(doc, model, cfg, (d, t) => seen.push(`${d}/${t}`));
    expect(out.resources.map((r) => r.name)).toEqual(['Tank T3']);
    expect(out.failures).toEqual([{ stage: 'resources', pieceId: 'p1-1', reason: 'the answer was empty' }, { stage: 'resources', pieceId: 'p1-2', reason: 'the answer named no equipment' }]);
    expect(seen).toEqual(['1/3', '2/3', '3/3']);
  });
});
