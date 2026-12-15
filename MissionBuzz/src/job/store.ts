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

import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { JobOwner, JobStatus, JobSummary } from '../api/types.ts';
import type { ExistingAction, JobInput } from '../types.ts';
import type { StageName } from './run.ts';

export interface Job { id: string; dir: string; draftName: string; fileName: string; fileBytes: number; owner: JobOwner; existingActions: ExistingAction[]; createdAt: string }
/** Where a job is. Kept in `status.json`, apart from the stage results. */
export interface StoredStatus {
  status: JobStatus; stage?: StageName; done?: number; total?: number; finishedAt?: string; error?: string; draftsCreated: string[];
  cancelling?: boolean;
  /** The model the job last ran with. Absent until it runs: then the one in use now is shown. */
  model?: string;
  draftRefs: Record<string, string>;
  /** The libraries Designer holds from this job's drafts, and what was in each. */
  libraries?: KnownLibrary[];
  /** The library of the package last handed out for each procedure. */
  offered?: Record<string, KnownLibrary>;
  /** The job was deleted while it ran. It is hidden, and removed as soon as it stops. */
  deleted?: boolean;
}
/** A library by name, with a hash of the actions and resources it was built from. */
export interface KnownLibrary { name: string; hash: string }
export const CLI_OWNER: JobOwner = { userId: 'cli', userName: 'command line', teamId: '', libraryId: '' };

const JOB_ID = /^[a-f0-9]{24}$/;
const STAGE = /^[a-z][a-z0-9-]*$/;

/** One folder per job: `input.json`, `document.pdf` and one `<stage>.json` per finished stage. */
export class JobStore {
  constructor(private readonly dataDir: string) {}

  private dirOf(jobId: string): string {
    if (typeof jobId !== 'string' || !JOB_ID.test(jobId)) throw new Error('Not a job id.');
    return path.join(this.dataDir, jobId);
  }
  private fileOf(jobId: string, stage: string): string {
    const dir = this.dirOf(jobId);
    if (typeof stage !== 'string' || !STAGE.test(stage)) throw new Error('Not a stage name.');
    return path.join(dir, `${stage}.json`);
  }

  create(input: JobInput): Job {
    // The id is random so that it says nothing about the document.
    const id = randomBytes(12).toString('hex');
    const dir = this.dirOf(id);
    fs.mkdirSync(dir, { recursive: true });
    try {
      fs.copyFileSync(input.pdfPath, path.join(dir, 'document.pdf'));
      const stored = {
        draftName: input.draftName, fileName: path.basename(input.fileName ?? input.pdfPath), fileBytes: fs.statSync(input.pdfPath).size,
        owner: input.owner ?? CLI_OWNER, existingActions: input.existingActions, createdAt: new Date().toISOString(),
      };
      fs.writeFileSync(path.join(dir, 'input.json'), JSON.stringify(stored, null, 1));
      this.writeStage(id, 'status', { status: 'queued', draftsCreated: [], draftRefs: {} });
      return { id, dir, ...stored };
    } catch (e) {
      // Half a job is not a job: a folder with part of a document in it would stay until the purge.
      fs.rmSync(dir, { recursive: true, force: true });
      throw e;
    }
  }

  get(jobId: string): Job | undefined {
    const dir = this.dirOf(jobId);
    try {
      // The stored input comes first: it cannot change which job this is or where it lives.
      return { fileBytes: 0, owner: CLI_OWNER, ...JSON.parse(fs.readFileSync(path.join(dir, 'input.json'), 'utf8')), id: jobId, dir };
    } catch {
      return undefined;
    }
  }

  readStage<T>(jobId: string, stage: string): T | undefined {
    const file = this.fileOf(jobId, stage);
    if (!fs.existsSync(file)) return undefined;
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
  }

  writeStage(jobId: string, stage: string, value: unknown): void {
    const file = this.fileOf(jobId, stage);
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(value, null, 1));
    fs.renameSync(`${file}.tmp`, file);
  }

  deleteStage(jobId: string, stage: string): void {
    fs.rmSync(this.fileOf(jobId, stage), { force: true });
  }

  delete(jobId: string): void {
    fs.rmSync(this.dirOf(jobId), { recursive: true, force: true });
  }

  status(jobId: string): StoredStatus {
    // A job with no status file was made by the command line before the service existed. It is finished:
    // counting it as waiting would send it through the model again when the service starts.
    const stored = this.readStage<Partial<StoredStatus>>(jobId, 'status');
    return { status: stored ? 'queued' : 'done', draftsCreated: [], draftRefs: {}, ...(stored ?? {}) };
  }

  /** Changes part of a job's status. A key given as `undefined` is removed. */
  setStatus(jobId: string, patch: Partial<StoredStatus>): StoredStatus {
    const next = { ...this.status(jobId), ...patch };
    for (const k of Object.keys(next) as (keyof StoredStatus)[]) if (next[k] === undefined) delete next[k];
    this.writeStage(jobId, 'status', next);
    return next;
  }

  summary(jobId: string, model: string): JobSummary {
    const job = this.get(jobId);
    if (!job) throw new Error('No such job.');
    const { deleted: _deleted, libraries: _libraries, offered: _offered, ...status } = this.status(jobId);
    return { id: job.id, owner: job.owner, draftName: job.draftName, fileName: job.fileName, fileBytes: job.fileBytes, createdAt: job.createdAt, model, ...status };
  }

  /** Jobs that ran before their model was kept ran with the one Buzz was started with. Call once when the service starts. */
  recordModel(model: string): void {
    for (const id of this.ids()) {
      const status = this.readStage<Partial<StoredStatus>>(id, 'status');
      if (status && status.model === undefined && status.status !== 'queued') this.setStatus(id, { model });
    }
  }

  /** The id of every job folder, whatever state the job is in. */
  ids(): string[] {
    if (!fs.existsSync(this.dataDir)) return [];
    return fs.readdirSync(this.dataDir).filter((n) => JOB_ID.test(n) && this.get(n) !== undefined);
  }

  /** Every job, oldest first. */
  list(model: string): JobSummary[] {
    return this.ids().filter((n) => !this.status(n).deleted)
      .map((n) => this.summary(n, model)).sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  }

  /** Removes jobs that finished more than `days` ago. A job that is waiting or running always stays. Returns how many went. */
  purgeOlderThan(days: number): number {
    if (!fs.existsSync(this.dataDir)) return 0;
    const cutoff = Date.now() - days * 86400_000;
    let removed = 0;
    for (const name of fs.readdirSync(this.dataDir)) {
      if (!JOB_ID.test(name)) continue;
      const job = this.get(name);
      if (!job) {
        if (!(fs.statSync(path.join(this.dataDir, name)).mtimeMs >= cutoff)) { this.delete(name); removed++; }
        continue;
      }
      const status = this.readStage<Partial<StoredStatus>>(name, 'status');
      if (status?.status === 'queued' || status?.status === 'running') continue;
      const at = Date.parse(status?.finishedAt ?? job.createdAt);
      if (!(at >= cutoff)) { this.delete(name); removed++; }
    }
    return removed;
  }
}
