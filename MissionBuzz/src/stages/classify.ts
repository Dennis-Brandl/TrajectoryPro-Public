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

import type { BuzzConfig } from '../config.ts';
import type { Model } from '../model/client.ts';
import type { ExtractedDocument, Failure, SectionClass } from '../types.ts';

export const CLASSIFY_SCHEMA = {
  type: 'object', required: ['class'], additionalProperties: false,
  properties: { class: { type: 'string', enum: ['procedure', 'equipment', 'rules', 'background'] } },
};

export const CLASSIFY_SYS = `You sort one section of a manufacturing document into one class.
- procedure: text that tells someone or something what to do to make the product, in order (charge, heat, mix, transfer, pour, add a layer). A numbered list of steps is a procedure.
- equipment: a description of the plant, vessels, valves, instruments or tools and what they can do.
- rules: safety, cleaning or use restrictions that apply in general, not one step of making the product.
- background: everything else: introductions, purpose, memo headers, lists of materials, quality targets, signatures.
Answer with the one class that fits most of the section.`;

const CLASS_WORDS = 120;

export async function classifySections(
  doc: ExtractedDocument, model: Model, cfg: BuzzConfig, onProgress?: (done: number, total: number) => void,
  /** Classes the author has set: these sections are not asked about. */
  fixed: Record<string, SectionClass> = {},
): Promise<{ doc: ExtractedDocument; failures: Failure[] }> {
  const failures: Failure[] = [];
  const sections = [];
  let done = 0;
  for (const section of doc.sections) {
    let cls: SectionClass = 'background';
    const words = section.paragraphs.map((p) => p.text).join('\n').split(/\s+/).filter(Boolean);
    if (fixed[section.id]) cls = fixed[section.id];
    else if (words.length > 0) {
      const user = `Heading: ${section.heading || '(none)'}\n\nStart of the section:\n${words.slice(0, CLASS_WORDS).join(' ')}`;
      const answer = await model<{ class: SectionClass }>({ system: CLASSIFY_SYS, user, schema: CLASSIFY_SCHEMA, schemaName: 'classify' }, cfg);
      if (answer.ok) cls = answer.value.class;
      else failures.push({ stage: 'classify', pieceId: section.id, reason: answer.reason });
    }
    sections.push({ ...section, class: cls });
    onProgress?.(++done, doc.sections.length);
  }
  return { doc: { ...doc, sections }, failures };
}

// "Product: Quick Release Grease" names a procedure of its own; "Mixing" is a part of the one before it.
const NAMED = /^(?:product|procedure|recipe|sop|work instruction|formula)\s*(?:[:–-]|\bfor\b)\s*(\S.*)$/i;
// A heading that says only "this is the procedure" gives no name.
const GENERAL = /^(?:[\d.]+\s*)?(?:process|procedure|method|steps|instructions|work instructions?)$/i;

export function groupProcedures(doc: ExtractedDocument): { id: string; name: string; sectionIds: string[] }[] {
  const fileName = doc.fileName.replace(/\.pdf$/i, '');
  const out: { id: string; name: string; sectionIds: string[] }[] = [];
  let open = false;
  for (const section of doc.sections) {
    if (section.class !== 'procedure') { open = false; continue; }
    const named = NAMED.exec(section.heading.trim());
    if (open && !named) { out[out.length - 1].sectionIds.push(section.id); continue; }
    const heading = section.heading.trim();
    const name = named ? named[1].trim() : heading === '' || GENERAL.test(heading) ? fileName : heading;
    out.push({ id: `proc${out.length + 1}`, name, sectionIds: [section.id] });
    open = true;
  }
  return out;
}
