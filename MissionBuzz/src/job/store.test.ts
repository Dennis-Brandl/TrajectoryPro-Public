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
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { JobStore } from './store.ts';

const pdf = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'test', 'fixtures', 'simple.pdf');
let dir: string;
let store: JobStore;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'buzz-store-')); store = new JobStore(dir); });
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('JobStore', () => {
  it('creates a job folder with the input and a copy of the PDF under a random id', () => {
    const a = store.create({ pdfPath: pdf, draftName: 'Simple Syrup', existingActions: [] });
    const b = store.create({ pdfPath: pdf, draftName: 'Simple Syrup', existingActions: [] });
    expect(a.id).toMatch(/^[a-f0-9]{24}$/);
    expect(a.id).not.toBe(b.id);
    expect(a.id).not.toMatch(/simple/i);
    expect(fs.readFileSync(path.join(dir, a.id, 'document.pdf')).equals(fs.readFileSync(pdf))).toBe(true);
    expect(store.get(a.id)).toMatchObject({ id: a.id, draftName: 'Simple Syrup', fileName: 'simple.pdf', existingActions: [] });
    expect(store.get('aaaaaaaaaaaaaaaaaaaaaaaa')).toBeUndefined();
  });

  it('leaves no folder behind when a job cannot be created', () => {
    expect(() => store.create({ pdfPath: path.join(dir, 'missing.pdf'), draftName: 'x', existingActions: [] })).toThrow();
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it('writes and reads a stage, and deletes one', () => {
    const job = store.create({ pdfPath: pdf, draftName: 'x', existingActions: [] });
    expect(store.readStage(job.id, 'steps')).toBeUndefined();
    store.writeStage(job.id, 'steps', { n: 3, text: '85°C' });
    expect(store.readStage(job.id, 'steps')).toEqual({ n: 3, text: '85°C' });
    store.deleteStage(job.id, 'steps');
    expect(store.readStage(job.id, 'steps')).toBeUndefined();
  });

  it('deletes a job folder', () => {
    const job = store.create({ pdfPath: pdf, draftName: 'x', existingActions: [] });
    store.delete(job.id);
    expect(fs.existsSync(path.join(dir, job.id))).toBe(false);
    expect(store.get(job.id)).toBeUndefined();
  });

  it('purges only jobs older than the given number of days', () => {
    const old = store.create({ pdfPath: pdf, draftName: 'old', existingActions: [] });
    const fresh = store.create({ pdfPath: pdf, draftName: 'new', existingActions: [] });
    const file = path.join(dir, old.id, 'input.json');
    const input = JSON.parse(fs.readFileSync(file, 'utf8'));
    input.createdAt = new Date(Date.now() - 8 * 86400_000).toISOString();
    fs.writeFileSync(file, JSON.stringify(input));
    // Finished, with no finish time recorded: counted from the day they were created.
    store.setStatus(old.id, { status: 'done' });
    store.setStatus(fresh.id, { status: 'done' });
    expect(store.purgeOlderThan(7)).toBe(1);
    expect(store.get(old.id)).toBeUndefined();
    expect(store.get(fresh.id)).toBeDefined();
  });

  it('rejects a job id or stage name that looks like a path', () => {
    for (const bad of ['../x', '..', 'a/b', 'C:\\x', '', 'ABCDEFABCDEFABCDEFABCDEF']) {
      expect(() => store.readStage(bad, 'steps')).toThrow(/job id/i);
      expect(() => store.delete(bad)).toThrow(/job id/i);
    }
    const job = store.create({ pdfPath: pdf, draftName: 'x', existingActions: [] });
    expect(() => store.writeStage(job.id, '../steps', {})).toThrow(/stage/i);
  });
});
