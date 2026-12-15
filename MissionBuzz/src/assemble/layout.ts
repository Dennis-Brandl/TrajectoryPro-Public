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

import dagre from 'dagre';

// Mission Designer lays a canvas out with dagre (its useAutoLayout hook). These are its settings and its
// flowchart box sizes, so an imported draft already sits where pressing Auto Layout would put it.
const SETTINGS = { rankdir: 'TB', nodesep: 30, ranksep: 50, marginx: 10, marginy: 10 };
const SMALL = { width: 30, height: 30 };
const DIAMOND = { width: 60, height: 60 };
const BOX = { width: 120, height: 50 };
const SIZES: Record<string, { width: number; height: number }> = {
  START: SMALL, END: SMALL, 'WAIT ANY': DIAMOND, PARALLEL: DIAMOND, 'WAIT ALL': DIAMOND,
};

export interface Placed { oid: string; step_type: string; position: { x: number; y: number } }

/** Sets `position` on every step, in place. */
export function autoLayout(steps: Placed[], connections: { from_step_id: string; to_step_id: string }[]): void {
  const g = new dagre.graphlib.Graph().setDefaultEdgeLabel(() => ({}));
  g.setGraph({ ...SETTINGS });
  const size = (s: Placed): { width: number; height: number } => SIZES[s.step_type] ?? BOX;
  for (const s of steps) g.setNode(s.oid, { ...size(s) });
  for (const c of connections) if (c.from_step_id !== c.to_step_id) g.setEdge(c.from_step_id, c.to_step_id);
  dagre.layout(g);
  for (const s of steps) {
    const at = g.node(s.oid);
    const { width, height } = size(s);
    // Designer rounds the centre to the nearest 5, then moves to the top-left corner.
    s.position = { x: Math.round(at.x / 5) * 5 - width / 2, y: Math.round(at.y / 5) * 5 - height / 2 };
  }
}
