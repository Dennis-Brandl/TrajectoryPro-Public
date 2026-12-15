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
import type { Model, ModelAnswer, ModelRequest } from './client.ts';

export type FakeScript = Record<string, unknown[] | ((req: ModelRequest) => unknown)>;

/**
 * A scripted model for tests. Each schema name has a list of answers given in order, or a function of
 * the request. An answer of the form `{ fail: 'reason' }` is a failed call. With nothing left to say, the call fails.
 */
export function fakeModel(script: FakeScript): Model & { calls: ModelRequest[] } {
  const next = new Map<string, number>();
  const calls: ModelRequest[] = [];
  const model = async <T>(req: ModelRequest, _cfg: BuzzConfig): Promise<ModelAnswer<T>> => {
    calls.push(req);
    const entry = script[req.schemaName];
    let answer: unknown;
    if (typeof entry === 'function') answer = entry(req);
    else {
      const i = next.get(req.schemaName) ?? 0;
      next.set(req.schemaName, i + 1);
      if (!entry || i >= entry.length) return { ok: false, reason: 'no scripted answer', ms: 0 };
      answer = entry[i];
    }
    if (answer && typeof answer === 'object' && 'fail' in answer && Object.keys(answer).length === 1) {
      return { ok: false, reason: String((answer as { fail: unknown }).fail), ms: 0 };
    }
    return { ok: true, value: answer as T, ms: 0 };
  };
  return Object.assign(model, { calls });
}
