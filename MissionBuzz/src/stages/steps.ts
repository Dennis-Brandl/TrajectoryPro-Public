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
import type { DraftStep, ExtractedDocument, Failure, Procedure, StepValue, ValueKind } from '../types.ts';
import { chunkParagraph, quoteFound } from './chunk.ts';

const TEXT = { type: 'string' };
export const STEP_SCHEMA = {
  type: 'object', required: ['steps'], additionalProperties: false,
  properties: { steps: { type: 'array', items: {
    type: 'object', additionalProperties: false,
    required: ['source_quote', 'verb', 'summary', 'equipment', 'materials', 'parameters', 'ends_when', 'only_if'],
    properties: {
      source_quote: TEXT, verb: TEXT, summary: TEXT, equipment: TEXT,
      materials: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['name', 'amount'], properties: { name: TEXT, amount: TEXT } } },
      parameters: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['name', 'value'], properties: { name: TEXT, value: TEXT } } },
      ends_when: TEXT, only_if: TEXT,
    },
  } } },
};

export const STEP_SYS = `You read one piece of a manufacturing procedure and list the processing steps in it, in order.
One step = one thing done to the batch or product (charge a material, heat, hold, agitate, transfer, rinse, sample, wait for approval, add a layer).
Rules:
- source_quote: the exact words from the text this step comes from. Copy them, do not paraphrase.
- verb: the single verb the text uses (e.g. "charge", "heat", "rinse").
- summary: a short label for this step, e.g. "Charge RM6 heel".
- equipment: the vessel or equipment named, or "" if the text does not say.
- materials: each material with its amount exactly as written. A mixture of several materials added together is ONE step with several materials.
- parameters: every other number or setting (temperature, time, rate, speed, pressure, size, tolerance), value exactly as written.
- ends_when: the condition that ends the step ("temperature below 100 C", "at least 15 minutes"), or "".
- only_if: a condition that must be true before the step may happen ("lab has approved the batch", "if desired"), or "".
- A sentence that names two different actions ("put the heel in the reactor and heat it", "heat to 135 C and hold for 57 minutes") is two steps, each quoting its own part of the sentence.
- A numbered row ("3. Mix in a layer of X (1 cm high)") is one step.
Do not invent steps, materials or numbers that are not in the text. Ignore explanations and notes that are not actions.`;

interface ModelStep {
  source_quote: string; verb: string; summary: string; equipment: string;
  materials: { name: string; amount: string }[]; parameters: { name: string; value: string }[];
  ends_when: string; only_if: string;
}

/** The kind of a value the model found, from its name first and then from how the value is written. */
export function valueKind(name: string, value: string): ValueKind {
  const n = name.toLowerCase();
  const v = value.toLowerCase();
  if (n.includes('temp')) return 'TargetTemperature';
  if (n.includes('time') || n.includes('duration')) return 'Duration';
  if (n.includes('rate')) return 'Rate';
  if (n.includes('speed') || n.includes('agitation')) return 'Speed';
  if (n.includes('pressure')) return 'Pressure';
  if (n.includes('destination')) return 'Destination';
  if (/°\s?[cf]\b|\bdegrees?\b/.test(v)) return 'TargetTemperature';
  if (/\bper (?:minute|hour|second|min|hr)\b|\/\s?(?:min|hr|h|s)\b/.test(v)) return 'Rate';
  if (/\brpm\b/.test(v)) return 'Speed';
  if (/\bpsi[ag]?\b|\bk?pa\b|\bm?bar\b/.test(v) || /\d\s?(?:psi|bar)\b/.test(v)) return 'Pressure';
  if (/\b(?:min(?:ute)?s?|hours?|hrs?|sec(?:ond)?s?)\b/.test(v)) return 'Duration';
  return 'Other';
}

const firstWords = (text: string, n: number): string => text.split(/\s+/).filter(Boolean).slice(0, n).join(' ');
const clean = (s: unknown): string => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : '');
// "Note: ..." is a remark. "Note the batch weight ..." is an instruction.
const isNote = (text: string): boolean => /^notes?\s*[:.\-–—]/i.test(text) && text.split(/\s+/).length <= 40;

/**
 * Lists the steps of every procedure, one model call per paragraph (or per piece of a long paragraph).
 * A step is never dropped: a quote that is not in the paragraph is marked, and a failed call leaves the
 * paragraph's own words in place as one marked step.
 */
export async function extractSteps(
  doc: ExtractedDocument, procedures: { id: string; name: string; sectionIds: string[] }[],
  model: Model, cfg: BuzzConfig, onProgress?: (done: number, total: number) => void,
): Promise<{ procedures: Procedure[]; failures: Failure[] }> {
  const failures: Failure[] = [];
  const work = procedures.map((proc) => {
    const paragraphs = doc.sections.filter((s) => proc.sectionIds.includes(s.id)).flatMap((s) => s.paragraphs);
    const notes = paragraphs.filter((p) => isNote(p.text)).map((p) => p.text);
    const pieces = paragraphs.filter((p) => !isNote(p.text)).flatMap((p) => chunkParagraph(p.text, cfg.chunkWords).map((text) => ({ paragraph: p, text })));
    return { proc, notes, pieces };
  });
  const total = work.reduce((n, w) => n + w.pieces.length, 0);
  let done = 0;

  const out: Procedure[] = [];
  for (const { proc, notes, pieces } of work) {
    const steps: DraftStep[] = [];
    const add = (paragraphId: string, fields: Omit<DraftStep, 'id' | 'procedureId' | 'paragraphId' | 'order'>): void => {
      const order = steps.length + 1;
      steps.push({ id: `${proc.id}-${order}`, procedureId: proc.id, paragraphId, order, ...fields });
    };
    for (const { paragraph, text } of pieces) {
      const user = `Procedure: ${proc.name}\n${notes.length ? `${notes.join('\n')}\n` : ''}\nText:\n${text}`;
      const answer = await model<{ steps: ModelStep[] }>({ system: STEP_SYS, user, schema: STEP_SCHEMA, schemaName: 'steps' }, cfg);
      if (!answer.ok) {
        failures.push({ stage: 'steps', pieceId: paragraph.id, reason: answer.reason });
        add(paragraph.id, { sourceQuote: text, verb: '', label: firstWords(text, 8), equipment: '', materials: [], values: [], endCondition: '', precondition: '', marks: ['extract_failed'] });
      } else {
        for (const s of answer.value.steps) {
          const sourceQuote = clean(s.source_quote);
          const values: StepValue[] = s.parameters
            .map((p) => ({ name: clean(p.name), value: clean(p.value) }))
            .filter((p) => p.value !== '')
            .map((p) => ({ kind: valueKind(p.name, p.value), ...p }));
          add(paragraph.id, {
            sourceQuote, verb: clean(s.verb).toLowerCase(),
            label: clean(s.summary) || firstWords(sourceQuote, 8).replace(/[.,;:]$/, '') || clean(s.verb),
            equipment: clean(s.equipment),
            materials: s.materials.map((m) => ({ name: clean(m.name), amount: clean(m.amount) })).filter((m) => m.name !== ''),
            values, endCondition: clean(s.ends_when), precondition: clean(s.only_if),
            marks: quoteFound(sourceQuote, paragraph.text) ? [] : ['check_wording'],
          });
        }
      }
      onProgress?.(++done, total);
    }
    out.push({ ...proc, steps, relations: [], structureNotResolved: false });
  }
  return { procedures: out, failures };
}
