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

import path from 'node:path';

export interface BuzzConfig {
  modelUrl: string;
  model: string;
  modelApiKey?: string;
  /** Sent as `reasoning_effort`; undefined sends nothing. Small models answer these narrow questions better and far faster without thinking. */
  modelReasoning?: string;
  chunkWords: number;
  jobKeepDays: number;
  dataDir: string;
  maxBytes: number;
  maxPages: number;
  /** Milliseconds allowed for one model call. */
  modelTimeoutMs: number;
  /** Milliseconds to wait before asking a model server that could not be used a second time. */
  modelRetryWaitMs: number;
  /** What Mission Designer must send with every call to the HTTP service. The service does not start without one. */
  sharedSecret?: string;
  port: number;
  /** The address the HTTP service listens on. This machine only, unless set otherwise. */
  host: string;
}

export const DEFAULTS = {
  modelUrl: 'http://127.0.0.1:11434/v1',
  model: 'qwen3.5:9b',
  modelReasoning: 'none',
  chunkWords: 250,
  jobKeepDays: 7,
  maxBytes: 25 * 1024 * 1024,
  maxPages: 100,
  modelTimeoutMs: 30 * 60 * 1000,
  modelRetryWaitMs: 5000,
  port: 8787,
  host: '127.0.0.1',
} as const;

function positiveInt(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

export function loadConfig(env: Record<string, string | undefined> = process.env): BuzzConfig {
  const port = positiveInt(env.BUZZ_PORT, DEFAULTS.port);
  const reasoning = (env.BUZZ_MODEL_REASONING || DEFAULTS.modelReasoning).trim().toLowerCase();
  return {
    modelUrl: (env.BUZZ_MODEL_URL || DEFAULTS.modelUrl).replace(/\/+$/, ''),
    model: env.BUZZ_MODEL || DEFAULTS.model,
    modelApiKey: env.BUZZ_MODEL_API_KEY || undefined,
    modelReasoning: reasoning === 'off' ? undefined : reasoning,
    chunkWords: positiveInt(env.BUZZ_CHUNK_WORDS, DEFAULTS.chunkWords),
    jobKeepDays: positiveInt(env.BUZZ_JOB_KEEP_DAYS, DEFAULTS.jobKeepDays),
    dataDir: path.resolve(env.BUZZ_DATA_DIR || 'data'),
    maxBytes: DEFAULTS.maxBytes,
    maxPages: DEFAULTS.maxPages,
    modelTimeoutMs: positiveInt(env.BUZZ_MODEL_TIMEOUT_MS, DEFAULTS.modelTimeoutMs),
    modelRetryWaitMs: positiveInt(env.BUZZ_MODEL_RETRY_WAIT_MS, DEFAULTS.modelRetryWaitMs),
    sharedSecret: env.BUZZ_SHARED_SECRET?.trim() || undefined,
    port: port <= 65535 ? port : DEFAULTS.port,
    host: env.BUZZ_HOST?.trim() || DEFAULTS.host,
  };
}
