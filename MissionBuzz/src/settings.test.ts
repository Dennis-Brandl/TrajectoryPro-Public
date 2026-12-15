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
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { simpleScript } from '../test/simple-script.ts';
import { createApp } from './api/app.ts';
import { auditJob } from './api/audit.ts';
import { loadConfig } from './config.ts';
import { JobQueue } from './job/queue.ts';
import { JobStore } from './job/store.ts';
import type { Model } from './model/client.ts';
import { fakeModel } from './model/fake.ts';
import { purgeOldJobs, SettingsChangedError, SettingsStore } from './settings.ts';

const SECRET = 'a-shared-secret-of-more-than-32-characters';
const KEY = 'sk-very-secret-key';
let dir: string;
const env = (extra: Record<string, string> = {}) => loadConfig({ BUZZ_SHARED_SECRET: SECRET, BUZZ_DATA_DIR: dir, ...extra });
const valid = {
  modelUrl: 'http://models.plant.local:8000/v1', model: 'big-model', modelReasoning: 'low', chunkWords: 400,
  modelTimeoutMs: 600_000, modelRetryWaitMs: 2000, jobKeepDays: 3,
};
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'buzz-settings-')); });
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('SettingsStore', () => {
  it('uses the environment until something is saved, and again after a reset', () => {
    const store = new SettingsStore(env({ BUZZ_MODEL: 'env-model', BUZZ_MODEL_API_KEY: 'env-key' }));
    expect(store.current()).toMatchObject({ model: 'env-model', modelApiKey: 'env-key' });
    expect(store.view()).toMatchObject({ saved: false, hasApiKey: true, settings: { model: 'env-model' } });
    store.save(valid);
    expect(store.current()).toMatchObject({ ...valid, dataDir: dir, sharedSecret: SECRET });
    expect(store.view()).toMatchObject({ saved: true, settings: valid, defaults: { model: 'env-model' } });
    store.reset();
    expect(store.current()).toMatchObject({ model: 'env-model', modelApiKey: 'env-key' });
  });

  it('keeps what was saved over a restart', () => {
    new SettingsStore(env()).save({ ...valid, apiKey: KEY });
    expect(new SettingsStore(env()).current()).toMatchObject({ ...valid, modelApiKey: KEY });
    expect(fs.readdirSync(dir)).toEqual(['settings.json']);
  });

  it('never shows the key', () => {
    const store = new SettingsStore(env({ BUZZ_MODEL_API_KEY: 'env-key' }));
    store.save({ ...valid, apiKey: KEY });
    expect(JSON.stringify(store.view())).not.toMatch(/sk-very-secret-key|env-key/);
    expect(store.view().hasApiKey).toBe(true);
  });

  it('keeps the key when the address stays, drops it when the address changes, and removes it on request', () => {
    const store = new SettingsStore(env());
    store.save({ ...valid, apiKey: KEY });
    store.save({ ...valid, modelUrl: `${valid.modelUrl}/`, chunkWords: 300 });
    expect(store.current()).toMatchObject({ modelUrl: valid.modelUrl, modelApiKey: KEY, chunkWords: 300 });
    store.save({ ...valid, modelUrl: 'http://elsewhere.local/v1' });
    expect(store.current().modelApiKey).toBeUndefined();
    store.save({ ...valid, apiKey: KEY });
    store.save({ ...valid, apiKey: null });
    expect(store.current().modelApiKey).toBeUndefined();
  });

  it('does not send the key from the environment to a saved address', () => {
    const store = new SettingsStore(env({ BUZZ_MODEL_API_KEY: 'env-key' }));
    store.save(valid);
    expect(store.current().modelApiKey).toBeUndefined();
    expect(new SettingsStore(env({ BUZZ_MODEL_API_KEY: 'env-key' })).current().modelApiKey).toBeUndefined();
  });

  it('leaves the reasoning out of the question for "off"', () => {
    const store = new SettingsStore(env());
    store.save({ ...valid, modelReasoning: 'off' });
    expect(store.current().modelReasoning).toBeUndefined();
    expect(store.view().settings.modelReasoning).toBe('off');
  });

  it('refuses values outside the limits, names the fields, and saves nothing', () => {
    const store = new SettingsStore(env());
    const bad: [string, unknown][] = [
      ['modelUrl', ''], ['modelUrl', 'models.plant.local'], ['modelUrl', 'ftp://x/v1'], ['modelUrl', 'http://u:p@x/v1'], ['modelUrl', 'http://x/v1?a=1'], ['modelUrl', 'http://x/v1#a'],
      ['model', ' '], ['model', 'a\nb'], ['model', 5], ['modelReasoning', 'a b'], ['chunkWords', 49], ['chunkWords', 2001], ['chunkWords', 100.5], ['chunkWords', '250'],
      ['modelTimeoutMs', 59_999], ['modelTimeoutMs', 86_400_001], ['modelRetryWaitMs', 999], ['modelRetryWaitMs', 300_001], ['jobKeepDays', 0], ['jobKeepDays', 3651],
      ['apiKey', ''], ['apiKey', 'a\r\nX-Other: 1'], ['apiKey', 7],
    ];
    for (const [field, value] of bad) {
      expect(() => store.save({ ...valid, [field]: value }), `${field}=${String(value)}`).toThrow(expect.objectContaining({ fields: [field] }));
    }
    expect(() => store.save(null)).toThrow();
    expect(() => store.save({ ...valid, model: '', chunkWords: 1 })).toThrow(expect.objectContaining({ fields: ['model', 'chunkWords'] }));
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it('falls back to the environment when the file is damaged or holds a bad value', () => {
    for (const text of ['{ not json', '[]', JSON.stringify({ ...valid, modelUrl: 'nonsense' })]) {
      fs.writeFileSync(path.join(dir, 'settings.json'), text);
      const store = new SettingsStore(env({ BUZZ_MODEL: 'env-model' }));
      expect(store.damaged).toBe(true);
      expect(store.current().model).toBe('env-model');
      expect(store.view()).toMatchObject({ saved: false, damaged: true });
      store.save(valid);
      expect(store.view()).toMatchObject({ saved: true, damaged: false });
    }
  });

  it('can read after a restart whatever it saved, also a key or number from the environment that the form would refuse', () => {
    const started = { BUZZ_MODEL_API_KEY: `a key with spaces ${'x'.repeat(3000)}`, BUZZ_CHUNK_WORDS: '30', BUZZ_MODEL_TIMEOUT_MS: '90500' };
    const store = new SettingsStore(env(started));
    store.save({ ...store.view().settings, jobKeepDays: 365 });
    const again = new SettingsStore(env(started));
    expect(again.damaged).toBe(false);
    expect(again.current()).toMatchObject({ jobKeepDays: 365, chunkWords: 30, modelTimeoutMs: 90_500, modelApiKey: started.BUZZ_MODEL_API_KEY });
    expect(() => again.save({ ...again.view().settings, chunkWords: 31 })).toThrow(expect.objectContaining({ fields: ['chunkWords'] }));
  });

  it('refuses to save over settings someone else saved in the meantime', () => {
    const store = new SettingsStore(env());
    const { revision } = store.view();
    store.save({ ...valid, jobKeepDays: 90, revision });
    expect(() => store.save({ ...valid, jobKeepDays: 7, revision })).toThrow(SettingsChangedError);
    expect(store.current().jobKeepDays).toBe(90);
    const now = new SettingsStore(env()).view().revision;
    expect(now).toBe(store.view().revision);
    store.save({ ...valid, jobKeepDays: 7, revision: now });
    expect(store.current().jobKeepDays).toBe(7);
  });

  it('deletes no old job while the saved settings cannot be read', () => {
    const jobs = new JobStore(dir);
    const pdfPath = path.join(import.meta.dirname, '..', 'test', 'fixtures', 'simple.pdf');
    const job = jobs.create({ pdfPath, draftName: 'D', existingActions: [] });
    jobs.setStatus(job.id, { status: 'done', finishedAt: new Date(Date.now() - 30 * 86400_000).toISOString() });
    fs.writeFileSync(path.join(dir, 'settings.json'), '{ "jobKeepDays": 36');
    const store = new SettingsStore(env());
    purgeOldJobs(jobs, store);
    expect(jobs.get(job.id)).toBeDefined();
    store.reset();
    purgeOldJobs(jobs, store);
    expect(jobs.get(job.id)).toBeUndefined();
  });

  it('gives jobs that ran before models were recorded the model Buzz was started with', () => {
    const jobs = new JobStore(dir);
    const pdfPath = path.join(import.meta.dirname, '..', 'test', 'fixtures', 'simple.pdf');
    const [old, waiting] = [1, 2].map(() => jobs.create({ pdfPath, draftName: 'D', existingActions: [] }));
    jobs.setStatus(old.id, { status: 'done' });
    jobs.recordModel('first-model');
    jobs.recordModel('second-model');
    expect([jobs.summary(old.id, 'now').model, jobs.summary(waiting.id, 'now').model]).toEqual(['first-model', 'now']);
  });

  it('says which settings changed', () => {
    const store = new SettingsStore(env());
    expect(store.save({ ...valid, apiKey: KEY }).sort()).toEqual(['apiKey', ...Object.keys(valid)].sort());
    expect(store.save({ ...valid, chunkWords: 300 })).toEqual(['chunkWords']);
  });
});

describe('the settings routes', () => {
  let settings: SettingsStore;
  let store: JobStore;
  let queue: JobQueue;
  let app: ReturnType<typeof createApp>;
  function build(model: Model = fakeModel(simpleScript())): void {
    const cfg = env();
    settings = new SettingsStore(cfg);
    store = new JobStore(dir);
    queue = new JobQueue({ store, cfg: () => settings.current(), model, onFinished: (id) => auditJob(store, settings.current(), 'finished', id) });
    app = createApp({ store, queue, cfg, settings });
  }
  beforeEach(() => build());
  const call = (method: string, url: string, body?: unknown) =>
    app.request(url, { method, headers: { 'X-Buzz-Secret': SECRET, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const auditText = () => fs.readFileSync(path.join(dir, 'audit.log'), 'utf8');

  it('needs the shared secret', async () => {
    for (const [method, url] of [['GET', '/settings'], ['PUT', '/settings'], ['DELETE', '/settings'], ['POST', '/settings/test']]) {
      expect((await app.request(url, { method })).status).toBe(401);
    }
  });

  it('shows, saves and resets, and records who did it without any value', async () => {
    expect(await (await call('GET', '/settings')).json()).toMatchObject({ saved: false, hasApiKey: false });
    const res = await call('PUT', '/settings', { settings: { ...valid, apiKey: KEY }, userId: 'u-admin' });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(JSON.parse(text)).toMatchObject({ saved: true, hasApiKey: true, settings: valid });
    expect(text).not.toContain(KEY);
    const line = JSON.parse(auditText().trim()) as { event: string; userId: string; changed: string[] };
    expect(line).toMatchObject({ event: 'settings', userId: 'u-admin' });
    expect(line.changed).toContain('apiKey');
    expect(auditText()).not.toContain(KEY);
    expect(auditText()).not.toContain('plant.local');
    expect(await (await call('DELETE', '/settings?userId=u-admin')).json()).toMatchObject({ saved: false });
    expect(auditText()).toContain('"settings-reset"');
  });

  it('answers 422 with the fields for bad values', async () => {
    const res = await call('PUT', '/settings', { settings: { ...valid, model: '' }, userId: 'u' });
    expect([res.status, await res.json()]).toEqual([422, { code: 'bad_settings', fields: ['model'] }]);
    expect((await call('PUT', '/settings', 'x')).status).toBe(422);
    const stale = await call('PUT', '/settings', { settings: { ...valid, revision: 'old' }, userId: 'u' });
    expect([stale.status, await stale.json()]).toEqual([409, { code: 'settings_changed' }]);
    expect((await call('POST', '/settings/test', {})).status).toBe(422);
  });

  it('gives a waiting job the new settings, lets the running one finish with the old, and keeps each job\'s model', async () => {
    const inner = fakeModel(simpleScript());
    const used: [string, string][] = [];
    let open = (): void => {};
    const gate = new Promise<void>((r) => { open = r; });
    let reached = (): void => {};
    const atGate = new Promise<void>((r) => { reached = r; });
    build(async (req, cfg) => { used.push([store.ids().find((id) => store.status(id).status === 'running')!, cfg.model]); reached(); await gate; return inner(req, cfg); });
    const pdfPath = path.join(import.meta.dirname, '..', 'test', 'fixtures', 'simple.pdf');
    const owner = { userId: 'u', userName: 'U', teamId: 't', libraryId: 'l' };
    const [a, b] = [1, 2].map((n) => store.create({ pdfPath, draftName: `D${n}`, existingActions: [], owner }));
    queue.enqueue(a.id);
    queue.enqueue(b.id);
    await atGate;
    await call('PUT', '/settings', { settings: valid, userId: 'u-admin' });
    open();
    await queue.idle();
    expect(new Set(used.filter(([id]) => id === a.id).map(([, m]) => m))).toEqual(new Set(['qwen3.5:9b']));
    expect(new Set(used.filter(([id]) => id === b.id).map(([, m]) => m))).toEqual(new Set(['big-model']));
    const { jobs } = await (await call('GET', '/jobs')).json() as { jobs: { id: string; model: string }[] };
    expect(Object.fromEntries(jobs.map((j) => [j.id, j.model]))).toEqual({ [a.id]: 'qwen3.5:9b', [b.id]: 'big-model' });
  });

  describe('testing a connection', () => {
    let server: http.Server;
    let seen: { auth?: string; raw: string }[];
    let reply: (res: http.ServerResponse) => void;
    let url: string;
    const says = (content: string) => (res: http.ServerResponse) => { res.writeHead(200).end(JSON.stringify({ choices: [{ message: { content }, finish_reason: 'stop' }] })); };
    beforeEach(async () => {
      seen = [];
      reply = says('{"ok":true}');
      server = http.createServer((req, res) => { let raw = ''; req.on('data', (c) => { raw += c; }); req.on('end', () => { seen.push({ auth: req.headers.authorization, raw }); reply(res); }); });
      await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
      url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
    });
    afterEach(() => new Promise((r) => { server.close(r); }));
    const test = async (over: object = {}) => (await call('POST', '/settings/test', { settings: { ...valid, modelUrl: url, ...over } })).json() as Promise<{ ok: boolean; why?: string; status?: number }>;

    it('asks the server once with the values given, and saves nothing', async () => {
      expect(await test({ apiKey: KEY })).toMatchObject({ ok: true });
      expect(seen).toHaveLength(1);
      expect(seen[0].auth).toBe(`Bearer ${KEY}`);
      expect(JSON.parse(seen[0].raw)).toMatchObject({ model: 'big-model', reasoning_effort: 'low' });
      expect(settings.view().saved).toBe(false);
    });

    it('sends a saved key to its own address only', async () => {
      settings.save({ ...valid, modelUrl: url, apiKey: KEY });
      await test();
      expect(seen[0].auth).toBe(`Bearer ${KEY}`);
      settings.save({ ...valid, apiKey: KEY });
      await test();
      expect(seen[1].auth).toBeUndefined();
    });

    it('says what is wrong', async () => {
      const status = (n: number) => (res: http.ServerResponse) => { res.writeHead(n).end('no'); };
      for (const [r, want] of [
        [status(404), { why: 'missing' }], [status(401), { why: 'refused' }], [status(400), { why: 'rejected', status: 400 }],
        [says('hello'), { why: 'unusable' }], [says('{"steps":1}'), { why: 'unusable' }],
        [(res: http.ServerResponse) => { res.writeHead(302, { Location: 'http://x' }).end(); }, { why: 'rejected', status: 302 }],
      ] as const) {
        reply = r;
        expect(await test()).toMatchObject({ ok: false, ...want });
      }
      const closed = http.createServer();
      await new Promise<void>((r) => closed.listen(0, '127.0.0.1', r));
      const { port } = closed.address() as AddressInfo;
      await new Promise((r) => closed.close(r));
      expect(await test({ modelUrl: `http://127.0.0.1:${port}/v1` })).toMatchObject({ ok: false, why: 'unreachable' });
    });
  });
});

describe('testing a slow model server', () => {
  it('says it was too slow', async () => {
    const { checkModel } = await import('./model/client.ts');
    const server = http.createServer(() => { /* never answers */ });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
    expect(await checkModel({ ...env({ BUZZ_MODEL_URL: url }) }, 100)).toMatchObject({ ok: false, why: 'slow' });
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  });
});
