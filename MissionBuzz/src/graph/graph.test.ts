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
import type { DraftStep, Procedure, Relation } from '../types.ts';
import { buildGraph, type Graph } from './build.ts';
import { checkGraph } from './check.ts';

const step = (n: number, over: Partial<DraftStep> = {}): DraftStep => ({
  id: `proc1-${n}`, procedureId: 'proc1', paragraphId: 'p1-1', order: n, sourceQuote: `quote ${n}`, verb: 'heat', label: `Step ${n}`,
  equipment: '', materials: [], values: [], endCondition: '', precondition: '', marks: [], ...over,
});
const proc = (n: number, relations: Relation[] = [], over: Record<number, Partial<DraftStep>> = {}): Procedure => ({
  id: 'proc1', name: 'P', sectionIds: ['s1'], relations, structureNotResolved: false,
  steps: Array.from({ length: n }, (_, i) => step(i + 1, over[i + 1])),
});
const edges = (g: Graph): string[] => g.edges.map((e) => `${e.from}>${e.to}${e.label ? `:${e.label}` : ''}`).sort();
const S = (n: number): string => `proc1-${n}`;

describe('buildGraph', () => {
  it('makes a straight line when there are no relations', () => {
    const g = buildGraph(proc(3));
    expect(g.nodes.map((n) => n.kind)).toEqual(['start', 'action', 'action', 'action', 'end']);
    expect(edges(g)).toEqual(['a:proc1-1>a:proc1-2', 'a:proc1-2>a:proc1-3', 'a:proc1-3>end', 'start>a:proc1-1'].sort());
    expect(g.structureNotResolved).toBe(false);
    expect(checkGraph(g)).toEqual([]);
  });

  it('joins start to end for a procedure with no steps', () => {
    const g = buildGraph(proc(0));
    expect(edges(g)).toEqual(['start>end']);
    expect(checkGraph(g)).toEqual([]);
  });

  it('puts two parallel steps between a parallel node and a wait-all node', () => {
    const g = buildGraph(proc(4, [{ kind: 'parallel', stepId: S(3), withStepId: S(2) }]));
    expect(edges(g)).toEqual([
      'start>a:proc1-1', 'a:proc1-1>par:proc1-2', 'par:proc1-2>a:proc1-2', 'par:proc1-2>a:proc1-3',
      'a:proc1-2>wait:proc1-2', 'a:proc1-3>wait:proc1-2', 'wait:proc1-2>a:proc1-4', 'a:proc1-4>end',
    ].sort());
    expect(g.nodes.find((n) => n.id === 'par:proc1-2')?.kind).toBe('parallel');
    expect(g.nodes.find((n) => n.id === 'wait:proc1-2')?.kind).toBe('waitall');
    expect(checkGraph(g)).toEqual([]);
  });

  it('merges a chain of parallel pairs into one set of tracks', () => {
    const g = buildGraph(proc(3, [{ kind: 'parallel', stepId: S(2), withStepId: S(1) }, { kind: 'parallel', stepId: S(3), withStepId: S(2) }]));
    expect(g.edges.filter((e) => e.from === 'par:proc1-1').map((e) => e.to).sort()).toEqual(['a:proc1-1', 'a:proc1-2', 'a:proc1-3']);
    expect(g.nodes.filter((n) => n.kind === 'parallel')).toHaveLength(1);
    expect(checkGraph(g)).toEqual([]);
  });

  it('puts a Yes/No before a step that waits for an answer; No comes back to the question', () => {
    const g = buildGraph(proc(3, [{ kind: 'decision', beforeStepId: S(3), question: "Lab OK's the product?", optional: false }]));
    expect(edges(g)).toEqual(['start>a:proc1-1', 'a:proc1-1>a:proc1-2', 'a:proc1-2>d:proc1-3', 'd:proc1-3>a:proc1-3:Yes', 'd:proc1-3>d:proc1-3:No', 'a:proc1-3>end'].sort());
    expect(g.nodes.find((n) => n.id === 'd:proc1-3')).toEqual({ id: 'd:proc1-3', kind: 'yesno', stepId: S(3), question: "Lab OK's the product?" });
    expect(checkGraph(g)).toEqual([]);
  });

  it('lets No skip an optional step', () => {
    const mid = buildGraph(proc(3, [{ kind: 'decision', beforeStepId: S(2), question: 'Transfer?', optional: true }]));
    expect(edges(mid)).toContain('d:proc1-2>a:proc1-3:No');
    expect(edges(mid)).toContain('d:proc1-2>a:proc1-2:Yes');
    expect(checkGraph(mid)).toEqual([]);
    const last = buildGraph(proc(2, [{ kind: 'decision', beforeStepId: S(2), question: 'Transfer?', optional: true }]));
    expect(edges(last)).toContain('d:proc1-2>end:No');
    expect(checkGraph(last)).toEqual([]);
  });

  it('keeps a decision inside its parallel track', () => {
    const g = buildGraph(proc(3, [{ kind: 'parallel', stepId: S(2), withStepId: S(1) }, { kind: 'decision', beforeStepId: S(2), question: 'Q?', optional: true }]));
    expect(edges(g)).toEqual(['start>par:proc1-1', 'par:proc1-1>a:proc1-1', 'par:proc1-1>d:proc1-2', 'd:proc1-2>a:proc1-2:Yes', 'd:proc1-2>wait:proc1-1:No', 'a:proc1-1>wait:proc1-1', 'a:proc1-2>wait:proc1-1', 'wait:proc1-1>a:proc1-3', 'a:proc1-3>end'].sort());
    expect(checkGraph(g)).toEqual([]);
  });

  it('never makes a node from an end condition', () => {
    const g = buildGraph(proc(2, [], { 1: { endCondition: 'temperature below 100°C' } }));
    expect(g.nodes.map((n) => n.kind)).toEqual(['start', 'action', 'action', 'end']);
  });

  it.each([
    ['a step parallel with itself', [{ kind: 'parallel', stepId: S(2), withStepId: S(2) }]],
    ['parallel steps that are not next to each other', [{ kind: 'parallel', stepId: S(4), withStepId: S(1) }]],
    ['a relation naming a step that is not there', [{ kind: 'parallel', stepId: S(2), withStepId: 'proc1-99' }]],
    ['a decision naming a step that is not there', [{ kind: 'decision', beforeStepId: 'nope', question: 'Q?', optional: false }]],
  ] as [string, Relation[]][])('falls back to a plain sequence for %s', (_name, relations) => {
    const g = buildGraph(proc(4, [...relations, { kind: 'decision', beforeStepId: S(3), question: 'Q?', optional: false }]));
    expect(g.structureNotResolved).toBe(true);
    expect(g.nodes.map((n) => n.kind)).toEqual(['start', 'action', 'action', 'action', 'action', 'end']);
    expect(checkGraph(g)).toEqual([]);
  });
});

describe('checkGraph', () => {
  const line = (): Graph => buildGraph(proc(2));
  const fork = (): Graph => buildGraph(proc(3, [{ kind: 'parallel', stepId: S(2), withStepId: S(1) }]));
  const ask = (): Graph => buildGraph(proc(2, [{ kind: 'decision', beforeStepId: S(2), question: 'Q?', optional: false }]));

  it('wants exactly one start and one end', () => {
    const g = line(); g.nodes.push({ id: 'start2', kind: 'start' }); g.edges.push({ from: 'start2', to: 'a:proc1-1' });
    expect(checkGraph(g).join('|')).toMatch(/one start/i);
    const h = line(); h.nodes = h.nodes.filter((n) => n.kind !== 'end'); h.edges = h.edges.filter((e) => e.to !== 'end');
    expect(checkGraph(h).join('|')).toMatch(/one end/i);
  });

  it('wants every node reached from the start, and the end reached from every node', () => {
    const g = line(); g.nodes.push({ id: 'a:x', kind: 'action', stepId: 'x' }); g.edges.push({ from: 'a:x', to: 'end' });
    expect(checkGraph(g).join('|')).toMatch(/cannot be reached/i);
    const h = line(); h.edges = h.edges.filter((e) => e.to !== 'end');
    expect(checkGraph(h).join('|')).toMatch(/cannot reach the end/i);
  });

  it('wants every edge to join nodes that exist', () => {
    const g = line(); g.edges.push({ from: 'a:proc1-1', to: 'ghost' });
    expect(checkGraph(g).join('|')).toMatch(/ghost/);
  });

  it('wants every parallel track to reach the same wait-all', () => {
    const g = fork();
    g.edges = g.edges.map((e) => (e.from === 'a:proc1-2' ? { from: e.from, to: 'a:proc1-3' } : e));
    expect(checkGraph(g).join('|')).toMatch(/wait/i);
    const h = fork(); h.edges = h.edges.filter((e) => !(e.from === 'par:proc1-1' && e.to === 'a:proc1-2'));
    expect(checkGraph(h).length).toBeGreaterThan(0);
  });

  it('allows a loop to itself only as the No of a Yes/No', () => {
    expect(checkGraph(ask())).toEqual([]);
    const g = line(); g.edges.push({ from: 'a:proc1-1', to: 'a:proc1-1' });
    expect(checkGraph(g).join('|')).toMatch(/itself/i);
  });

  it('wants one Yes and one No from every Yes/No', () => {
    const g = ask(); g.edges = g.edges.filter((e) => e.label !== 'No');
    expect(checkGraph(g).join('|')).toMatch(/one Yes and one No/i);
    const h = ask(); h.edges.push({ from: 'd:proc1-2', to: 'end', label: 'Yes' });
    expect(checkGraph(h).join('|')).toMatch(/one Yes and one No/i);
  });

  it('wants one way out of every step', () => {
    const g = line(); g.edges.push({ from: 'a:proc1-1', to: 'end' });
    expect(checkGraph(g).join('|')).toMatch(/one way out/i);
  });
});
