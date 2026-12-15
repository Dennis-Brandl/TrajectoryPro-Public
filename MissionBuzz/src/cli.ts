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
import { pathToFileURL } from 'node:url';
import { loadConfig } from './config.ts';
import { readResult, runJob, STAGE_NAMES, type StageName } from './job/run.ts';
import { PACKAGE_DIR } from './job/stages.ts';
import { JobStore } from './job/store.ts';
import { askModel, type Model } from './model/client.ts';
import type { ExistingAction } from './types.ts';

export interface DraftArgs { file?: string; name?: string; existing?: string; out: string; from?: StageName; job?: string }
export type Parsed = { ok: true; args: DraftArgs } | { ok: false; error: string };

export const USAGE = `Usage: buzz draft <file.pdf> [--name <draft name>] [--existing <actions.json>] [--out <folder>]
       buzz draft --job <id> [--from <stage>] [--out <folder>]

  --name      the name of the draft workflow (default: the file's name)
  --existing  a JSON list of actions that already exist: [{ library, name, description, inputs, outputs }]
  --out       the folder the packages and result.json are written to (default: out)
  --job       run an earlier job again in place of reading a file
  --from      with --job, the stage to start again from: ${STAGE_NAMES.join(', ')}`;

const OPTIONS = ['name', 'existing', 'out', 'from', 'job'] as const;

export function parseArgs(argv: string[]): Parsed {
  if (argv[0] !== 'draft') return { ok: false, error: USAGE };
  const files: string[] = [];
  const opt: Partial<Record<(typeof OPTIONS)[number], string>> = {};
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { files.push(a); continue; }
    const key = a.slice(2) as (typeof OPTIONS)[number];
    if (!OPTIONS.includes(key)) return { ok: false, error: `${a} is not an option.\n${USAGE}` };
    const value = argv[++i];
    if (value === undefined || value.startsWith('--')) return { ok: false, error: `${a} needs a value.` };
    opt[key] = value;
  }
  if (files.length > 1) return { ok: false, error: 'Give one PDF file at a time.' };
  const file = files[0];
  if (!file && !opt.job) return { ok: false, error: `Give a PDF file to read.\n${USAGE}` };
  if (file && !/\.pdf$/i.test(file)) return { ok: false, error: 'Buzz reads PDF files. Save the document as a PDF first.' };
  if (opt.from && !(STAGE_NAMES as readonly string[]).includes(opt.from)) return { ok: false, error: `--from must be one of: ${STAGE_NAMES.join(', ')}.` };
  if (opt.from && !opt.job) return { ok: false, error: '--from starts an earlier job again, so it needs --job <id>.' };
  const args: DraftArgs = { out: opt.out ?? 'out' };
  if (file) { args.file = file; args.name = opt.name ?? path.basename(file).replace(/\.pdf$/i, ''); }
  if (opt.existing) args.existing = opt.existing;
  if (opt.from) args.from = opt.from as StageName;
  if (opt.job) args.job = opt.job;
  return { ok: true, args };
}

/** Reads the caller's list of existing actions. Anything that is not such a list is refused. */
export function readExisting(file: string): ExistingAction[] {
  const value: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
  const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');
  if (!Array.isArray(value) || !value.every((a) => a && typeof a.library === 'string' && typeof a.name === 'string' && strings(a.inputs) && strings(a.outputs))) {
    throw new Error('The --existing file must be a list of { library, name, description, inputs, outputs }.');
  }
  return value.map((a) => ({ library: a.library, name: a.name, description: typeof a.description === 'string' ? a.description : '', inputs: a.inputs, outputs: a.outputs, ...(typeof a.oid === 'string' ? { oid: a.oid } : {}) }));
}

export async function main(argv: string[], log: (line: string) => void = console.log, model: Model = askModel): Promise<number> {
  const parsed = parseArgs(argv);
  if (!parsed.ok) { log(parsed.error); return 2; }
  const { args } = parsed;
  const cfg = loadConfig(process.env);
  const store = new JobStore(cfg.dataDir);
  store.purgeOlderThan(cfg.jobKeepDays);

  let jobId = args.job;
  if (args.file) {
    if (!fs.existsSync(args.file)) { log(`There is no file ${args.file}.`); return 2; }
    jobId = store.create({ pdfPath: args.file, draftName: args.name!, existingActions: args.existing ? readExisting(args.existing) : [] }).id;
  }
  const job = jobId ? store.get(jobId) : undefined;
  if (!job) { log(`There is no job ${jobId}. Jobs are kept for ${cfg.jobKeepDays} days.`); return 2; }
  log(`Job ${job.id}: ${job.fileName} -> "${job.draftName}" (model ${cfg.model} at ${cfg.modelUrl})`);

  let last = '';
  // The command line runs the job itself, at once. Its status is kept so that old jobs are purged like any other.
  store.setStatus(job.id, { status: 'running', finishedAt: undefined, error: undefined });
  try {
  await runJob(job.id, {
    store, cfg, model, from: args.from,
    onProgress: ({ stage, done, total }) => {
      const line = `  ${stage} ${done}/${total}`;
      if (line !== last) log(line);
      last = line;
    },
  });
  } catch (e) {
    store.setStatus(job.id, { status: 'failed', finishedAt: new Date().toISOString() });
    throw e;
  }
  store.setStatus(job.id, { status: 'done', finishedAt: new Date().toISOString() });
  const result = readResult(store, job.id);
  const assembled = store.readStage<{ packages: { procedureId: string; fileName: string }[]; problems: string[] }>(job.id, 'assemble')!;

  fs.mkdirSync(args.out, { recursive: true });
  for (const p of assembled.packages) fs.copyFileSync(path.join(job.dir, PACKAGE_DIR, p.fileName), path.join(args.out, p.fileName));
  fs.writeFileSync(path.join(args.out, 'result.json'), JSON.stringify({ job: job.id, ...result, packages: assembled.packages, problems: assembled.problems }, null, 1));

  const steps = result.procedures.reduce((n, p) => n + p.steps.length, 0);
  const seconds = Math.round(Object.values(result.timings).reduce((a, b) => a + b, 0) / 1000);
  log(`${result.procedures.length} procedures, ${steps} steps, ${result.actions.filter((a) => a.isNew).length} new actions, ${result.actions.filter((a) => !a.isNew).length} existing actions, ${result.resources.length} resources, in ${seconds} s.`);
  for (const p of assembled.packages) log(`  wrote ${path.join(args.out, p.fileName)}`);
  for (const f of result.failures) log(`  not read: ${f.stage} ${f.pieceId}: ${f.reason}`);
  // Problems quote step and action names, which come from the document: they are in result.json, not on the console.
  if (assembled.problems.length > 0) log(`  ${assembled.problems.length} package problems: see "problems" in ${path.join(args.out, 'result.json')}`);
  const notRead = result.document.setAside.length;
  if (notRead > 0) log(`  ${notRead} tables or pages with pictures were not read: see "setAside" in result.json`);
  return assembled.packages.length > 0 && assembled.problems.length === 0 ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (e: unknown) => {
    // Only the message: a stack or a cause could carry text of the document.
    console.error(e instanceof Error ? e.message : 'Buzz stopped with an error.');
    process.exitCode = 1;
  });
}
