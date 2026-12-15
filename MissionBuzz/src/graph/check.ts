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

import type { Graph, GraphNode } from './build.ts';

/** The rules a draft's graph must meet. Designer's import does not check these, so Buzz does. Empty when all hold. */
export function checkGraph(g: Pick<Graph, 'nodes' | 'edges'>): string[] {
  const problems: string[] = [];
  const byId = new Map<string, GraphNode>(g.nodes.map((n) => [n.id, n]));
  if (byId.size !== g.nodes.length) problems.push('Two nodes have the same id.');
  const starts = g.nodes.filter((n) => n.kind === 'start');
  const ends = g.nodes.filter((n) => n.kind === 'end');
  if (starts.length !== 1) problems.push(`There must be exactly one start; there are ${starts.length}.`);
  if (ends.length !== 1) problems.push(`There must be exactly one end; there are ${ends.length}.`);

  const edges = g.edges.filter((e) => {
    const known = byId.has(e.from) && byId.has(e.to);
    if (!known) problems.push(`An edge joins ${e.from} to ${e.to}, and one of them does not exist.`);
    return known;
  });
  const out = new Map<string, typeof edges>();
  const into = new Map<string, typeof edges>();
  for (const n of g.nodes) { out.set(n.id, []); into.set(n.id, []); }
  for (const e of edges) { out.get(e.from)!.push(e); into.get(e.to)!.push(e); }

  const reach = (from: string, next: (id: string) => string[], stopAt: (id: string) => boolean = () => false): Set<string> => {
    const seen = new Set<string>([from]);
    const queue = [from];
    while (queue.length) {
      const id = queue.shift()!;
      if (id !== from && stopAt(id)) continue;
      for (const t of next(id)) if (!seen.has(t)) { seen.add(t); queue.push(t); }
    }
    return seen;
  };
  const forward = (id: string): string[] => out.get(id)!.map((e) => e.to);
  const backward = (id: string): string[] => into.get(id)!.map((e) => e.from);

  if (starts.length === 1) {
    const seen = reach(starts[0].id, forward);
    for (const n of g.nodes) if (!seen.has(n.id)) problems.push(`${n.id} cannot be reached from the start.`);
  }
  if (ends.length === 1) {
    const seen = reach(ends[0].id, backward);
    for (const n of g.nodes) if (!seen.has(n.id)) problems.push(`${n.id} cannot reach the end.`);
  }

  for (const n of g.nodes) {
    const o = out.get(n.id)!;
    const i = into.get(n.id)!;
    for (const e of o) {
      if (e.to === n.id && !(n.kind === 'yesno' && e.label === 'No')) problems.push(`${n.id} leads back to itself.`);
      if (e.label && n.kind !== 'yesno') problems.push(`${n.id} is not a Yes/No but has a ${e.label} path.`);
    }
    if (n.kind === 'yesno') {
      const yes = o.filter((e) => e.label === 'Yes').length;
      const no = o.filter((e) => e.label === 'No').length;
      if (yes !== 1 || no !== 1 || o.length !== 2) problems.push(`${n.id} must have one Yes and one No path.`);
    } else if (n.kind === 'end') {
      if (o.length !== 0) problems.push('The end must be the last node.');
    } else if (n.kind === 'parallel') {
      if (o.length < 2) problems.push(`${n.id} starts fewer than two tracks.`);
      // Every track must come to the same wait-all, and none may get past it another way.
      const isWait = (id: string): boolean => byId.get(id)!.kind === 'waitall';
      const waits = new Set<string>();
      let escaped = false;
      for (const e of o) {
        const seen = reach(e.to, forward, isWait);
        const found = [...seen].filter(isWait);
        if (found.length !== 1 || [...seen].some((id) => byId.get(id)!.kind === 'end')) escaped = true;
        for (const w of found) waits.add(w);
      }
      if (escaped || waits.size !== 1) problems.push(`The tracks of ${n.id} do not all meet at one wait-all.`);
    } else if (o.length !== 1) {
      problems.push(`${n.id} must have one way out; it has ${o.length}.`);
    }
    if (n.kind === 'start' && i.length !== 0) problems.push('Nothing may lead to the start.');
    if (n.kind === 'waitall' && i.length < 2) problems.push(`${n.id} joins fewer than two tracks.`);
  }
  return problems;
}
