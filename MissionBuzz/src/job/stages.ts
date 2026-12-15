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

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { assemblePackage } from '../assemble/assemble.ts';
import { safeName } from '../assemble/ids.ts';
import { validatePackage } from '../assemble/validate.ts';
import { layoutDocument } from '../extract/layout.ts';
import { readPdfLines } from '../extract/pdf-text.ts';
import { buildGraph } from '../graph/build.ts';
import { buildActions, mapActions } from '../stages/actions.ts';
import { classifySections, groupProcedures } from '../stages/classify.ts';
import { findResources } from '../stages/resources.ts';
import { extractSteps } from '../stages/steps.ts';
import { findRelations } from '../stages/structure.ts';
import type { Edits } from '../review/edits.ts';
import type { Failure, JobResult, Procedure } from '../types.ts';
import { readResult, type StageTable } from './run.ts';
import type { Job, KnownLibrary } from './store.ts';

/**
 * The job's new action library and its environment share one name, made from the draft's name and the job's id.
 * The id matters: Designer reuses a library that has the same name as one it already holds, so two jobs with one
 * name would leave the second draft pointing at actions that were never imported.
 */
export const libraryName = (job: Pick<Job, 'draftName' | 'id'>): string =>
  `Buzz - ${job.draftName.replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim() || 'Draft'} (${job.id.slice(0, 6)})`;
export const PACKAGE_DIR = 'packages';

/** The name of each procedure's draft workflow. One procedure takes the job's draft name; several add their own. */
export function draftNames(job: Pick<Job, 'draftName'>, procedures: Procedure[]): Map<string, string> {
  const drafts = procedures.filter((p) => p.steps.length > 0);
  const names = new Map<string, string>();
  const taken = new Set<string>();
  for (const p of drafts) {
    // Two names may differ only in characters a file name cannot hold, so the file name is what must be unique.
    const base = drafts.length === 1 ? job.draftName : `${job.draftName} - ${p.name}`;
    let name = base;
    for (let n = 2; taken.has(safeName(name).toLowerCase()); n++) name = `${base} (${n})`;
    taken.add(safeName(name).toLowerCase());
    names.set(p.id, name);
  }
  return names;
}

/**
 * Builds and checks the package of one procedure. Undefined when the result has no such procedure with steps.
 * `problems` is empty for a package Designer will accept.
 */
export async function buildPackage(
  job: Pick<Job, 'draftName' | 'id' | 'createdAt'>, result: JobResult, procedureId: string, known: KnownLibrary[] = [],
): Promise<{ zip: Uint8Array; fileName: string; draftName: string; problems: string[]; library: KnownLibrary } | undefined> {
  const draftName = draftNames(job, result.procedures).get(procedureId);
  if (draftName === undefined) return undefined;
  // Designer reuses a library it already holds by name and does not update it. So once a draft of this job
  // is in Designer, a package built on different actions or resources takes a library name of its own.
  const hash = createHash('sha256').update(JSON.stringify([result.actions, result.resources])).digest('hex');
  const library = known.find((k) => k.hash === hash)?.name ?? (known.length === 0 ? libraryName(job) : `${libraryName(job)} ${known.length + 1}`);
  // Each new action names the library it lives in.
  const named = { ...result, actions: result.actions.map((a) => (a.isNew ? { ...a, library } : a)) };
  const { zip, fileName } = await assemblePackage(named, procedureId, {
    draftName, actionLibrary: library, environmentLibrary: library, environment: library, createdAt: job.createdAt,
  });
  const problems = (await validatePackage(zip)).map((m) => `${draftName}: ${m}`);
  return { zip, fileName, draftName, problems, library: { name: library, hash } };
}

/** The pipeline: what each stage of a job does. */
export const STAGES: StageTable = {
  extract: async ({ job, cfg }) => layoutDocument(job.fileName, await readPdfLines(path.join(job.dir, 'document.pdf'), cfg)),

  classify: async (ctx) => {
    const edits = ctx.store.readStage<Partial<Edits>>(ctx.job.id, 'edits');
    const { doc, failures } = await classifySections(ctx.read('extract'), ctx.model, ctx.cfg, ctx.progress, edits?.sectionClass ?? {});
    return { document: doc, procedures: groupProcedures(doc), failures };
  },

  steps: async (ctx) => {
    const { document, procedures } = ctx.read('classify');
    return extractSteps(document, procedures, ctx.model, ctx.cfg, ctx.progress);
  },

  structure: async (ctx) => {
    const procedures: Procedure[] = [];
    const failures: Failure[] = [];
    const input = ctx.read('steps').procedures;
    for (const [i, p] of input.entries()) {
      ctx.progress(i, input.length);
      if (p.steps.length < 2) { procedures.push(p); continue; }
      const { relations, failure } = await findRelations(p, ctx.model, ctx.cfg);
      if (failure) failures.push({ stage: 'structure', pieceId: p.id, reason: failure });
      const next = { ...p, relations, structureNotResolved: failure !== undefined };
      // Relations that contradict each other give a plain sequence; say so on the procedure.
      if (buildGraph(next).structureNotResolved) next.structureNotResolved = true;
      procedures.push(next);
    }
    ctx.progress(input.length, input.length);
    return { procedures, failures };
  },

  actions: async (ctx) => {
    const procedures = ctx.read('structure').procedures;
    const name = libraryName(ctx.job);
    if (procedures.every((p) => p.steps.length === 0)) return { procedures, actions: [], assignments: [], failures: [] };
    const mapped = await mapActions(procedures, ctx.job.existingActions, name, ctx.model, ctx.cfg, ctx.progress);
    const built = buildActions(mapped.proposals, mapped.assignments, procedures, ctx.job.existingActions, name);
    const marked = new Map(built.steps.map((s) => [s.id, s]));
    return {
      procedures: procedures.map((p) => ({ ...p, steps: p.steps.map((s) => marked.get(s.id) ?? s) })),
      actions: built.actions, assignments: built.assignments, failures: mapped.failures,
    };
  },

  resources: async (ctx) => findResources(ctx.read('classify').document, ctx.model, ctx.cfg, ctx.progress),

  assemble: async (ctx) => {
    const { job, store } = ctx;
    const out = path.join(job.dir, PACKAGE_DIR);
    fs.rmSync(out, { recursive: true, force: true });
    fs.mkdirSync(out, { recursive: true });
    const result = readResult(store, job.id);
    const drafts = result.procedures.filter((p) => p.steps.length > 0);
    if (drafts.length === 0) return { packages: [], problems: ['No procedure was found in this document.'] };

    const packages: { procedureId: string; fileName: string }[] = [];
    const problems: string[] = [];
    for (const [i, p] of drafts.entries()) {
      ctx.progress(i, drafts.length);
      const built = (await buildPackage(job, result, p.id, store.status(job.id).libraries ?? []))!;
      // A package that fails its checks is not offered: Designer would refuse it or import it damaged.
      if (built.problems.length > 0) { problems.push(...built.problems); continue; }
      fs.writeFileSync(path.join(out, built.fileName), built.zip);
      packages.push({ procedureId: p.id, fileName: built.fileName });
    }
    ctx.progress(drafts.length, drafts.length);
    return { packages, problems };
  },
};
