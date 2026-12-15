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
import type { BuzzConfig } from './config.ts';
import type { JobStore } from './job/store.ts';

/** What an administrator may change while Buzz runs. Times are in milliseconds. */
export interface Settings {
  modelUrl: string;
  model: string;
  /** Sent as `reasoning_effort`; `off` sends nothing. */
  modelReasoning: string;
  chunkWords: number;
  modelTimeoutMs: number;
  modelRetryWaitMs: number;
  jobKeepDays: number;
}
type Saved = Settings & { modelApiKey?: string; revision: string };
/** What may be shown. The key itself never is. */
export interface SettingsView {
  settings: Settings; defaults: Settings; hasApiKey: boolean; saved: boolean;
  /** There are saved settings, and they cannot be read. */
  damaged: boolean;
  /** Changes with every save. A save that names an older one is refused. */
  revision: string;
}
export type SettingName = keyof Settings | 'apiKey';

export const LIMITS = {
  chunkWords: [50, 2000], modelTimeoutMs: [60_000, 86_400_000], modelRetryWaitMs: [1000, 300_000], jobKeepDays: [1, 3650],
} as const;

/** Values that cannot be used. Names the fields only, never a value. */
export class SettingsError extends Error {
  constructor(readonly fields: SettingName[]) {
    super(`These settings cannot be used: ${fields.join(', ')}.`);
    this.name = 'SettingsError';
  }
}

/** Someone else saved since the settings being saved were read. */
export class SettingsChangedError extends Error {
  constructor() {
    super('The settings were changed by someone else.');
    this.name = 'SettingsChangedError';
  }
}

const trimUrl = (url: string): string => url.trim().replace(/\/+$/, '');

function isModelUrl(x: unknown): x is string {
  if (typeof x !== 'string' || x.length > 500 || /[?#\s]/.test(x.trim())) return false;
  try {
    const u = new URL(x.trim());
    return (u.protocol === 'http:' || u.protocol === 'https:') && u.username === '' && u.password === '';
  } catch {
    return false;
  }
}
// eslint-disable-next-line no-control-regex
const isModelName = (x: unknown): x is string => typeof x === 'string' && x.trim() !== '' && x.length <= 200 && !/[\u0000-\u001f\u007f]/.test(x);
const isReasoning = (x: unknown): x is string => typeof x === 'string' && /^[a-z]{1,20}$/.test(x);
/** Only what may stand in an HTTP header. */
const isKey = (x: unknown): x is string => typeof x === 'string' && /^[\x21-\x7e]{1,2000}$/.test(x);

/** `known`: numbers outside the limits that are accepted all the same, because they are in use already. */
function parse(input: unknown, known: (k: keyof typeof LIMITS, n: number) => boolean): Settings {
  const o = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const bad: SettingName[] = [];
  if (!isModelUrl(o.modelUrl)) bad.push('modelUrl');
  if (!isModelName(o.model)) bad.push('model');
  if (!isReasoning(o.modelReasoning)) bad.push('modelReasoning');
  for (const k of Object.keys(LIMITS) as (keyof typeof LIMITS)[]) {
    const [min, max] = LIMITS[k];
    const n = o[k];
    if (typeof n !== 'number' || !Number.isInteger(n) || ((n < min || n > max) && !known(k, n))) bad.push(k);
  }
  if (bad.length > 0) throw new SettingsError(bad);
  const s = o as unknown as Settings;
  return {
    modelUrl: trimUrl(s.modelUrl), model: s.model.trim(), modelReasoning: s.modelReasoning, chunkWords: s.chunkWords,
    modelTimeoutMs: s.modelTimeoutMs, modelRetryWaitMs: s.modelRetryWaitMs, jobKeepDays: s.jobKeepDays,
  };
}

const settingsOf = (cfg: BuzzConfig): Settings => ({
  modelUrl: cfg.modelUrl, model: cfg.model, modelReasoning: cfg.modelReasoning ?? 'off', chunkWords: cfg.chunkWords,
  modelTimeoutMs: cfg.modelTimeoutMs, modelRetryWaitMs: cfg.modelRetryWaitMs, jobKeepDays: cfg.jobKeepDays,
});

/**
 * The settings in use: those an administrator saved (`settings.json` in the data folder), or else those Buzz
 * was started with.
 */
export class SettingsStore {
  private saved: Saved | undefined;
  /** There is a settings file, and it cannot be used. Until it is replaced, nothing is deleted for its age. */
  damaged = false;
  private readonly file: string;

  constructor(private readonly started: BuzzConfig) {
    this.file = path.join(started.dataDir, 'settings.json');
    if (!fs.existsSync(this.file)) return;
    try {
      const stored = JSON.parse(fs.readFileSync(this.file, 'utf8')) as Record<string, unknown>;
      // What was saved was checked then. It may hold a number or a key from the environment that the form would refuse.
      const settings = parse(stored, (_k, n) => n > 0);
      const { modelApiKey: key, revision } = stored;
      if (key !== undefined && typeof key !== 'string') throw new SettingsError(['apiKey']);
      this.saved = { ...settings, revision: typeof revision === 'string' ? revision : '', ...(key ? { modelApiKey: key } : {}) };
    } catch {
      this.damaged = true;
    }
  }

  /** The whole configuration as it is now. A job takes it when it starts and keeps it to its end. */
  current(): BuzzConfig {
    return this.saved ? this.merged(this.saved) : { ...this.started };
  }

  view(): SettingsView {
    const now = this.current();
    return { settings: settingsOf(now), defaults: settingsOf(this.started), hasApiKey: now.modelApiKey !== undefined, saved: this.saved !== undefined, damaged: this.damaged, revision: this.saved?.revision ?? '' };
  }

  /**
   * The configuration these values would give, without saving them. `apiKey`: a new key, `null` for none, or absent
   * to keep the one there is. A kept key goes only to the address it was entered for.
   */
  candidate(input: unknown): BuzzConfig {
    return this.merged(this.check(input));
  }

  /** Saves them all. With a `revision`, only when nobody saved since the settings with that revision were read. */
  save(input: unknown): SettingName[] {
    const revision = (input as { revision?: unknown } | null)?.revision;
    if (revision !== undefined && revision !== (this.saved?.revision ?? '')) throw new SettingsChangedError();
    const next = this.check(input);
    const before = this.current();
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    // It can hold the key, so only Buzz's own account may read it.
    fs.writeFileSync(`${this.file}.tmp`, JSON.stringify(next, null, 1), { mode: 0o600, flush: true });
    fs.renameSync(`${this.file}.tmp`, this.file);
    this.saved = next;
    this.damaged = false;
    return this.changedSince(before);
  }

  /** Back to what Buzz was started with. */
  reset(): SettingName[] {
    const before = this.current();
    fs.rmSync(this.file, { force: true });
    this.saved = undefined;
    this.damaged = false;
    return this.changedSince(before);
  }

  private changedSince(before: BuzzConfig): SettingName[] {
    const now = this.current();
    const a = settingsOf(before);
    const b = settingsOf(now);
    const names: SettingName[] = (Object.keys(b) as (keyof Settings)[]).filter((k) => a[k] !== b[k]);
    return before.modelApiKey === now.modelApiKey ? names : [...names, 'apiKey'];
  }

  private check(input: unknown): Saved {
    const now = this.current();
    const started = settingsOf(this.started);
    const apiKey = (input as { apiKey?: unknown } | null)?.apiKey;
    const keyIsBad = apiKey !== undefined && apiKey !== null && !isKey(apiKey);
    let settings: Settings;
    try {
      settings = parse(input, (k, n) => n === now[k] || n === started[k]);
    } catch (e) {
      if (keyIsBad && e instanceof SettingsError) throw new SettingsError([...e.fields, 'apiKey']);
      throw e;
    }
    if (keyIsBad) throw new SettingsError(['apiKey']);
    const kept = trimUrl(now.modelUrl) === settings.modelUrl ? now.modelApiKey : undefined;
    const key = apiKey === undefined ? kept : (apiKey as string | null) ?? undefined;
    return { ...settings, revision: randomBytes(8).toString('hex'), ...(key ? { modelApiKey: key } : {}) };
  }

  private merged({ revision: _revision, ...s }: Saved): BuzzConfig {
    return { ...this.started, ...s, modelApiKey: s.modelApiKey, modelReasoning: s.modelReasoning === 'off' ? undefined : s.modelReasoning };
  }
}

/**
 * Removes the jobs that are older than the settings say. When the saved settings cannot be read, nobody knows how
 * long jobs were to be kept, so none is removed until an administrator saves or resets the settings.
 */
export function purgeOldJobs(store: JobStore, settings: SettingsStore): void {
  if (!settings.damaged) store.purgeOlderThan(settings.current().jobKeepDays);
}
