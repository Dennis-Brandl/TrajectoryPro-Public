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
import type { Assignment, DraftAction, DraftResource, ExtractedDocument, Failure, JobResult, Procedure } from '../types.ts';
import type { Job, JobStore } from './store.ts';

export const STAGE_NAMES = ['extract', 'classify', 'steps', 'structure', 'actions', 'resources', 'assemble'] as const;
export type StageName = (typeof STAGE_NAMES)[number];

/** What each stage stores. A later stage reads earlier ones through `ctx.read`. */
export interface StageOutputs {
  extract: ExtractedDocument;
  classify: { document: ExtractedDocument; procedures: { id: string; name: string; sectionIds: string[] }[]; failures: Failure[] };
  steps: { procedures: Procedure[]; failures: Failure[] };
  structure: { procedures: Procedure[]; failures: Failure[] };
  actions: { procedures: Procedure[]; actions: DraftAction[]; assignments: Assignment[]; failures: Failure[] };
  resources: { resources: DraftResource[]; failures: Failure[] };
  assemble: { packages: { procedureId: string; fileName: string }[]; problems: string[] };
}

export interface StageContext {
  job: Job;
  cfg: BuzzConfig;
  model: Model;
  store: JobStore;
  read<S extends StageName>(stage: S): StageOutputs[S];
  progress(done: number, total: number): void;
}
export type StageTable = { [S in StageName]: (ctx: StageContext) => Promise<StageOutputs[S]> };

export interface RunOptions {
  store: JobStore;
  cfg: BuzzConfig;
  model: Model;
  /** The stage table. Leave out for the real pipeline; tests give their own. */
  stages?: StageTable;
  from?: StageName;
  onProgress?: (p: { stage: StageName; done: number; total: number }) => void;
  /** Called as each stage starts. */
  onStage?: (stage: StageName) => void;
}

/**
 * Runs the stages of a job in order. With `from`, results of earlier stages are reused (an earlier stage
 * whose result is missing runs again) and results of that stage and every later one are removed first.
 */
export async function runJob(jobId: string, opts: RunOptions): Promise<JobResult> {
  const { store } = opts;
  const stages = opts.stages ?? (await import('./stages.ts')).STAGES;
  const job = store.get(jobId);
  if (!job) throw new Error('No such job.');
  const first = opts.from ? STAGE_NAMES.indexOf(opts.from) : 0;
  if (first < 0) throw new Error('Not a stage name.');

  const timings: Record<string, number> = { ...(store.readStage<Record<string, number>>(jobId, 'timings') ?? {}) };
  let rerun = false;
  STAGE_NAMES.forEach((stage, i) => {
    if (i >= first || rerun || store.readStage(jobId, stage) === undefined) {
      rerun = true;
      store.deleteStage(jobId, stage);
      delete timings[stage];
    }
  });
  store.writeStage(jobId, 'timings', timings);

  for (const stage of STAGE_NAMES) {
    if (store.readStage(jobId, stage) !== undefined) continue;
    const ctx: StageContext = {
      job, cfg: opts.cfg, model: opts.model, store,
      read: (s) => {
        const value = store.readStage<StageOutputs[typeof s]>(jobId, s);
        if (value === undefined) throw new Error(`Stage ${s} has no stored result.`);
        return value;
      },
      progress: (done, total) => opts.onProgress?.({ stage, done, total }),
    };
    opts.onStage?.(stage);
    const started = Date.now();
    const value = await (stages[stage] as (c: StageContext) => Promise<unknown>)(ctx);
    store.writeStage(jobId, stage, value);
    timings[stage] = Date.now() - started;
    store.writeStage(jobId, 'timings', timings);
  }
  return readResult(store, jobId);
}

/** The whole result of a finished job, put together from its stored stages. */
export function readResult(store: JobStore, jobId: string): JobResult {
  const get = <S extends StageName>(s: S): StageOutputs[S] => {
    const value = store.readStage<StageOutputs[S]>(jobId, s);
    if (value === undefined) throw new Error(`Stage ${s} has no stored result.`);
    return value;
  };
  const classify = get('classify');
  const steps = get('steps');
  const structure = get('structure');
  const actions = get('actions');
  const resources = get('resources');
  const stored = store.readStage<Record<string, number>>(jobId, 'timings') ?? {};
  const timings: Record<string, number> = {};
  for (const s of STAGE_NAMES) if (s in stored) timings[s] = stored[s];
  return {
    document: classify.document,
    procedures: actions.procedures,
    actions: actions.actions,
    assignments: actions.assignments,
    resources: resources.resources,
    failures: [...classify.failures, ...steps.failures, ...structure.failures, ...actions.failures, ...resources.failures],
    timings,
  };
}
