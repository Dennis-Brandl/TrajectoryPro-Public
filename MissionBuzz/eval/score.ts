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

import type { JobResult } from '../src/types.ts';

export interface ExpectedProcedure { name: string; steps: [number, number]; phases: string[]; decisions: number; parallel: number }
export interface Expected { procedures: ExpectedProcedure[]; resources: string[]; reuse?: string[]; note?: string }

export interface ProcedureScore {
  name: string; found: boolean; stepsFound: number; stepsExpected: [number, number]; stepsInRange: boolean; quotesVerbatimPct: number;
  phasesMatched: string[]; phasesMissing: string[]; phasesExtra: string[];
  decisionsFound: number; decisionsExpected: number; parallelFound: number; parallelExpected: number;
}
export interface ItemScore {
  item: string; procedures: ProcedureScore[]; proceduresFound: number;
  resourcesMatched: string[]; resourcesMissing: string[]; resourcesExtra: string[];
  reuseMatched: string[]; reuseMissing: string[]; failures: number; seconds: number;
}

// Different documents use different verbs for one equipment phase.
const SYNONYMS: Record<string, string> = { add: 'charge', mix: 'agitate', flush: 'rinse' };
const words = (name: string): string[] => name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).map((w) => SYNONYMS[w] ?? w);
const phaseMatches = (expected: string, actionName: string): boolean => {
  const have = new Set(words(actionName));
  const want = words(expected);
  return want.length > 0 && want.every((w) => have.has(w));
};
const same = (a: string, b: string): boolean => {
  const x = a.trim().toLowerCase();
  const y = b.trim().toLowerCase();
  return x !== '' && y !== '' && (x.includes(y) || y.includes(x));
};

/** Compares the result of one evaluation document with what a careful reader expects from it. Scores are recorded, not gated. */
export function scoreItem(result: JobResult, expected: Expected, item = ''): ItemScore {
  const actionOf = new Map(result.assignments.map((a) => [a.stepId, a.actionName]));
  const taken = new Set<string>();
  const procedures = expected.procedures.map((e): ProcedureScore => {
    const p = result.procedures.find((x) => !taken.has(x.id) && same(x.name, e.name));
    if (p) taken.add(p.id);
    const steps = p?.steps ?? [];
    const used = [...new Set(steps.map((s) => actionOf.get(s.id)).filter((n): n is string => n !== undefined))];
    const verbatim = steps.filter((s) => !s.marks.includes('check_wording') && !s.marks.includes('extract_failed')).length;
    return {
      name: e.name, found: p !== undefined, stepsFound: steps.length, stepsExpected: e.steps,
      stepsInRange: steps.length >= e.steps[0] && steps.length <= e.steps[1],
      quotesVerbatimPct: steps.length === 0 ? 0 : Math.round((100 * verbatim) / steps.length),
      phasesMatched: e.phases.filter((ph) => used.some((a) => phaseMatches(ph, a))),
      phasesMissing: e.phases.filter((ph) => !used.some((a) => phaseMatches(ph, a))),
      phasesExtra: used.filter((a) => !e.phases.some((ph) => phaseMatches(ph, a))),
      decisionsFound: p?.relations.filter((r) => r.kind === 'decision').length ?? 0, decisionsExpected: e.decisions,
      parallelFound: p?.relations.filter((r) => r.kind === 'parallel').length ?? 0, parallelExpected: e.parallel,
    };
  });
  const found = result.resources.map((r) => r.name);
  const reusedNames = new Set(result.actions.filter((a) => !a.isNew).map((a) => a.name));
  const reused = [...new Set(result.assignments.map((a) => a.actionName))].filter((n) => reusedNames.has(n));
  const reuse = expected.reuse ?? [];
  return {
    item, procedures, proceduresFound: result.procedures.filter((p) => p.steps.length > 0).length,
    resourcesMatched: expected.resources.filter((e) => found.some((f) => same(e, f))),
    resourcesMissing: expected.resources.filter((e) => !found.some((f) => same(e, f))),
    resourcesExtra: found.filter((f) => !expected.resources.some((e) => same(e, f))),
    reuseMatched: reuse.filter((e) => reused.some((r) => r.toLowerCase() === e.toLowerCase())),
    reuseMissing: reuse.filter((e) => !reused.some((r) => r.toLowerCase() === e.toLowerCase())),
    failures: result.failures.length,
    seconds: Math.round(Object.values(result.timings).reduce((a, b) => a + b, 0) / 1000),
  };
}
