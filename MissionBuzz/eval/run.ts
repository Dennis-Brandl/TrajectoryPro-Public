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

// Runs every evaluation document through the whole pipeline with the real model and writes a report.
//   npx tsx eval/run.ts [--model <name>] [--items a,b] [--report <file.md>]
// The scores are recorded, not gated. The run fails only when a document does not complete or a package
// does not pass its checks.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readExisting } from '../src/cli.ts';
import { loadConfig } from '../src/config.ts';
import { runJob } from '../src/job/run.ts';
import { PACKAGE_DIR } from '../src/job/stages.ts';
import { JobStore } from '../src/job/store.ts';
import { askModel } from '../src/model/client.ts';
import { scoreItem, type Expected, type ItemScore } from './score.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const arg = (name: string): string | undefined => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const env = { ...process.env };
if (arg('model')) env.BUZZ_MODEL = arg('model');
const outDir = path.join(here, 'out', (env.BUZZ_MODEL ?? 'default').replace(/[^A-Za-z0-9._-]/g, '_'));
env.BUZZ_DATA_DIR = path.join(outDir, 'data');
const cfg = loadConfig(env);
const date = new Date().toISOString().slice(0, 10);
const report = path.resolve(arg('report') ?? path.join(here, '..', '..', 'docs', 'superpowers', 'specs', 'buzz-spike', `eval-${date}-${cfg.model.replace(/[^A-Za-z0-9._-]/g, '-')}.md`));
const only = arg('items')?.split(',');
const items = fs.readdirSync(path.join(here, 'items')).filter((d) => fs.existsSync(path.join(here, 'items', d, 'expected.json')) && (!only || only.includes(d))).sort();

interface Row { score: ItemScore; packages: string[]; problems: string[]; failures: string[]; note: string; error?: string }
const rows: Row[] = [];
const store = new JobStore(cfg.dataDir);
for (const item of items) {
  const dir = path.join(here, 'items', item);
  const pdf = fs.readdirSync(dir).find((f) => f.toLowerCase().endsWith('.pdf'));
  const expected = JSON.parse(fs.readFileSync(path.join(dir, 'expected.json'), 'utf8')) as Expected;
  const existingFile = path.join(dir, 'existing.json');
  console.log(`\n${item}`);
  if (!pdf) { rows.push({ score: scoreItem(emptyResult(), expected, item), packages: [], problems: [], failures: [], note: expected.note ?? '', error: 'no PDF in the item folder' }); continue; }
  try {
    const job = store.create({ pdfPath: path.join(dir, pdf), draftName: item, existingActions: fs.existsSync(existingFile) ? readExisting(existingFile) : [] });
    let last = '';
    const result = await runJob(job.id, { store, cfg, model: askModel, onProgress: ({ stage, done, total }) => {
      const line = `  ${stage} ${done}/${total}`;
      if (line !== last) console.log(line);
      last = line;
    } });
    const assembled = store.readStage<{ packages: { fileName: string }[]; problems: string[] }>(job.id, 'assemble')!;
    const to = path.join(outDir, item);
    fs.rmSync(to, { recursive: true, force: true });
    fs.mkdirSync(to, { recursive: true });
    for (const p of assembled.packages) fs.copyFileSync(path.join(job.dir, PACKAGE_DIR, p.fileName), path.join(to, p.fileName));
    fs.writeFileSync(path.join(to, 'result.json'), JSON.stringify(result, null, 1));
    rows.push({
      score: scoreItem(result, expected, item), packages: assembled.packages.map((p) => p.fileName), problems: assembled.problems,
      failures: result.failures.map((f) => `${f.stage} ${f.pieceId}: ${f.reason}`), note: expected.note ?? '',
    });
  } catch (e) {
    rows.push({ score: scoreItem(emptyResult(), expected, item), packages: [], problems: [], failures: [], note: expected.note ?? '', error: e instanceof Error ? e.message : 'stopped with an error' });
  }
}

function emptyResult() {
  return { document: { fileName: '', pageCount: 0, sections: [], setAside: [] }, procedures: [], actions: [], assignments: [], resources: [], failures: [], timings: {} };
}

const list = (a: string[]): string => (a.length ? a.join(', ') : 'none');
const lines: string[] = [
  `# Buzz evaluation: ${cfg.model}`, '',
  `- Date: ${date}`,
  `- Model: \`${cfg.model}\` at \`${cfg.modelUrl}\`, thinking: ${cfg.modelReasoning ?? 'model default'}, chunk size ${cfg.chunkWords} words`,
  `- Machine: ${os.cpus()[0]?.model.trim() ?? 'unknown CPU'}, ${Math.round(os.totalmem() / 2 ** 30)} GB memory (the model server decides whether a GPU is used)`,
  `- Documents: ${rows.length}; total time ${rows.reduce((n, r) => n + r.score.seconds, 0)} s`,
  '', 'The scores are a record of what the model found against what a careful reader expects. They are not a pass mark.', '',
  '| Document | Time | Procedures | Steps in range | Words found in document | Phases matched | Decisions | Parallel | Resources | Reuse | Packages valid |',
  '|---|---|---|---|---|---|---|---|---|---|---|',
];
for (const r of rows) {
  const s = r.score;
  const sum = (f: (p: ItemScore['procedures'][number]) => number): number => s.procedures.reduce((n, p) => n + f(p), 0);
  const steps = sum((p) => p.stepsFound);
  const verbatim = steps ? Math.round(sum((p) => (p.quotesVerbatimPct * p.stepsFound) / 100) / steps * 100) : 0;
  const reuse = s.reuseMatched.length + s.reuseMissing.length;
  lines.push(`| ${s.item} | ${s.seconds} s | ${s.procedures.filter((p) => p.found).length} of ${s.procedures.length} | ${s.procedures.filter((p) => p.stepsInRange).length} of ${s.procedures.length} | ${verbatim}% | ${sum((p) => p.phasesMatched.length)} of ${sum((p) => p.phasesMatched.length + p.phasesMissing.length)} | ${sum((p) => p.decisionsFound)} (expected ${sum((p) => p.decisionsExpected)}) | ${sum((p) => p.parallelFound)} (expected ${sum((p) => p.parallelExpected)}) | ${s.resourcesMatched.length} of ${s.resourcesMatched.length + s.resourcesMissing.length}, ${s.resourcesExtra.length} extra | ${reuse ? `${s.reuseMatched.length} of ${reuse}` : 'n/a'} | ${r.error ? 'did not complete' : r.problems.length ? 'NO' : `${r.packages.length} of ${r.packages.length}`} |`);
}
for (const r of rows) {
  const s = r.score;
  lines.push('', `## ${s.item}`, '', r.note, '');
  if (r.error) lines.push(`**Did not complete:** ${r.error}`, '');
  lines.push(`- Procedures the pipeline found: ${s.proceduresFound}; pieces it could not read: ${s.failures}`);
  for (const p of s.procedures) {
    lines.push(`- **${p.name}**${p.found ? '' : ' (not found)'}: ${p.stepsFound} steps (expected ${p.stepsExpected[0]} to ${p.stepsExpected[1]}); ${p.quotesVerbatimPct}% with words found in the document; decisions ${p.decisionsFound} (expected ${p.decisionsExpected}); parallel ${p.parallelFound} (expected ${p.parallelExpected})`);
    lines.push(`  - phases matched: ${list(p.phasesMatched)}; missing: ${list(p.phasesMissing)}; other actions used: ${list(p.phasesExtra)}`);
  }
  lines.push(`- Resources matched: ${list(s.resourcesMatched)}; missing: ${list(s.resourcesMissing)}; extra: ${list(s.resourcesExtra)}`);
  if (s.reuseMatched.length + s.reuseMissing.length) lines.push(`- Existing actions reused: ${list(s.reuseMatched)}; not reused: ${list(s.reuseMissing)}`);
  lines.push(`- Packages: ${list(r.packages)}`);
  for (const f of r.failures) lines.push(`- Not read: ${f}`);
  for (const p of r.problems) lines.push(`- Package problem: ${p}`);
}
fs.mkdirSync(path.dirname(report), { recursive: true });
fs.writeFileSync(report, `${lines.join('\n')}\n`);
console.log(`\nReport: ${report}\nPackages: ${outDir}`);
const bad = rows.filter((r) => r.error || r.problems.length > 0 || r.packages.length === 0);
if (bad.length) { console.error(`Did not complete or not valid: ${bad.map((r) => r.score.item).join(', ')}`); process.exitCode = 1; }
