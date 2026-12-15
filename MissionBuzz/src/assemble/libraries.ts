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

import type { ActionParam, DraftAction, DraftResource } from '../types.ts';
import { oid } from './ids.ts';

export interface LibraryNames { actionLibrary: string; environmentLibrary: string; environment: string }
interface Managed { local_id: string; oid: string; version: string; last_modified_date: string }

const managed = (localId: string, id: string, stamp: string): Managed => ({ local_id: localId, oid: id, version: '1.0.0', last_modified_date: stamp });

/** The oid of an action: its own when it already exists and is known, otherwise one made from the job. */
export const actionOid = (a: DraftAction, seed: string): string => a.oid ?? oid(`${seed}:action:${a.library}:${a.name}`);
export const environmentOid = (seed: string, names: LibraryNames): string => oid(`${seed}:env:${names.environmentLibrary}:${names.environment}`);

/** A parameter has one oid wherever it appears: in the action library, in the environment and on each step that calls the action. */
export const paramOid = (a: DraftAction, direction: 'in' | 'out', name: string, seed: string): string => oid(`${seed}:${direction}:${a.library}:${a.name}:${name}`);

const inputs = (a: DraftAction, seed: string) => a.inputs.map((p: ActionParam) => ({
  id: p.name, oid: paramOid(a, 'in', p.name, seed), description: p.description, default_value: '', entries: [],
}));
const outputs = (a: DraftAction, seed: string) => a.outputs.map((p: ActionParam) => ({
  id: p.name, oid: paramOid(a, 'out', p.name, seed), description: p.description, target: p.name, entries: [],
}));

/** The job's new action library: the interfaces of the new actions only. No code. */
export function buildActionLibrary(actions: DraftAction[], names: LibraryNames, seed: string, stamp: string) {
  return {
    ...managed(names.actionLibrary, oid(`${seed}:actionlib:${names.actionLibrary}`), stamp),
    action_specifications: actions.filter((a) => a.isNew).map((a) => ({
      ...managed(a.name, actionOid(a, seed), stamp),
      description: a.description,
      state: 'Draft',
      input_parameter_specifications: inputs(a, seed),
      output_parameter_specifications: outputs(a, seed),
      action_visibility: 'opaque',
    })),
  };
}

/** The job's environment: every action the drafts use, each named with its own library, and the resources found. */
export function buildEnvironment(actions: DraftAction[], resources: DraftResource[], names: LibraryNames, seed: string, stamp: string) {
  const libraryOid = oid(`${seed}:envlib:${names.environmentLibrary}`);
  const spec: Record<string, unknown> = {
    ...managed(names.environment, environmentOid(seed, names), stamp),
    description: 'Draft environment made by Buzz. It lists the actions the drafted steps call.',
    library_name: names.environmentLibrary,
    library_oid: libraryOid,
    state: 'Draft',
    included_actions: actions.map((a) => ({
      action_library: a.library,
      action_name: a.name,
      ...managed(a.name, actionOid(a, seed), stamp),
      description: a.description,
      input_parameter_specifications: inputs(a, seed),
      output_parameter_specifications: outputs(a, seed),
      action_visibility: 'opaque',
    })),
  };
  if (resources.length > 0) {
    spec.resource_property_specifications = resources.map((r) => ({
      name: r.name, resource_type: r.rule, ...(r.limit !== undefined ? { use_limit: r.limit } : {}),
      description: `"${r.sourceQuote}" (page ${r.page})`,
    }));
  }
  return { spec, library: { ...managed(names.environmentLibrary, libraryOid, stamp), environment_specifications: [spec] } };
}
