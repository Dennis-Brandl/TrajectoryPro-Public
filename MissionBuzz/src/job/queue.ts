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
import { NoTextLayerError, PdfProblem } from '../extract/pdf-text.ts';
import { ModelUnavailable } from '../model/client.ts';
import type { Model } from '../model/client.ts';
import { EMPTY_EDITS, keepEditsFor, type Edits } from '../review/edits.ts';
import { runJob, STAGE_NAMES, type StageName, type StageTable } from './run.ts';
import type { JobStore } from './store.ts';

/** What each stage is called on screen and in messages. */
export const STAGE_LABELS: Record<StageName, string> = {
  extract: 'Reading the PDF', classify: 'Sorting sections', steps: 'Reading steps', structure: 'Working out the order',
  actions: 'Choosing actions', resources: 'Looking for use rules', assemble: 'Building the draft',
};

class Cancelled extends Error {}

/** `cfg` may be a function: each job then takes the settings as they are when it starts, and keeps them to its end. */
export interface QueueDeps { store: JobStore; cfg: BuzzConfig | (() => BuzzConfig); model: Model; stages?: StageTable; onFinished?: (jobId: string) => void }

/** Runs jobs one at a time, in the order they were queued. A job's status is kept in the store, so it survives a restart. */
export class JobQueue {
  private readonly waiting: { id: string; from?: StageName }[] = [];
  private running: string | undefined;
  private readonly cancelled = new Set<string>();
  private idleWaiters: (() => void)[] = [];

  constructor(private readonly deps: QueueDeps) {}

  enqueue(jobId: string, from?: StageName): void {
    if (!this.deps.store.get(jobId)) throw new Error('No such job.');
    this.deps.store.setStatus(jobId, { status: 'queued', stage: undefined, done: undefined, total: undefined, cancelling: undefined, finishedAt: undefined, error: undefined });
    this.waiting.push({ id: jobId, from });
    queueMicrotask(() => void this.pump());
  }

  /** Runs a finished job again from one stage. Edits to things that stage makes again are dropped first. */
  rerun(jobId: string, from: StageName): void {
    if (!STAGE_NAMES.includes(from)) throw new Error('Not a stage name.');
    if (this.running === jobId || this.waiting.some((w) => w.id === jobId)) throw new Error('This job is already waiting or running.');
    const { store } = this.deps;
    const edits = { ...EMPTY_EDITS, ...(store.readStage<Partial<Edits>>(jobId, 'edits') ?? {}) };
    store.writeStage(jobId, 'edits', keepEditsFor(edits, from));
    this.enqueue(jobId, from);
  }

  /** Stops a waiting job at once and the running job before its next model call. False when the job is neither. */
  cancel(jobId: string): boolean {
    const i = this.waiting.findIndex((w) => w.id === jobId);
    if (i >= 0) {
      this.waiting.splice(i, 1);
      this.finish(jobId, { status: 'cancelled' });
      return true;
    }
    if (this.running === jobId) {
      this.cancelled.add(jobId);
      this.deps.store.setStatus(jobId, { cancelling: true });
      return true;
    }
    return false;
  }

  /** Deletes a job and all that is kept for it. A running job is hidden now and removed when it stops. */
  remove(jobId: string): void {
    const { store } = this.deps;
    if (this.running === jobId) {
      this.cancelled.add(jobId);
      store.setStatus(jobId, { cancelling: true, deleted: true });
      return;
    }
    const i = this.waiting.findIndex((w) => w.id === jobId);
    if (i >= 0) this.waiting.splice(i, 1);
    store.delete(jobId);
  }

  /** Call once when the service starts: nothing can still be running, and waiting jobs start again in order. */
  recover(): void {
    const { store } = this.deps;
    const jobs = store.ids().map((id) => ({ id, createdAt: store.get(id)!.createdAt })).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    for (const job of jobs) {
      const stored = store.status(job.id);
      if (stored.deleted) store.delete(job.id);
      else if (stored.status === 'running') this.finish(job.id, { status: 'failed', error: 'The Buzz service restarted. Run the job again.' });
      else if (stored.status === 'queued') this.enqueue(job.id);
    }
  }

  /** Resolves when nothing is running or waiting. */
  idle(): Promise<void> {
    if (this.running === undefined && this.waiting.length === 0) return Promise.resolve();
    return new Promise((resolve) => { this.idleWaiters.push(resolve); });
  }

  private finish(jobId: string, patch: { status: 'done' | 'failed' | 'cancelled'; error?: string }): void {
    const { deleted } = this.deps.store.setStatus(jobId, { ...patch, stage: undefined, done: undefined, total: undefined, cancelling: undefined, finishedAt: new Date().toISOString() });
    if (!deleted) this.deps.onFinished?.(jobId);
  }

  private async pump(): Promise<void> {
    if (this.running !== undefined) return;
    const next = this.waiting.shift();
    if (!next) {
      const waiters = this.idleWaiters;
      this.idleWaiters = [];
      for (const w of waiters) w();
      return;
    }
    const { store, stages } = this.deps;
    const cfg = typeof this.deps.cfg === 'function' ? this.deps.cfg() : this.deps.cfg;
    const id = next.id;
    this.running = id;
    let stage: StageName = next.from ?? 'extract';
    store.setStatus(id, { status: 'running', stage, model: cfg.model });
    const model: Model = (req, c) => {
      if (this.cancelled.has(id)) throw new Cancelled();
      return this.deps.model(req, c);
    };
    try {
      await runJob(id, {
        store, cfg, model, stages, from: next.from,
        onProgress: (p) => {
          if (this.cancelled.has(id)) throw new Cancelled();
          stage = p.stage;
          store.setStatus(id, { stage: p.stage, done: p.done, total: p.total });
        },
        onStage: (s) => {
          if (this.cancelled.has(id)) throw new Cancelled();
          stage = s;
          store.setStatus(id, { stage: s, done: undefined, total: undefined });
        },
      });
      this.finish(id, { status: 'done' });
    } catch (e) {
      if (e instanceof Cancelled || this.cancelled.has(id)) this.finish(id, { status: 'cancelled' });
      // Only sentences Buzz wrote itself are kept. Any other error could carry words of the document.
      else if (e instanceof NoTextLayerError || e instanceof PdfProblem || e instanceof ModelUnavailable) this.finish(id, { status: 'failed', error: e.message });
      else this.finish(id, { status: 'failed', error: `Buzz stopped with an error in the "${STAGE_LABELS[stage]}" stage.` });
    } finally {
      this.cancelled.delete(id);
      this.running = undefined;
      if (store.get(id) && store.status(id).deleted) store.delete(id);
      void this.pump();
    }
  }
}
