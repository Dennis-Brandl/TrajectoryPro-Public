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
import type { ExtractedDocument, Section, SectionClass } from '../types.ts';
import { classifySections, groupProcedures } from './classify.ts';

const cfg = loadConfig({});
const sec = (id: string, heading: string, text: string | null, cls?: SectionClass): Section => ({
  id, heading, class: cls,
  paragraphs: text === null ? [] : [{ id: `p-${id}`, page: 1, text, fromTable: false }],
});
const docOf = (sections: Section[], fileName = 'memo.pdf'): ExtractedDocument => ({ fileName, pageCount: 1, sections, setAside: [] });

describe('classifySections', () => {
  it('sets the class the model gives on every section, one call per section', async () => {
    const model = fakeModel({ classify: [{ class: 'background' }, { class: 'equipment' }, { class: 'procedure' }] });
    const doc = docOf([sec('s1', 'MEMO', 'We bought a plant.'), sec('s2', 'Process Information', 'A1 and A2 are agitators.'), sec('s3', 'Product: Grease', 'Put a heel in the reactor.')]);
    const seen: string[] = [];
    const out = await classifySections(doc, model, cfg, (done, total) => seen.push(`${done}/${total}`));
    expect(out.doc.sections.map((s) => s.class)).toEqual(['background', 'equipment', 'procedure']);
    expect(out.failures).toEqual([]);
    expect(model.calls).toHaveLength(3);
    expect(seen).toEqual(['1/3', '2/3', '3/3']);
    expect(doc.sections[0].class).toBeUndefined();
  });

  it('sends the heading and only the first 120 words of the section', async () => {
    const model = fakeModel({ classify: () => ({ class: 'procedure' }) });
    const long = Array.from({ length: 300 }, (_, i) => `w${i}`).join(' ');
    await classifySections(docOf([sec('s1', 'Product: Grease', long)]), model, cfg);
    const user = model.calls[0].user;
    expect(user).toContain('Product: Grease');
    expect(user).toContain('w119');
    expect(user).not.toContain('w120');
    expect(model.calls[0].schema).toMatchObject({ properties: { class: { enum: ['procedure', 'equipment', 'rules', 'background'] } } });
  });

  it('leaves a section background and records a failure when the call fails', async () => {
    const model = fakeModel({ classify: [{ fail: 'the answer was empty' }, { class: 'procedure' }] });
    const out = await classifySections(docOf([sec('s1', 'A', 'text one'), sec('s2', 'B', 'text two')]), model, cfg);
    expect(out.doc.sections.map((s) => s.class)).toEqual(['background', 'procedure']);
    expect(out.failures).toEqual([{ stage: 'classify', pieceId: 's1', reason: 'the answer was empty' }]);
  });

  it('does not ask about a section with no text', async () => {
    const model = fakeModel({ classify: [{ class: 'procedure' }] });
    const out = await classifySections(docOf([sec('s1', 'Title Page', null), sec('s2', 'Steps', 'Heat it.')]), model, cfg);
    expect(out.doc.sections.map((s) => s.class)).toEqual(['background', 'procedure']);
    expect(model.calls).toHaveLength(1);
  });
});

describe('groupProcedures', () => {
  it('makes one procedure per run of procedure sections, named from the first heading', () => {
    const doc = docOf([
      sec('s1', 'Scope', 'x', 'background'),
      sec('s2', 'Preparation', 'x', 'procedure'), sec('s3', 'Mixing', 'x', 'procedure'),
      sec('s4', 'Cleaning rules', 'x', 'rules'),
      sec('s5', 'Packing', 'x', 'procedure'),
    ]);
    expect(groupProcedures(doc)).toEqual([
      { id: 'proc1', name: 'Preparation', sectionIds: ['s2', 's3'] },
      { id: 'proc2', name: 'Packing', sectionIds: ['s5'] },
    ]);
  });

  it('starts a new procedure at each heading that names a product or procedure', () => {
    const doc = docOf([
      sec('s1', 'Product: Quick Release Grease', 'x', 'procedure'),
      sec('s2', 'Product: Velvet Rubber Coating Base', 'x', 'procedure'),
      sec('s3', 'Procedure - Baby Blue Bunting Bleach', 'x', 'procedure'),
      sec('s4', 'Finishing', 'x', 'procedure'),
    ]);
    expect(groupProcedures(doc)).toEqual([
      { id: 'proc1', name: 'Quick Release Grease', sectionIds: ['s1'] },
      { id: 'proc2', name: 'Velvet Rubber Coating Base', sectionIds: ['s2'] },
      { id: 'proc3', name: 'Baby Blue Bunting Bleach', sectionIds: ['s3', 's4'] },
    ]);
  });

  it('names a procedure with no heading, or only a general one, after the file', () => {
    expect(groupProcedures(docOf([sec('s1', '', 'x', 'procedure')], 'Simple Syrup SOP.pdf'))).toEqual([{ id: 'proc1', name: 'Simple Syrup SOP', sectionIds: ['s1'] }]);
    expect(groupProcedures(docOf([sec('s1', 'Process', 'x', 'procedure')], 'risable.pdf'))[0].name).toBe('risable');
    expect(groupProcedures(docOf([sec('s1', '5. Procedure', 'x', 'procedure')], 'risable.pdf'))[0].name).toBe('risable');
  });

  it('gives nothing for a document with no procedure section', () => {
    expect(groupProcedures(docOf([sec('s1', 'Scope', 'x', 'background'), sec('s2', 'Kit', 'x', 'equipment')]))).toEqual([]);
  });
});
