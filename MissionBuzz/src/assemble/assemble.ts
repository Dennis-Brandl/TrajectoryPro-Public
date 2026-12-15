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

import type { JobResult } from '../types.ts';
import { DEFAULT_STAMP, safeName } from './ids.ts';
import { buildActionLibrary, buildEnvironment, environmentOid, type LibraryNames } from './libraries.ts';
import { buildWorkflow } from './workflow.ts';
import { zipPackage } from './zip.ts';

export interface PackageNames extends LibraryNames {
  draftName: string;
  /** The date written on everything in the package. Give the job's own date; it also keeps the ids of two jobs apart. */
  createdAt?: string;
}

const BAD_IN_FILE_NAME = /[\\/:*?"<>|]/;
const json = (value: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(value, null, 2));

/**
 * Builds the `.WFmasterX` package of one procedure: its draft workflow, the job's environment and the job's
 * new action library. The two libraries hold the whole job, so every draft of one job carries the same
 * library files. The same input always gives the same bytes.
 */
export async function assemblePackage(result: JobResult, procedureId: string, names: PackageNames): Promise<{ zip: Uint8Array; fileName: string }> {
  const procedure = result.procedures.find((p) => p.id === procedureId);
  if (!procedure) throw new Error('No such procedure in the result.');
  for (const n of [names.actionLibrary, names.environmentLibrary, names.environment]) {
    if (n.trim() === '' || BAD_IN_FILE_NAME.test(n)) throw new Error(`"${n}" cannot be used as a library name.`);
  }
  if (names.draftName.trim() === '') throw new Error('The draft needs a name.');

  const stamp = names.createdAt ?? DEFAULT_STAMP;
  const seed = `${names.actionLibrary}|${names.environmentLibrary}|${names.environment}|${stamp}`;
  const environment = buildEnvironment(result.actions, result.resources, names, seed, stamp);
  const actionLibrary = buildActionLibrary(result.actions, names, seed, stamp);
  const workflow = buildWorkflow({
    result, procedure, draftName: names.draftName, seed, stamp,
    environment: { local_id: names.environment, oid: environmentOid(seed, names) }, environmentSpec: environment.spec,
  });

  const base = safeName(names.draftName);
  const hasNewActions = actionLibrary.action_specifications.length > 0;
  const files: Record<string, Uint8Array> = { [`${base}.WFmaster`]: json(workflow) };
  const listed: { path: string; type: string }[] = [{ path: `${base}.WFmaster`, type: 'workflow' }];
  files[`environments/${names.environmentLibrary}.WFenvir`] = json(environment.library);
  listed.push({ path: `environments/${names.environmentLibrary}.WFenvir`, type: 'environment' });
  if (hasNewActions) {
    files[`actions/${names.actionLibrary}.WFaction`] = json(actionLibrary);
    listed.push({ path: `actions/${names.actionLibrary}.WFaction`, type: 'action' });
  }
  files['manifest.json'] = json({
    packageVersion: '1.0', workflowName: names.draftName,
    environmentLibraries: [names.environmentLibrary], actionLibraries: hasNewActions ? [names.actionLibrary] : [],
    createdAt: stamp, files: listed,
  });
  return { zip: zipPackage(files), fileName: `${base}(1.0.0).WFmasterX` };
}
