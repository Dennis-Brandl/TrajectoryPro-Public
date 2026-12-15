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
import type { DraftStep, Procedure, Relation } from '../types.ts';

const NUM = { type: 'integer' };
export const STRUCTURE_SCHEMA = {
  type: 'object', required: ['parallel', 'decisions'], additionalProperties: false,
  properties: {
    parallel: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['step', 'during'], properties: { step: NUM, during: NUM } } },
    decisions: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['before_step'], properties: { before_step: NUM } } },
  },
};

export const STRUCTURE_SYS = `You get the numbered steps of one manufacturing procedure. Steps run one after another unless the text says otherwise. Find only these two things:
- parallel: a step that the text says happens DURING or THROUGHOUT another step ("during the addition", "while heating", "continue agitation throughout"). Give the step number and the number of the step it runs during. Most procedures have few or none.
- decisions: a step that may only happen after someone gives an answer or approval ("if the lab OK's the product", "when QA approves"), or that the text calls optional ("if desired", "may be"). Give the number of that step. A step that just follows the one before it ("once the addition is complete") is NOT a decision. A step that ends on a condition ("until the temperature is below 100 C") is NOT a decision.
Return empty lists when the procedure is a plain sequence.`;

const OPTIONAL = /\bif desired\b|\boptional(?:ly)?\b|\bmay\b/i;

/** The question a Yes/No step asks, made from the step's precondition by code. */
export function questionFor(step: DraftStep): string {
  const raw = step.precondition.replace(/\s+/g, ' ').trim().replace(/[.;,:!]+$/, '');
  if (raw.endsWith('?')) return raw;
  let q = raw.replace(/^(?:only if|if|when|once|after|provided that|provided)\s+/i, '');
  if (q === '' || OPTIONAL.test(raw) || /^(?:desired|required|needed|necessary)$/i.test(q)) q = step.label.replace(/[.?]+$/, '');
  return `${q.charAt(0).toUpperCase()}${q.slice(1)}?`;
}

/**
 * Asks the model which steps run alongside another and which wait for an answer. Code keeps a decision
 * only where the step has a precondition, and writes the question itself.
 */
export async function findRelations(procedure: Procedure, model: Model, cfg: BuzzConfig): Promise<{ relations: Relation[]; failure?: string }> {
  const steps = [...procedure.steps].sort((a, b) => a.order - b.order);
  if (steps.length < 2 && !steps.some((s) => s.precondition !== '')) return { relations: [] };
  const listing = steps.map((s, i) => {
    const extra = [s.endCondition && `ends when: ${s.endCondition}`, s.precondition && `only if: ${s.precondition}`].filter(Boolean).join('; ');
    // The quote is cut short so that a long procedure still fits a small model's context.
    const quote = s.sourceQuote.length > 160 ? `${s.sourceQuote.slice(0, 160)}…` : s.sourceQuote;
    return `${i + 1}. ${s.label} — "${quote}"${extra ? ` [${extra}]` : ''}`;
  }).join('\n');
  const answer = await model<{ parallel: { step: number; during: number }[]; decisions: { before_step: number }[] }>(
    { system: STRUCTURE_SYS, user: `Procedure: ${procedure.name}\n\n${listing}`, schema: STRUCTURE_SCHEMA, schemaName: 'structure' }, cfg);
  if (!answer.ok) return { relations: [], failure: answer.reason };

  const at = (n: number): DraftStep | undefined => steps[n - 1];
  const relations: Relation[] = [];
  const seen = new Set<string>();
  for (const p of answer.value.parallel) {
    const a = at(p.step);
    const b = at(p.during);
    if (!a || !b || seen.has(`p${a.id}|${b.id}`)) continue;
    seen.add(`p${a.id}|${b.id}`);
    relations.push({ kind: 'parallel', stepId: a.id, withStepId: b.id });
  }
  for (const d of answer.value.decisions) {
    const s = at(d.before_step);
    if (!s || s.precondition === '' || seen.has(`d${s.id}`)) continue;
    seen.add(`d${s.id}`);
    relations.push({ kind: 'decision', beforeStepId: s.id, question: questionFor(s), optional: OPTIONAL.test(s.precondition) });
  }
  return { relations };
}
