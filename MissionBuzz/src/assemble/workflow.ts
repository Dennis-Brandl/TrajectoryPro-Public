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

import { buildGraph, type GraphNode } from '../graph/build.ts';
import { placeValues } from '../stages/parameters.ts';
import type { DraftAction, DraftStep, JobResult, Procedure } from '../types.ts';
import { oid } from './ids.ts';
import { autoLayout } from './layout.ts';
import { actionOid, paramOid } from './libraries.ts';

interface Step { local_id: string; oid: string; step_type: string; position: { x: number; y: number }; [key: string]: unknown }
interface Connection { from_step_id: string; to_step_id: string; source_handle_id?: 'yes' | 'no' }

const escapeHtml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** What the author reads on a step: the words it came from, the page, and a plain line for each thing to check. */
function describe(step: DraftStep, page: number | undefined, action: DraftAction | undefined): string {
  const lines = [`"${step.sourceQuote}"${page !== undefined ? ` (page ${page})` : ''}`];
  if (step.marks.includes('extract_failed')) lines.push('Buzz could not read the steps in this text. Write the steps by hand.');
  if (step.marks.includes('check_wording')) lines.push('Check the wording: these words were not found exactly like this in the document.');
  if (step.marks.includes('new_action')) lines.push('No action was chosen for this step, so one was named from its verb. Check the action.');
  if (step.marks.includes('not_placed') && action) lines.push(`Not placed in any input of ${action.name}: ${placeValues(step, action).notPlaced.join('; ')}.`);
  return lines.join('\n');
}

/** A minimal screen for a Yes/No step: the question, and the words of the document it came from. */
function questionForm(seed: string, question: string, source: string) {
  const id = (s: string): string => oid(`${seed}:${s}`);
  return {
    version: 2,
    sections: [{
      id: id('content'), role: 'content',
      rows: [
        { id: id('row-q'), blocks: [{ id: id('q'), type: 'header', content: question, size: 'xl', sizeAt: { tablet: 'lg', phone: 'md' }, layout: { span: { base: 12 } } }] },
        { id: id('row-src'), blocks: [{ id: id('src'), type: 'text', content: `<p>From the document: ${escapeHtml(source)}</p>`, size: 'md', sizeAt: { phone: 'sm' }, layout: { span: { base: 12 } } }] },
      ],
    }],
  };
}

export interface WorkflowContext {
  result: JobResult;
  procedure: Procedure;
  draftName: string;
  /** The job-wide seed the libraries' ids are made from. */
  seed: string;
  stamp: string;
  environment: { local_id: string; oid: string };
  environmentSpec: unknown;
}

/** One draft workflow: the procedure's graph as Trajectory steps and connections, placed as Designer's Auto Layout would place them. */
export function buildWorkflow(ctx: WorkflowContext) {
  const { result, procedure, seed, stamp } = ctx;
  const wseed = `${seed}:wf:${ctx.draftName}:${procedure.id}`;
  const graph = buildGraph(procedure);
  const stepById = new Map(procedure.steps.map((s) => [s.id, s]));
  const pageOf = new Map(result.document.sections.flatMap((s) => s.paragraphs.map((p) => [p.id, p.page] as const)));
  const actionByName = new Map(result.actions.map((a) => [a.name, a]));
  const actionOfStep = new Map(result.assignments.map((a) => [a.stepId, actionByName.get(a.actionName)]));

  // Designer shows local_id as the step's name and needs it to be unique. Names made by Buzz itself come first.
  const used = new Set<string>(['start', 'end']);
  const label = (text: string, reserved = false): string => {
    const base = text.replace(/\s+/g, ' ').trim().slice(0, 80) || 'Step';
    let name = base;
    if (!reserved) for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base} (${n})`;
    used.add(name.toLowerCase());
    return name;
  };
  const managed = (name: string, key: string) => ({ local_id: label(name, key === 'start' || key === 'end'), oid: oid(`${wseed}:${key}`), version: '1.0.0', last_modified_date: stamp });
  const at = { x: 0, y: 0 };

  const steps: Step[] = [];
  const connections: Connection[] = [];
  // Where an edge into a node arrives, and where an edge out of it leaves.
  const entry = new Map<string, string>();
  const exit = new Map<string, string>();
  const outOf = (id: string) => graph.edges.filter((e) => e.from === id);

  // An optional step's Yes/No: its No path and the step itself rejoin through a WAIT ANY after the step.
  const rejoinAfter = new Map<string, GraphNode>();
  for (const n of graph.nodes) {
    if (n.kind !== 'yesno') continue;
    const no = outOf(n.id).find((e) => e.label === 'No');
    const yes = outOf(n.id).find((e) => e.label === 'Yes');
    if (no && yes && no.to !== n.id) rejoinAfter.set(yes.to, n);
  }
  const rejoinOid = new Map<string, string>();

  for (const n of graph.nodes) {
    const s = n.stepId ? stepById.get(n.stepId) : undefined;
    if (n.kind === 'start' || n.kind === 'end') {
      const step = { ...managed(n.kind === 'start' ? 'Start' : 'End', n.kind), step_type: n.kind === 'start' ? 'START' : 'END', position: { ...at } };
      steps.push(step); entry.set(n.id, step.oid); exit.set(n.id, step.oid);
    } else if (n.kind === 'parallel' || n.kind === 'waitall') {
      const step = n.kind === 'parallel'
        ? { ...managed('At the same time', n.id), step_type: 'PARALLEL', position: { ...at }, description: 'The steps below run at the same time.' }
        : { ...managed('All complete', n.id), step_type: 'WAIT ALL', position: { ...at }, description: 'Waits until every one of the steps above has finished.' };
      steps.push(step); entry.set(n.id, step.oid); exit.set(n.id, step.oid);
    } else if (n.kind === 'yesno') {
      const source = s ? `"${s.sourceQuote}"${pageOf.has(s.paragraphId) ? ` (page ${pageOf.get(s.paragraphId)})` : ''}` : '';
      const loops = outOf(n.id).some((e) => e.to === n.id);
      let arrive: string | undefined;
      if (loops) {
        // The No path comes back here, so the question is asked again.
        const join = { ...managed('Ask again', `${n.id}:again`), step_type: 'WAIT ANY', position: { ...at }, description: 'The question is asked again until the answer is Yes.' };
        steps.push(join);
        arrive = join.oid;
      }
      const question = n.question ?? 'Continue?';
      const m = managed(question, n.id);
      const step = {
        ...m, step_type: 'YES_NO', position: { ...at }, description: source,
        ui_parameter_specifications: [{ oid: oid(`${wseed}:${n.id}:buttons`), type: 'YesNoButtons', value: 'Yes', value2: 'No' }],
        yes_no_config: { yes_label: 'Yes', no_label: 'No', yes_value: 'true', no_value: 'false' },
        form_document: questionForm(`${wseed}:${n.id}:form`, question, source),
        button_bar: { format: 'fixed' }, allow_back: false, allow_stop: true,
      };
      steps.push(step);
      if (arrive) connections.push({ from_step_id: arrive, to_step_id: step.oid });
      entry.set(n.id, arrive ?? step.oid); exit.set(n.id, step.oid);
    } else {
      const step0 = s!;
      const action = actionOfStep.get(step0.id);
      const placed = action ? placeValues(step0, action).placed : {};
      const step = {
        ...managed(step0.label, n.id), step_type: 'ACTION PROXY', position: { ...at },
        description: describe(step0, pageOf.get(step0.paragraphId), action),
        input_parameter_specifications: (action?.inputs ?? []).map((p) => ({
          id: p.name, oid: paramOid(action!, 'in', p.name, seed), description: p.description, default_value: placed[p.name] ?? '', value_type: 'literal', entries: [],
        })),
        output_parameter_specifications: (action?.outputs ?? []).map((p) => ({
          id: p.name, oid: paramOid(action!, 'out', p.name, seed), description: p.description, target: p.name, entries: [],
        })),
        action_visibility: 'opaque',
        action_proxy_config: {
          action_oid: action ? actionOid(action, seed) : '', environment_oid: ctx.environment.oid,
          action_name: action?.name ?? '', environment_name: ctx.environment.local_id,
        },
      };
      steps.push(step); entry.set(n.id, step.oid); exit.set(n.id, step.oid);
      const optional = rejoinAfter.get(n.id);
      if (optional) {
        const join = { ...managed('Continue', `${optional.id}:rejoin`), step_type: 'WAIT ANY', position: { ...at }, description: 'The Yes and No paths meet here.' };
        steps.push(join);
        connections.push({ from_step_id: step.oid, to_step_id: join.oid });
        rejoinOid.set(optional.id, join.oid);
        exit.set(n.id, join.oid);
      }
    }
  }

  for (const e of graph.edges) {
    const from = graph.nodes.find((n) => n.id === e.from)!;
    if (from.kind === 'yesno') {
      const handle = e.label === 'Yes' ? 'yes' : 'no';
      // No of a waiting question returns to its WAIT ANY; No of an optional step goes to the rejoin after the step.
      const to = e.label === 'No' ? (e.to === e.from ? entry.get(e.from)! : rejoinOid.get(e.from)!) : entry.get(e.to)!;
      connections.push({ from_step_id: exit.get(e.from)!, to_step_id: to, source_handle_id: handle });
    } else {
      connections.push({ from_step_id: exit.get(e.from)!, to_step_id: entry.get(e.to)! });
    }
  }

  autoLayout(steps, connections);
  const notResolved = procedure.structureNotResolved || graph.structureNotResolved;
  return {
    schemaVersion: '5.0',
    display_style: 'flowchart',
    local_id: ctx.draftName,
    oid: oid(`${wseed}:workflow`),
    description: `Draft made by Buzz from "${result.document.fileName}" (procedure: ${procedure.name}). Each step shows the words it came from: check every one.`
      + (notResolved ? ' Buzz could not work out which steps run at the same time or wait for an answer, so the steps are in the order they were written.' : ''),
    version: '1.0.0',
    last_modified_date: stamp,
    state: 'Draft',
    library_name: 'Buzz Drafts',
    steps,
    connections,
    viewport: { x: 0, y: 0, zoom: 1 },
    environment_specifications: [ctx.environmentSpec],
  };
}
