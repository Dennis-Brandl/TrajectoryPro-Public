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

import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../config.ts';
import { askModel, ModelUnavailable } from './client.ts';
import { fakeModel } from './fake.ts';

const SCHEMA = { type: 'object', required: ['steps'], additionalProperties: false, properties: { steps: { type: 'array', items: { type: 'string' } } } };
const REQ = { system: 'List the steps.', user: 'Heat the kettle.', schema: SCHEMA, schemaName: 'steps' };

interface Seen { url: string; headers: http.IncomingHttpHeaders; body: any }
let server: http.Server | undefined;

/** A stand-in model server that answers with each scripted reply in turn. */
async function serve(replies: (string | { status: number } | { finish: string; content: string })[]): Promise<{ url: string; seen: Seen[] }> {
  const seen: Seen[] = [];
  let n = 0;
  server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      seen.push({ url: req.url ?? '', headers: req.headers, body: JSON.parse(raw) });
      const reply = replies[Math.min(n++, replies.length - 1)];
      if (typeof reply === 'object' && 'status' in reply) { res.writeHead(reply.status).end('server error'); return; }
      const content = typeof reply === 'string' ? reply : reply.content;
      const finish = typeof reply === 'string' ? 'stop' : reply.finish;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content }, finish_reason: finish }] }));
    });
  });
  await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`, seen };
}
afterEach(async () => { await new Promise((r) => (server ? server.close(r) : r(undefined))); server = undefined; });

// No wait before the second try, unless a test asks for one.
const cfgFor = (url: string, extra: Record<string, string> = {}) => loadConfig({ BUZZ_MODEL_URL: url, BUZZ_MODEL_RETRY_WAIT_MS: '1', ...extra });

describe('askModel', () => {
  it('returns a valid answer', async () => {
    const { url, seen } = await serve(['{"steps":["heat"]}']);
    const r = await askModel<{ steps: string[] }>(REQ, cfgFor(url));
    expect(r.ok && r.value).toEqual({ steps: ['heat'] });
    expect(seen).toHaveLength(1);
  });

  it('sends temperature 0, the model name, both messages and the schema', async () => {
    const { url, seen } = await serve(['{"steps":[]}']);
    await askModel(REQ, cfgFor(url, { BUZZ_MODEL: 'some-model' }));
    const b = seen[0].body;
    expect(seen[0].url).toBe('/v1/chat/completions');
    expect(b.temperature).toBe(0);
    expect(b.model).toBe('some-model');
    expect(b.stream).toBe(false);
    expect(b.messages).toEqual([{ role: 'system', content: 'List the steps.' }, { role: 'user', content: 'Heat the kettle.' }]);
    expect(b.response_format).toEqual({ type: 'json_schema', json_schema: { name: 'steps', schema: SCHEMA, strict: true } });
  });

  it('asks for no thinking unless the setting turns that off', async () => {
    const a = await serve(['{"steps":[]}']);
    await askModel(REQ, cfgFor(a.url));
    expect(a.seen[0].body.reasoning_effort).toBe('none');
    await new Promise((r) => server!.close(r));
    const b = await serve(['{"steps":[]}']);
    await askModel(REQ, cfgFor(b.url, { BUZZ_MODEL_REASONING: 'off' }));
    expect('reasoning_effort' in b.seen[0].body).toBe(false);
    await new Promise((r) => server!.close(r));
    const c = await serve(['{"steps":[]}']);
    await askModel(REQ, cfgFor(c.url, { BUZZ_MODEL_REASONING: 'low' }));
    expect(c.seen[0].body.reasoning_effort).toBe('low');
  });

  it('sends the API key only when one is set', async () => {
    const a = await serve(['{"steps":[]}']);
    await askModel(REQ, cfgFor(a.url));
    expect(a.seen[0].headers.authorization).toBeUndefined();
    await new Promise((r) => server!.close(r));
    const b = await serve(['{"steps":[]}']);
    await askModel(REQ, cfgFor(b.url, { BUZZ_MODEL_API_KEY: 'k123' }));
    expect(b.seen[0].headers.authorization).toBe('Bearer k123');
  });

  it('asks once more after an answer that is not JSON', async () => {
    const { url, seen } = await serve(['{"steps":["he', '{"steps":["heat"]}']);
    const r = await askModel<{ steps: string[] }>(REQ, cfgFor(url));
    expect(r.ok && r.value.steps).toEqual(['heat']);
    expect(seen).toHaveLength(2);
  });

  it('gives up after two bad answers, with a reason that holds none of the answer', async () => {
    const { url, seen } = await serve(['SECRET TEXT not json', 'SECRET TEXT again']);
    const r = await askModel(REQ, cfgFor(url));
    expect(r.ok).toBe(false);
    expect(!r.ok && r.reason).toMatch(/not valid JSON/i);
    expect(!r.ok && r.reason).not.toMatch(/SECRET/);
    expect(seen).toHaveLength(2);
  });

  it('refuses JSON that does not match the schema', async () => {
    const { url } = await serve(['{"steps":"heat"}', '{"other":1}']);
    const r = await askModel(REQ, cfgFor(url));
    expect(!r.ok && r.reason).toMatch(/schema/i);
  });

  it('refuses an empty answer and an answer cut off at the length limit', async () => {
    const a = await serve(['', '']);
    const r1 = await askModel(REQ, cfgFor(a.url));
    expect(!r1.ok && r1.reason).toMatch(/empty/i);
    await new Promise((r) => server!.close(r));
    const b = await serve([{ finish: 'length', content: '{"steps":["heat"]}' }]);
    const r2 = await askModel(REQ, cfgFor(b.url));
    expect(!r2.ok && r2.reason).toMatch(/cut off/i);
  });

  it('reports a server error without throwing: one piece of text is lost, not the job', async () => {
    const { url } = await serve([{ status: 500 }]);
    const r1 = await askModel(REQ, cfgFor(url));
    expect(!r1.ok && r1.reason).toMatch(/HTTP 500/);
    expect(typeof r1.ms).toBe('number');
  });

  it('stops with a sentence for the administrator when the server does not have the model', async () => {
    const { url, seen } = await serve([{ status: 404 }]);
    const asked = askModel(REQ, cfgFor(url, { BUZZ_MODEL: 'some-model:1b' }));
    await expect(asked).rejects.toBeInstanceOf(ModelUnavailable);
    await expect(asked).rejects.toThrow('The model server does not have the model "some-model:1b". Ask your administrator to download it.');
    expect(seen).toHaveLength(2);
  });

  it('stops with a sentence when the server is not there, and when it refuses the key', async () => {
    // A port nothing listens on (found by opening one and closing it again).
    const probe = http.createServer();
    await new Promise<void>((r) => probe.listen(0, '127.0.0.1', r));
    const closed = (probe.address() as AddressInfo).port;
    await new Promise((r) => probe.close(r));
    await expect(askModel(REQ, cfgFor(`http://127.0.0.1:${closed}/v1`))).rejects.toThrow('Buzz could not reach the model server. Ask your administrator.');
    await expect(askModel(REQ, cfgFor('http://no-such-host.invalid:11434/v1'))).rejects.toThrow('Buzz could not reach the model server. Ask your administrator.');
    for (const status of [401, 403]) {
      const { url } = await serve([{ status }]);
      await expect(askModel(REQ, cfgFor(url))).rejects.toThrow('The model server refused the key Buzz sent. Ask your administrator.');
      await new Promise((r) => server!.close(r)); server = undefined;
    }
  });

  it('carries on when the server recovers on the second try', async () => {
    const { url } = await serve([{ status: 404 }, '{"steps":["heat"]}']);
    expect((await askModel(REQ, cfgFor(url))).ok).toBe(true);
  });

  it('treats a connection the server dropped as one lost piece: the server is there', async () => {
    server = http.createServer((req) => { req.resume(); req.socket.destroy(); });
    await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
    const r = await askModel(REQ, cfgFor(url));
    expect(!r.ok && r.reason).toMatch(/could not reach the model/i);
  });

  it('waits before the second try, so a model server that is restarting is found again', async () => {
    // Find a free port, leave it closed, and open a server on it shortly after the first try.
    const probe = http.createServer();
    await new Promise<void>((r) => probe.listen(0, '127.0.0.1', r));
    const port = (probe.address() as AddressInfo).port;
    await new Promise((r) => probe.close(r));
    const late = setTimeout(() => {
      server = http.createServer((req, res) => {
        req.resume();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ choices: [{ message: { content: '{"steps":["heat"]}' }, finish_reason: 'stop' }] }));
      });
      server.listen(port, '127.0.0.1');
    }, 150);
    try {
      const r = await askModel(REQ, cfgFor(`http://127.0.0.1:${port}/v1`, { BUZZ_MODEL_RETRY_WAIT_MS: '800' }));
      expect(r.ok).toBe(true);
    } finally { clearTimeout(late); }
  });

  it('treats a model call that ran out of time as one lost piece, not a missing server', async () => {
    server = http.createServer((req) => { req.resume(); });
    await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
    const r = await askModel(REQ, cfgFor(url, { BUZZ_MODEL_TIMEOUT_MS: '200' }));
    expect(!r.ok && r.reason).toMatch(/could not reach the model/i);
    server.closeAllConnections();
  });
});

// Five minutes is the default limit of Node's own HTTP client, whatever BUZZ_MODEL_TIMEOUT_MS says.
// A slow machine without a graphics card can take longer for one answer. Run with BUZZ_SLOW_TEST=1 (5 minutes).
describe.runIf(process.env.BUZZ_SLOW_TEST === '1')('askModel, slow', () => {
  it('waits longer than five minutes for one answer when the setting allows it', async () => {
    let timer: NodeJS.Timeout | undefined;
    server = http.createServer((req, res) => {
      req.resume();
      timer = setTimeout(() => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ choices: [{ message: { content: '{"steps":["heat"]}' }, finish_reason: 'stop' }] }));
      }, 310_000);
    });
    await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
    try {
      const r = await askModel<{ steps: string[] }>(REQ, cfgFor(url, { BUZZ_MODEL_TIMEOUT_MS: '400000' }));
      expect(r).toMatchObject({ ok: true, value: { steps: ['heat'] } });
    } finally { clearTimeout(timer); server.closeAllConnections(); }
  }, 720_000);
});

describe('fakeModel', () => {
  it('gives scripted answers per schema name in order, then fails', async () => {
    const model = fakeModel({ steps: [{ steps: ['a'] }, { steps: ['b'] }] });
    const cfg = loadConfig({});
    expect(await model(REQ, cfg)).toMatchObject({ ok: true, value: { steps: ['a'] } });
    expect(await model(REQ, cfg)).toMatchObject({ ok: true, value: { steps: ['b'] } });
    expect(await model(REQ, cfg)).toMatchObject({ ok: false });
    expect(await model({ ...REQ, schemaName: 'other' }, cfg)).toMatchObject({ ok: false });
    expect(model.calls).toHaveLength(4);
  });

  it('can script a failure and can answer from the request', async () => {
    const model = fakeModel({ steps: [{ fail: 'no good' }], echo: (req) => ({ said: req.user }) });
    const cfg = loadConfig({});
    expect(await model(REQ, cfg)).toMatchObject({ ok: false, reason: 'no good' });
    expect(await model({ ...REQ, schemaName: 'echo' }, cfg)).toMatchObject({ ok: true, value: { said: 'Heat the kettle.' } });
  });

  it('does not follow a redirect to another address, and says the server redirected', async () => {
    let elsewhere = 0;
    const other = http.createServer((req, res) => { elsewhere++; req.resume(); res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ choices: [{ message: { content: '{"steps":["heat"]}' }, finish_reason: 'stop' }] })); });
    await new Promise<void>((r) => other.listen(0, '127.0.0.1', r));
    server = http.createServer((req, res) => { req.resume(); res.writeHead(307, { Location: `http://127.0.0.1:${(other.address() as AddressInfo).port}/v1/chat/completions` }).end(); });
    await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r));
    const r = await askModel(REQ, cfgFor(`http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`));
    await new Promise((done) => other.close(done));
    expect(elsewhere).toBe(0);
    expect(r).toMatchObject({ ok: false, reason: 'the model server redirected to another address' });
  });
});
