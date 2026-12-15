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

import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fakeModel } from './model/fake.ts';
import { main, parseArgs } from './cli.ts';

describe('parseArgs', () => {
  it('reads a draft command with every option', () => {
    expect(parseArgs(['draft', 'docs/memo.pdf', '--name', 'Grease Draft', '--existing', 'lib.json', '--out', 'drafts', '--from', 'actions', '--job', 'abc123'])).toEqual({
      ok: true, args: { file: 'docs/memo.pdf', name: 'Grease Draft', existing: 'lib.json', out: 'drafts', from: 'actions', job: 'abc123' },
    });
  });
  it('names the draft after the file when no name is given, and writes to out', () => {
    expect(parseArgs(['draft', 'C:/docs/Plant Memo.pdf'])).toEqual({ ok: true, args: { file: 'C:/docs/Plant Memo.pdf', name: 'Plant Memo', out: 'out' } });
  });
  it('accepts a job to run again without a file', () => {
    expect(parseArgs(['draft', '--job', 'abc', '--from', 'structure'])).toEqual({ ok: true, args: { job: 'abc', from: 'structure', out: 'out' } });
  });
  it.each([
    [[], /usage/i],
    [['bake', 'x.pdf'], /usage/i],
    [['draft'], /pdf file/i],
    [['draft', 'a.pdf', 'b.pdf'], /one pdf/i],
    [['draft', 'a.pdf', '--name'], /--name needs a value/i],
    [['draft', 'a.pdf', '--colour', 'red'], /--colour/],
    [['draft', 'a.pdf', '--from', 'bake'], /extract, classify, steps, structure, actions, resources, assemble/],
    [['draft', 'a.pdf', '--from', 'steps'], /--job/],
    [['draft', 'a.docx'], /pdf/i],
  ])('refuses %j', (argv, message) => {
    const r = parseArgs(argv as string[]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(message as RegExp);
  });
});

describe('main', () => {
  it('writes the packages and prints progress and counts, but no words of the document and no problem text', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'buzz-cli-'));
    const saved = { ...process.env };
    process.env.BUZZ_DATA_DIR = path.join(dir, 'data');
    try {
      const mstep = (quote: string, summary: string) => ({ source_quote: quote, verb: 'heat', summary, equipment: '', materials: [], parameters: [], ends_when: '', only_if: '' });
      const model = fakeModel({
        classify: (req) => ({ class: /Simple Syrup/.test(req.user) ? 'procedure' : 'background' }),
        // Two steps with the same label: the second package check fails only if labels clash, so force a problem another way below.
        steps: (req) => ({ steps: [mstep(/Put 20 kg/.test(req.user) ? 'Put 20 kg of water in the kettle' : 'Cool the syrup', 'Kettle sugar step')] }),
        structure: [{ parallel: [], decisions: [] }],
        actions: [{ actions: [{ name: 'Heat', description: 'Heat.' }], assignments: [{ step: 1, action: 'Heat' }, { step: 2, action: 'Heat' }] }],
        resource: () => ({ restricts: false, name: '', rule: 'binary exclusive use', limit: null }),
      });
      const out: string[] = [];
      const code = await main(['draft', path.join('test', 'fixtures', 'simple.pdf'), '--name', 'My Draft', '--out', path.join(dir, 'out')], (l) => out.push(l), model);
      expect(code).toBe(0);
      expect(fs.readdirSync(path.join(dir, 'out')).sort()).toEqual(['My_Draft(1.0.0).WFmasterX', 'result.json']);
      const printed = out.join('\n');
      expect(printed).toMatch(/1 procedures, 2 steps/);
      expect(printed).toMatch(/steps 2\/2/);
      for (const word of ['kettle', 'sugar', 'syrup', 'agitate', 'holding tank', 'Mixing Room']) expect(printed.toLowerCase()).not.toContain(word.toLowerCase());
    } finally {
      process.env = saved;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

