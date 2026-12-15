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
import type { BuzzConfig } from '../config.ts';
import type { JobStore } from '../job/store.ts';

export type AuditEvent = 'created' | 'finished' | 'draft' | 'deleted';
export interface AuditEntry {
  at: string; event: AuditEvent; job: string; userId: string; fileName: string; fileBytes: number; model: string;
  status?: string; timings?: Record<string, number>;
}

/** Appends one line to `audit.log`. This is the only log Buzz keeps, and it never holds document text. */
export function audit(dataDir: string, entry: AuditEntry): void {
  append(dataDir, entry);
}

function append(dataDir: string, entry: object): void {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.appendFileSync(path.join(dataDir, 'audit.log'), `${JSON.stringify(entry)}\n`);
}

/** Records that an administrator changed the settings: who and which ones, never a value. */
export function auditSettings(dataDir: string, event: 'settings' | 'settings-reset', userId: string, changed: string[]): void {
  append(dataDir, { at: new Date().toISOString(), event, userId, changed });
}

/** Records an event of one job: who, when, which file (name and size only), which model, and how long it took. */
export function auditJob(store: JobStore, cfg: BuzzConfig, event: AuditEvent, jobId: string): void {
  const job = store.summary(jobId, cfg.model);
  audit(cfg.dataDir, {
    at: new Date().toISOString(), event, job: job.id, userId: job.owner.userId, fileName: job.fileName, fileBytes: job.fileBytes, model: job.model,
    ...(event === 'finished' ? { status: job.status, timings: store.readStage<Record<string, number>>(jobId, 'timings') ?? {} } : {}),
  });
}
