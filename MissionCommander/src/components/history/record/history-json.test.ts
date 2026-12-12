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
// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import type { RuntimeHistoryDetail } from '../../../lib/api/types';
import {
  HISTORY_JSON_FORMAT, HISTORY_JSON_VERSION, buildRunJsonFile, runJsonFileName, rangeJsonFileName, downloadRunJson,
} from './history-json';

const fixture: RuntimeHistoryDetail = {
  id: 'h1', workflowInstanceId: null, workCenterId: 'wc', workCenterName: 'Line 1', runtimeNumber: 4, runtimeLabel: 'MIX-20261027-0004',
  masterName: 'Pizza "Order" é', masterOid: 'm', masterVersion: '1.2.0', masterState: 'Effective', finalState: 'completed',
  startedAt: '2026-10-27T14:14:03Z', finishedAt: '2026-10-27T14:21:47Z', scheduleLabel: null, createdAt: '2026-10-27T14:14:03Z',
  startingParams: { Size: 'large' }, trace: [], properties: {}, stepParams: null,
  stepNames: {}, startedByLoginName: 'jdoe', startedByUserId: 'u1', userNames: {},
  createdByLabel: null, createdByInstanceId: null, outputs: [], controlEvents: [], stepRuns: [], signatures: [],
};

const urlApi = URL as unknown as { createObjectURL?: unknown; revokeObjectURL?: unknown };
afterEach(() => {
  vi.restoreAllMocks();
  delete urlApi.createObjectURL; // jsdom has neither; the test below supplies them
  delete urlApi.revokeObjectURL;
});

describe('buildRunJsonFile', () => {
  it('wraps one run in the shared envelope', () => {
    const now = new Date('2026-12-11T15:04:05.000Z');
    const file = buildRunJsonFile(fixture, 'dbrandl', now);
    expect(Object.keys(file)).toEqual(['format', 'formatVersion', 'exportedAt', 'exportedBy', 'filters', 'workflowRuns', 'schedulePasses']);
    expect(HISTORY_JSON_FORMAT).toBe('trajectory-pro-history');
    expect(HISTORY_JSON_VERSION).toBe(1);
    expect(file.format).toBe('trajectory-pro-history');
    expect(file.formatVersion).toBe(1);
    expect(file.exportedAt).toBe('2026-12-11T15:04:05.000Z');
    expect(file.exportedBy).toBe('dbrandl');
    expect(file.filters).toBeNull();
    expect(file.workflowRuns).toEqual([fixture]);
    expect(file.schedulePasses).toEqual([]);
  });
});

describe('file names', () => {
  it('runJsonFileName matches the PDF name with .json', () => {
    expect(runJsonFileName({ runtimeLabel: 'RW-12', masterName: 'Mix: A/B' })).toBe('RW-12 - Mix_ A_B.json');
    expect(runJsonFileName({ runtimeLabel: 'RW-1', masterName: 'a\\b*c?d"e<f>g|h' })).toBe('RW-1 - a_b_c_d_e_f_g_h.json');
  });

  it('rangeJsonFileName names the local range, with start/now for an open end', () => {
    expect(rangeJsonFileName('2026-12-01T00:00', '2026-12-11T23:59')).toBe('History 2026-12-01 0000 to 2026-12-11 2359.json');
    expect(rangeJsonFileName(undefined, '2026-12-11T23:59')).toBe('History start to 2026-12-11 2359.json');
    expect(rangeJsonFileName('2026-12-01T00:00', undefined)).toBe('History 2026-12-01 0000 to now.json');
    expect(rangeJsonFileName(undefined, undefined)).toBe('History start to now.json');
    expect(rangeJsonFileName('', '')).toBe('History start to now.json');
  });
});

describe('downloadRunJson', () => {
  it('saves the envelope as a JSON file that parses back to the record', async () => {
    let saved: Blob | undefined;
    const createObjectURL = vi.fn((b: Blob) => { saved = b; return 'blob:x'; });
    const revokeObjectURL = vi.fn();
    Object.assign(urlApi, { createObjectURL, revokeObjectURL });
    let clickedName = '';
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { clickedName = this.download; });

    downloadRunJson(fixture, 'dbrandl');

    expect(clickedName).toBe('MIX-20261027-0004 - Pizza _Order_ é.json');
    expect(saved!.type).toBe('application/json');
    const text = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsText(saved!);
    });
    const parsed = JSON.parse(text);
    expect(parsed.workflowRuns).toEqual([fixture]);
    expect(parsed.exportedBy).toBe('dbrandl');
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:x');
  });
});
