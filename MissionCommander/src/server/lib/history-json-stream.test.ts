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
import { describe, it, expect, vi } from 'vitest';
import { Hono } from 'hono';
import { serve } from '@hono/node-server';
import type { AddressInfo } from 'node:net';
import { historyJsonStream } from './history-json-stream';

const HEAD = { format: 'trajectory-pro-history', formatVersion: 1, filters: null };

async function* items<T>(list: T[], pulled?: { n: number; ended: boolean }): AsyncGenerator<T> {
  try {
    for (const item of list) {
      if (pulled) pulled.n += 1;
      yield item;
    }
  } finally {
    if (pulled) pulled.ended = true;
  }
}
async function* failAfter<T>(list: T[]): AsyncGenerator<T> {
  yield* list;
  throw new Error('database went away');
}
const readAll = async (s: ReadableStream<Uint8Array>) => new Response(s).text();

describe('historyJsonStream', () => {
  it('writes the envelope head, then the runs, then the passes, as one JSON document', async () => {
    const text = await readAll(historyJsonStream(HEAD, items([{ id: 'r1', name: 'Mix "A" \\ é' }, { id: 'r2' }]), items([{ id: 'p1' }])));
    expect(JSON.parse(text)).toEqual({
      ...HEAD, workflowRuns: [{ id: 'r1', name: 'Mix "A" \\ é' }, { id: 'r2' }], schedulePasses: [{ id: 'p1' }],
    });
    expect(Object.keys(JSON.parse(text))).toEqual(['format', 'formatVersion', 'filters', 'workflowRuns', 'schedulePasses']);
  });

  it('nothing to write is still a valid envelope with two empty arrays', async () => {
    const text = await readAll(historyJsonStream(HEAD, items([]), items([])));
    expect(JSON.parse(text)).toEqual({ ...HEAD, workflowRuns: [], schedulePasses: [] });
  });

  it('a cancelled download stops reading: no further runs, and the passes are never started', async () => {
    const runs = { n: 0, ended: false };
    const passes = { n: 0, ended: false };
    const many = Array.from({ length: 500 }, (_, i) => ({ id: `r${i}` }));
    const reader = historyJsonStream(HEAD, items(many, runs), items([{ id: 'p1' }], passes)).getReader();
    await reader.read();
    await reader.read();
    await reader.cancel();
    const pulledAtCancel = runs.n;
    await new Promise((r) => setTimeout(r, 30));
    expect(runs.n).toBe(pulledAtCancel);
    expect(runs.n).toBeLessThan(10);
    expect(runs.ended).toBe(true);
    expect(passes.n).toBe(0);
  });

  it('a read that fails part-way errors the stream instead of ending it', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(readAll(historyJsonStream(HEAD, failAfter([{ id: 'r1' }]), items([])))).rejects.toThrow('database went away');
    vi.restoreAllMocks();
  });

  it('over real HTTP, a read that fails part-way is a failed download, not a short file', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const app = new Hono();
    const big = Array.from({ length: 200 }, (_, i) => ({ id: `r${i}`, pad: 'x'.repeat(2000) }));
    app.get('/x', () => new Response(historyJsonStream(HEAD, failAfter(big), items([])), {
      headers: { 'content-type': 'application/json' },
    }));
    const server = serve({ fetch: app.fetch, port: 0, hostname: '127.0.0.1' });
    try {
      await new Promise((r) => server.once('listening', r));
      const { port } = server.address() as AddressInfo;
      const res = await fetch(`http://127.0.0.1:${port}/x`);
      expect(res.status).toBe(200);
      await expect(res.text()).rejects.toThrow();
    } finally {
      server.close();
      vi.restoreAllMocks();
    }
  });
});
