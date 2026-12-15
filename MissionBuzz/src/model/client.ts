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

import { Ajv, type ValidateFunction } from 'ajv';
import { Agent, fetch } from 'undici';
import type { BuzzConfig } from '../config.ts';

export interface ModelRequest { system: string; user: string; schema: object; schemaName: string }
export type ModelAnswer<T> = { ok: true; value: T; ms: number } | { ok: false; reason: string; ms: number };
export type Model = <T>(req: ModelRequest, cfg: BuzzConfig) => Promise<ModelAnswer<T>>;

const ajv = new Ajv({ allErrors: true, strict: false });
const compiled = new WeakMap<object, ValidateFunction>();
function validatorFor(schema: object): ValidateFunction {
  let v = compiled.get(schema);
  if (!v) { v = ajv.compile(schema); compiled.set(schema, v); }
  return v;
}

export type Unavailable = 'unreachable' | 'missing' | 'refused';

/**
 * The model server cannot do the job at all: it is not there, it does not have the model, or it
 * refuses Buzz's key. Asking again for the next piece of text would fail the same way, so the job
 * stops. The message is a sentence Buzz wrote itself (the model's name is a setting), safe to show.
 */
export class ModelUnavailable extends Error {
  constructor(readonly why: Unavailable, model: string) {
    super(
      why === 'missing' ? `The model server does not have the model "${model}". Ask your administrator to download it.`
        : why === 'refused' ? 'The model server refused the key Buzz sent. Ask your administrator.'
          : 'Buzz could not reach the model server. Ask your administrator.',
    );
    this.name = 'ModelUnavailable';
  }
}

type Attempt = { ok: true; value: unknown } | { ok: false; reason: string; unavailable?: Unavailable; noAnswer?: 'slow' | 'lost'; status?: number };

// Node's HTTP client gives up after five minutes without an answer, whatever the caller asked for. One
// answer can take longer on a machine without a graphics card, so the wait is the one from the settings.
const agents = new Map<number, Agent>();
function agentFor(timeoutMs: number): Agent {
  let agent = agents.get(timeoutMs);
  if (!agent) { agent = new Agent({ headersTimeout: timeoutMs, bodyTimeout: timeoutMs }); agents.set(timeoutMs, agent); }
  return agent;
}

/** One try. The reason never holds any of the model's words, so it is safe to log. */
async function attempt(req: ModelRequest, cfg: BuzzConfig): Promise<Attempt> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (cfg.modelApiKey) headers.Authorization = `Bearer ${cfg.modelApiKey}`;
  const body: Record<string, unknown> = {
    model: cfg.model,
    temperature: 0,
    stream: false,
    messages: [{ role: 'system', content: req.system }, { role: 'user', content: req.user }],
    response_format: { type: 'json_schema', json_schema: { name: req.schemaName, schema: req.schema, strict: true } },
  };
  if (cfg.modelReasoning) body.reasoning_effort = cfg.modelReasoning;
  let res: Awaited<ReturnType<typeof fetch>>;
  try {
    // A redirect is never followed: it would send the document's text to an address nobody configured.
    res = await fetch(`${cfg.modelUrl}/chat/completions`, { method: 'POST', headers, body: JSON.stringify(body), redirect: 'manual', signal: AbortSignal.timeout(cfg.modelTimeoutMs), dispatcher: agentFor(cfg.modelTimeoutMs) });
  } catch (e) {
    const code = (e as { cause?: { code?: string }; name?: string }).cause?.code ?? (e as Error).name;
    // Only "nothing listens there" and "no such host" mean the server cannot be used. A call that ran out
    // of time, or a connection dropped part-way, loses one piece of text: the server is there.
    const gone = code === 'ECONNREFUSED' || code === 'ENOTFOUND' || code === 'EAI_AGAIN';
    return { ok: false, reason: `could not reach the model (${code})`, unavailable: gone ? 'unreachable' : undefined, noAnswer: /Timeout|TIMEOUT/.test(code) && code !== 'UND_ERR_CONNECT_TIMEOUT' ? 'slow' : 'lost' };
  }
  if (res.status >= 300 && res.status < 400) { await res.body?.cancel(); return { ok: false, reason: 'the model server redirected to another address', status: res.status }; }
  if (!res.ok) {
    await res.body?.cancel();
    const unavailable = res.status === 404 ? 'missing' : res.status === 401 || res.status === 403 ? 'refused' : undefined;
    return { ok: false, reason: `the model server answered HTTP ${res.status}`, unavailable, status: res.status };
  }
  let payload: { choices?: { message?: { content?: unknown }; finish_reason?: string }[] };
  try { payload = (await res.json()) as typeof payload; } catch { return { ok: false, reason: 'the model server did not answer in JSON' }; }
  const choice = payload.choices?.[0];
  const content = choice?.message?.content;
  if (typeof content !== 'string' || content.trim() === '') return { ok: false, reason: 'the answer was empty' };
  if (choice?.finish_reason === 'length') return { ok: false, reason: 'the answer was cut off at the length limit' };
  let value: unknown;
  try { value = JSON.parse(content); } catch { return { ok: false, reason: 'the answer was not valid JSON' }; }
  const validate = validatorFor(req.schema);
  if (!validate(value)) {
    const where = (validate.errors ?? []).slice(0, 3).map((e) => `${e.instancePath || '/'} ${e.keyword}`).join(', ');
    return { ok: false, reason: `the answer does not match the schema (${where})` };
  }
  return { ok: true, value };
}

/**
 * Asks the model one narrow question. A bad answer is asked for once more; it never throws for a bad answer.
 * It throws ModelUnavailable when both tries show that the server cannot be used at all.
 */
export const askModel: Model = async <T>(req: ModelRequest, cfg: BuzzConfig): Promise<ModelAnswer<T>> => {
  const started = Date.now();
  let last = await attempt(req, cfg);
  if (!last.ok) {
    // A model server that is restarting needs a moment; a bad answer does not.
    if (last.unavailable) await new Promise((r) => setTimeout(r, cfg.modelRetryWaitMs));
    last = await attempt(req, cfg);
  }
  if (!last.ok && last.unavailable) throw new ModelUnavailable(last.unavailable, cfg.model);
  const ms = Date.now() - started;
  return last.ok ? { ok: true, value: last.value as T, ms } : { ok: false, reason: last.reason, ms };
};

export type CheckResult = { ok: true; ms: number } | { ok: false; why: Unavailable | 'slow' | 'rejected' | 'unusable'; status?: number; ms: number };
const CHECK_SCHEMA = { type: 'object', required: ['ok'], additionalProperties: false, properties: { ok: { type: 'boolean' } } };

/** Asks the model one question that holds nothing of any document, once, to see whether these settings work. */
export async function checkModel(cfg: BuzzConfig, timeoutMs: number): Promise<CheckResult> {
  const started = Date.now();
  const got = await attempt(
    { system: 'This is a connection test. Answer in JSON.', user: 'Answer with ok set to true.', schema: CHECK_SCHEMA, schemaName: 'connection_test' },
    { ...cfg, modelTimeoutMs: timeoutMs },
  );
  const ms = Date.now() - started;
  if (got.ok) return { ok: true, ms };
  if (got.unavailable) return { ok: false, why: got.unavailable, ms };
  if (got.noAnswer) return { ok: false, why: got.noAnswer === 'slow' ? 'slow' : 'unreachable', ms };
  if (got.status !== undefined) return { ok: false, why: 'rejected', status: got.status, ms };
  return { ok: false, why: 'unusable', ms };
}
