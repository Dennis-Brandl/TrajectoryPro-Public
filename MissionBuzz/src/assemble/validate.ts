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

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Ajv, type ValidateFunction } from 'ajv';
import addFormatsModule from 'ajv-formats';
import { unzipPackage } from './zip.ts';

const SCHEMA_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'schemas');
const BASE = 'https://trajectorypro.io/schemas/';
const MAX_PER_FILE = 8;

interface Validators { workflow: ValidateFunction; actions: ValidateFunction; environments: ValidateFunction }
let cached: Validators | undefined;

/** Mission Designer's own schemas (copied by scripts/sync-schemas.mjs), compiled once. */
function validators(): Validators {
  if (cached) return cached;
  const ajv = new Ajv({ allErrors: true, strict: false });
  const addFormats = ((addFormatsModule as unknown as { default?: unknown }).default ?? addFormatsModule) as (a: Ajv) => void;
  addFormats(ajv);
  for (const f of ['managed-element.json', 'form-document.json', 'master-workflow-library.json', 'master-action-library.json', 'master-environment-library.json']) {
    ajv.addSchema(JSON.parse(fs.readFileSync(path.join(SCHEMA_DIR, f), 'utf8')));
  }
  cached = {
    // The .WFmaster entry is one workflow specification: one item of the workflow library schema.
    workflow: ajv.compile({ $ref: `${BASE}master-workflow-library.json#/properties/workflow_specifications/items` }),
    actions: ajv.getSchema(`${BASE}master-action-library.json`)!,
    environments: ajv.getSchema(`${BASE}master-environment-library.json`)!,
  };
  return cached;
}

function schemaProblems(file: string, validate: ValidateFunction, data: unknown): string[] {
  if (validate(data)) return [];
  const seen = new Set<string>();
  for (const e of validate.errors ?? []) seen.add(`${file}: ${e.instancePath || '/'} ${e.message ?? 'is not valid'}`);
  const all = [...seen];
  return all.length > MAX_PER_FILE ? [...all.slice(0, MAX_PER_FILE), `${file}: and ${all.length - MAX_PER_FILE} more schema problems`] : all;
}

type Obj = Record<string, any>;
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);

/** Checks the schemas cannot make: every reference resolves, every input belongs to its action, and the diagram is one that runs. */
function referenceProblems(workflow: Obj, envLibs: Map<string, Obj>, actionLibs: Map<string, Obj>): string[] {
  const problems: string[] = [];
  const embedded = list(workflow.environment_specifications);
  for (const env of embedded) {
    const lib = envLibs.get(env.library_name);
    if (!lib) problems.push(`Environment "${env.local_id}" names environment library "${env.library_name}", which is not in the package.`);
    else if (!list(lib.environment_specifications).some((e) => e.local_id === env.local_id && e.oid === env.oid)) {
      problems.push(`Environment "${env.local_id}" is not in environment library "${env.library_name}".`);
    }
    for (const a of list(env.included_actions)) {
      const actionLib = actionLibs.get(a.action_library);
      // An action of a library that is not in the package is one that already exists in Designer.
      if (actionLib && !list(actionLib.action_specifications).some((s) => s.local_id === a.action_name && s.oid === a.oid)) {
        problems.push(`Action "${a.action_name}" is not in action library "${a.action_library}".`);
      }
    }
  }
  for (const [name, lib] of actionLibs) {
    for (const s of list(lib.action_specifications)) {
      if (!embedded.some((env) => list(env.included_actions).some((a) => a.action_library === name && a.action_name === s.local_id))) {
        problems.push(`Action "${s.local_id}" of library "${name}" is not included in the environment.`);
      }
    }
  }
  for (const step of list(workflow.steps).filter((s) => s.step_type === 'ACTION PROXY')) {
    const cfg: Obj = step.action_proxy_config ?? {};
    const env = embedded.find((e) => e.oid === cfg.environment_oid && e.local_id === cfg.environment_name);
    if (!env) { problems.push(`Step "${step.local_id}" names an environment that is not in the package.`); continue; }
    const action = list(env.included_actions).find((a) => a.action_name === cfg.action_name);
    if (!action) { problems.push(`Step "${step.local_id}" calls action "${cfg.action_name}", which environment "${env.local_id}" does not include.`); continue; }
    if (action.oid !== cfg.action_oid) problems.push(`Step "${step.local_id}" has a different id for action "${cfg.action_name}" than the environment has.`);
    for (const [key, word] of [['input_parameter_specifications', 'input'], ['output_parameter_specifications', 'output']] as const) {
      const known = new Set(list(action[key]).map((p) => p.id));
      for (const p of list(step[key])) {
        if (!known.has(p.id)) problems.push(`Step "${step.local_id}" sets ${word} "${p.id}", which action "${cfg.action_name}" does not have.`);
      }
    }
  }
  return problems;
}

function graphProblems(workflow: Obj): string[] {
  const problems: string[] = [];
  const steps = list(workflow.steps);
  const connections = list(workflow.connections);
  const byOid = new Map(steps.map((s) => [s.oid as string, s]));
  if (byOid.size !== steps.length) problems.push('Two steps have the same id.');
  const names = new Set<string>();
  for (const s of steps) {
    if (names.has(s.local_id)) problems.push(`Two steps are named "${s.local_id}".`);
    names.add(s.local_id);
  }
  const starts = steps.filter((s) => s.step_type === 'START');
  const ends = steps.filter((s) => s.step_type === 'END');
  if (starts.length !== 1 || ends.length !== 1) problems.push('The workflow needs exactly one Start and one End.');
  const out = new Map<string, Obj[]>();
  const into = new Map<string, Obj[]>();
  for (const c of connections) {
    if (!byOid.has(c.from_step_id) || !byOid.has(c.to_step_id)) { problems.push('A connection names a step that is not in the workflow.'); continue; }
    out.set(c.from_step_id, [...(out.get(c.from_step_id) ?? []), c]);
    into.set(c.to_step_id, [...(into.get(c.to_step_id) ?? []), c]);
  }
  for (const s of steps) {
    const outs = out.get(s.oid) ?? [];
    const ins = into.get(s.oid) ?? [];
    if (s.step_type === 'YES_NO') {
      const handles = outs.map((c) => c.source_handle_id).sort().join(',');
      if (handles !== 'no,yes') problems.push(`Yes/No step "${s.local_id}" needs exactly one Yes and one No connection.`);
    } else if (s.step_type === 'PARALLEL') {
      if (outs.length < 2) problems.push(`"${s.local_id}" starts fewer than two paths.`);
    } else if (s.step_type === 'END') {
      if (outs.length > 0) problems.push('The End has a connection going out.');
    } else if (outs.length > 1) {
      problems.push(`Step "${s.local_id}" has more than one connection going out.`);
    }
    if (s.step_type === 'START' && ins.length > 0) problems.push('The Start has a connection coming in.');
    if (ins.length > 1 && s.step_type !== 'WAIT ANY' && s.step_type !== 'WAIT ALL') problems.push(`Step "${s.local_id}" has more than one connection coming in. Paths must meet at a WAIT ANY or WAIT ALL.`);
    if ((s.step_type === 'WAIT ANY' || s.step_type === 'WAIT ALL') && ins.length < 2) problems.push(`"${s.local_id}" joins fewer than two paths.`);
  }
  const reach = (from: Obj | undefined, edges: Map<string, Obj[]>, next: 'to_step_id' | 'from_step_id'): Set<string> => {
    const seen = new Set<string>();
    const todo = from ? [from.oid as string] : [];
    while (todo.length) {
      const id = todo.pop()!;
      if (seen.has(id)) continue;
      seen.add(id);
      for (const c of edges.get(id) ?? []) todo.push(c[next]);
    }
    return seen;
  };
  const fromStart = reach(starts[0], out, 'to_step_id');
  const toEnd = reach(ends[0], into, 'from_step_id');
  for (const s of steps) {
    if (!fromStart.has(s.oid)) problems.push(`Step "${s.local_id}" cannot be reached from the start.`);
    else if (!toEnd.has(s.oid)) problems.push(`Step "${s.local_id}" cannot reach the end.`);
  }
  return problems;
}

/**
 * Checks a package the way Mission Designer will on import: its files against Designer's schemas, then every
 * reference and the diagram. Returns one plain message per problem; an empty list means the package is good.
 */
export async function validatePackage(zip: Uint8Array): Promise<string[]> {
  let files: Record<string, Uint8Array>;
  try { files = unzipPackage(zip); } catch { return ['This is not a ZIP package.']; }
  const names = Object.keys(files);
  const masters = names.filter((n) => n.endsWith('.WFmaster'));
  if (masters.length !== 1) return [`A package needs exactly one .WFmaster file; this one has ${masters.length}.`];

  const problems: string[] = [];
  const parse = (name: string): Obj | undefined => {
    try {
      const v: unknown = JSON.parse(new TextDecoder().decode(files[name]));
      if (v && typeof v === 'object' && !Array.isArray(v)) return v as Obj;
    } catch { /* reported below */ }
    problems.push(`${name}: not valid JSON.`);
    return undefined;
  };
  const v = validators();
  const workflow = parse(masters[0]);
  if (workflow) problems.push(...schemaProblems(masters[0], v.workflow, workflow));
  const libs = (folder: string, ext: string, validate: ValidateFunction): Map<string, Obj> => {
    const found = new Map<string, Obj>();
    for (const n of names.filter((x) => x.startsWith(folder) && x.endsWith(ext))) {
      const lib = parse(n);
      if (!lib) continue;
      problems.push(...schemaProblems(n, validate, lib));
      // Designer links a library by its file name.
      found.set(n.slice(folder.length, -ext.length), lib);
    }
    return found;
  };
  const envLibs = libs('environments/', '.WFenvir', v.environments);
  const actionLibs = libs('actions/', '.WFaction', v.actions);
  if (!workflow || problems.length > 0) return problems;
  return [...referenceProblems(workflow, envLibs, actionLibs), ...graphProblems(workflow)];
}
