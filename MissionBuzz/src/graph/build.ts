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

import type { DraftStep, Procedure } from '../types.ts';
import { checkGraph } from './check.ts';

export type GraphNode = { id: string; kind: 'start' | 'end' | 'action' | 'yesno' | 'parallel' | 'waitall'; stepId?: string; question?: string };
export type GraphEdge = { from: string; to: string; label?: 'Yes' | 'No' };
export interface Graph { nodes: GraphNode[]; edges: GraphEdge[]; structureNotResolved: boolean }

/** A piece of the graph with one way in and some loose ends that go on to whatever comes next. */
interface Unit { entry: string; nodes: GraphNode[]; edges: GraphEdge[]; exits: { from: string; label?: 'Yes' | 'No' }[] }

function sequence(units: Unit[]): Graph {
  const nodes: GraphNode[] = [{ id: 'start', kind: 'start' }];
  const edges: GraphEdge[] = [];
  let loose: Unit['exits'] = [{ from: 'start' }];
  for (const u of units) {
    for (const x of loose) edges.push(x.label ? { from: x.from, to: u.entry, label: x.label } : { from: x.from, to: u.entry });
    nodes.push(...u.nodes);
    edges.push(...u.edges);
    loose = u.exits;
  }
  for (const x of loose) edges.push(x.label ? { from: x.from, to: 'end', label: x.label } : { from: x.from, to: 'end' });
  nodes.push({ id: 'end', kind: 'end' });
  return { nodes, edges, structureNotResolved: false };
}

const actionUnit = (s: DraftStep): Unit => ({ entry: `a:${s.id}`, nodes: [{ id: `a:${s.id}`, kind: 'action', stepId: s.id }], edges: [], exits: [{ from: `a:${s.id}` }] });

function plainSequence(procedure: Procedure, notResolved: boolean): Graph {
  return { ...sequence(procedure.steps.map(actionUnit)), structureNotResolved: notResolved };
}

/**
 * Turns a procedure's steps and relations into a graph. Steps run in order; steps that run alongside each
 * other sit between a parallel node and a wait-all node; a decision is a Yes/No before its step. Relations
 * that cannot be drawn make the whole procedure a plain sequence, marked as not resolved.
 */
export function buildGraph(procedure: Procedure): Graph {
  const steps = [...procedure.steps].sort((a, b) => a.order - b.order);
  const index = new Map(steps.map((s, i) => [s.id, i]));

  // Parallel groups: pairs that share a step are one group.
  const group = steps.map((_, i) => i);
  const find = (i: number): number => (group[i] === i ? i : (group[i] = find(group[i])));
  const decisions = new Map<string, { question: string; optional: boolean }>();
  for (const r of procedure.relations) {
    if (r.kind === 'parallel') {
      const a = index.get(r.stepId);
      const b = index.get(r.withStepId);
      if (a === undefined || b === undefined || a === b) return plainSequence(procedure, true);
      group[find(a)] = find(b);
    } else {
      if (!index.has(r.beforeStepId)) return plainSequence(procedure, true);
      decisions.set(r.beforeStepId, { question: r.question, optional: r.optional });
    }
  }
  const members = new Map<number, number[]>();
  steps.forEach((_, i) => { const g = find(i); members.set(g, [...(members.get(g) ?? []), i]); });
  // The steps of a group must follow one another, or there is no place to draw the tracks.
  for (const m of members.values()) if (m[m.length - 1] - m[0] !== m.length - 1) return plainSequence(procedure, true);

  const stepUnit = (s: DraftStep): Unit => {
    const action = actionUnit(s);
    const d = decisions.get(s.id);
    if (!d) return action;
    const id = `d:${s.id}`;
    const node: GraphNode = { id, kind: 'yesno', stepId: s.id, question: d.question };
    const yes: GraphEdge = { from: id, to: action.entry, label: 'Yes' };
    // Waiting for an answer: No comes back to the question. An optional step: No goes on without it.
    return d.optional
      ? { entry: id, nodes: [node, ...action.nodes], edges: [yes], exits: [...action.exits, { from: id, label: 'No' }] }
      : { entry: id, nodes: [node, ...action.nodes], edges: [yes, { from: id, to: id, label: 'No' }], exits: action.exits };
  };

  const units: Unit[] = [];
  for (let i = 0; i < steps.length; ) {
    const m = members.get(find(i))!;
    if (m.length === 1) { units.push(stepUnit(steps[i])); i++; continue; }
    const tracks = m.map((k) => stepUnit(steps[k]));
    const par = `par:${steps[i].id}`;
    const wait = `wait:${steps[i].id}`;
    units.push({
      entry: par,
      nodes: [{ id: par, kind: 'parallel' }, ...tracks.flatMap((t) => t.nodes), { id: wait, kind: 'waitall' }],
      edges: [
        ...tracks.map((t) => ({ from: par, to: t.entry })),
        ...tracks.flatMap((t) => t.edges),
        ...tracks.flatMap((t) => t.exits.map((x) => (x.label ? { from: x.from, to: wait, label: x.label } : { from: x.from, to: wait }))),
      ],
      exits: [{ from: wait }],
    });
    i += m.length;
  }
  const graph = sequence(units);
  return checkGraph(graph).length === 0 ? graph : plainSequence(procedure, true);
}
