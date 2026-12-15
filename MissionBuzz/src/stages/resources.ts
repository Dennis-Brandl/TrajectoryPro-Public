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
import type { DraftResource, ExtractedDocument, Failure, ResourceRule } from '../types.ts';
import { sentences } from './chunk.ts';

export interface RuleSentence { sentence: string; page: number; paragraphId: string }

// Wording that states a restriction whatever it is about.
const ALWAYS = /\bonly one\b|\bat a time\b|\bexclusive(?:ly)?\b|\bin use\b|\b(?:do|must|shall|should) not contaminate\b|\bmust be cleaned\b.*\bbefore\b/i;
// Wording that is a restriction only when it is about equipment ("shared with the customer" is not).
const NEAR_EQUIPMENT = /^(?:shared?|dedicated|acquired?|acquires|released?|releases|allocated?|allocates)$/i;
const EQUIPMENT = /^(?:tanks?|vessels?|reactors?|lines?|pumps?|scales?|headers?|systems?|stations?|rooms?|tools?)$/i;
const NEAR_WORDS = 8;

function isCandidate(sentence: string): boolean {
  if (ALWAYS.test(sentence)) return true;
  const words = sentence.split(/[^A-Za-z0-9]+/).filter(Boolean);
  const equipmentAt = words.flatMap((w, i) => (EQUIPMENT.test(w) ? [i] : []));
  return words.some((w, i) => NEAR_EQUIPMENT.test(w) && equipmentAt.some((e) => Math.abs(e - i) <= NEAR_WORDS));
}

/** Sentences anywhere in the document whose wording may state a rule about using a piece of equipment. Code only. */
export function findRuleSentences(doc: ExtractedDocument): RuleSentence[] {
  return candidates(doc).map(({ sentence, page, paragraphId }) => ({ sentence, page, paragraphId }));
}

function candidates(doc: ExtractedDocument): (RuleSentence & { before: string; after: string })[] {
  const out: (RuleSentence & { before: string; after: string })[] = [];
  const seen = new Set<string>();
  for (const section of doc.sections) for (const p of section.paragraphs) {
    const all = sentences(p.text.replace(/\s+/g, ' ').trim());
    all.forEach((sentence, i) => {
      if (!isCandidate(sentence) || seen.has(sentence.toLowerCase())) return;
      seen.add(sentence.toLowerCase());
      out.push({ sentence, page: p.page, paragraphId: p.id, before: all[i - 1] ?? '', after: all[i + 1] ?? '' });
    });
  }
  return out;
}

const RULES: ResourceRule[] = ['binary exclusive use', 'binary shared use with pool limits', 'countable use with pool limits'];
export const RESOURCE_SCHEMA = {
  type: 'object', required: ['restricts', 'name', 'rule', 'limit'], additionalProperties: false,
  properties: { restricts: { type: 'boolean' }, name: { type: 'string' }, rule: { type: 'string', enum: RULES }, limit: { type: ['number', 'null'] } },
};

export const RESOURCE_SYS = `You read one sentence from a manufacturing document, with the sentences around it, and answer one question: does THE SENTENCE restrict how a piece of equipment, a room or a system may be used?
- restricts: true only if the sentence says the thing may be used by one batch, unit or person at a time, is dedicated or reserved, is shared with a stated limit, exists in a limited number, must be acquired and released, must be kept free of this product, or must be cleaned before another use. An ordinary instruction to rinse, clean or use something is NOT a restriction: answer false.
- name: the equipment, room or system that is restricted, in a few words as the document names it ("weigh tank", "transfer line"). "" when restricts is false.
- rule: "binary exclusive use" when only one user at a time (or it is dedicated, or must be kept clean of other products); "binary shared use with pool limits" when several users may share it up to a stated number; "countable use with pool limits" when there is a stated number of identical units or places.
- limit: the stated number for the two "pool limits" rules, otherwise null.
Do not guess: if the sentence states no restriction, answer restricts false.`;

const titleCase = (name: string): string => name.split(/[^A-Za-z0-9#]+/).filter(Boolean).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

/** Finds use restrictions: code picks the sentences by their wording, then the model judges each one. */
export async function findResources(
  doc: ExtractedDocument, model: Model, cfg: BuzzConfig, onProgress?: (done: number, total: number) => void,
): Promise<{ resources: DraftResource[]; failures: Failure[] }> {
  const found = candidates(doc);
  const resources: DraftResource[] = [];
  const failures: Failure[] = [];
  let done = 0;
  for (const c of found) {
    const user = [c.before && `Sentence before: ${c.before}`, `THE SENTENCE: ${c.sentence}`, c.after && `Sentence after: ${c.after}`].filter(Boolean).join('\n');
    const answer = await model<{ restricts: boolean; name: string; rule: ResourceRule; limit: number | null }>(
      { system: RESOURCE_SYS, user, schema: RESOURCE_SCHEMA, schemaName: 'resource' }, cfg);
    onProgress?.(++done, found.length);
    if (!answer.ok) { failures.push({ stage: 'resources', pieceId: c.paragraphId, reason: answer.reason }); continue; }
    if (!answer.value.restricts) continue;
    const name = titleCase(answer.value.name);
    if (name === '') { failures.push({ stage: 'resources', pieceId: c.paragraphId, reason: 'the answer named no equipment' }); continue; }
    if (resources.some((r) => r.name.toLowerCase() === name.toLowerCase())) continue;
    const { rule, limit } = answer.value;
    const resource: DraftResource = { name, rule, sourceQuote: c.sentence, page: c.page };
    if (rule !== 'binary exclusive use' && typeof limit === 'number' && limit > 0) resource.limit = Math.round(limit);
    resources.push(resource);
  }
  return { resources, failures };
}
