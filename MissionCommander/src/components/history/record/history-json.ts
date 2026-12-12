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
import type { RuntimeHistoryDetail, ScheduleHistoryDetail } from '../../../lib/api/types';
import { cleanFileNamePart } from './file-name';

// History as JSON, for analysis tools. One shape for both downloads: this module writes the
// single-run file from the record the details dialog already holds; the date-range file is written
// by the server (routes/runtime-history.ts, '/runtime-history/export'), which repeats the two
// constants below. A change to the shape is a change to both, and to HELP.md.
export const HISTORY_JSON_FORMAT = 'trajectory-pro-history';
export const HISTORY_JSON_VERSION = 1;

export type HistoryJsonFile = {
  format: string; formatVersion: number; exportedAt: string; exportedBy: string;
  /** The list filters a date-range download followed; null in a single-run file. */
  filters: null | Record<string, unknown>;
  workflowRuns: RuntimeHistoryDetail[];
  schedulePasses: ScheduleHistoryDetail[];
};

export function buildRunJsonFile(detail: RuntimeHistoryDetail, loginName: string, now: Date): HistoryJsonFile {
  return {
    format: HISTORY_JSON_FORMAT, formatVersion: HISTORY_JSON_VERSION,
    exportedAt: now.toISOString(), exportedBy: loginName,
    filters: null, workflowRuns: [detail], schedulePasses: [],
  };
}

/** The record PDF's name, as a .json file. */
export function runJsonFileName(detail: Pick<RuntimeHistoryDetail, 'runtimeLabel' | 'masterName'>): string {
  return `${cleanFileNamePart(detail.runtimeLabel)} - ${cleanFileNamePart(detail.masterName)}.json`;
}

/** Names a date-range download from the dialog's `datetime-local` values, which are already local
 *  time: '2026-12-01T00:00' reads '2026-12-01 0000'. An empty end reads 'start' / 'now'. */
export function rangeJsonFileName(from: string | undefined, to: string | undefined): string {
  const part = (v: string | undefined, open: string) =>
    (v ? cleanFileNamePart(v.replace('T', ' ').replace(/:/g, '')) : open);
  return `History ${part(from, 'start')} to ${part(to, 'now')}.json`;
}

/** Saves one run's record as a JSON file in the browser. Throws on failure; callers toast. */
export function downloadRunJson(detail: RuntimeHistoryDetail, loginName: string): void {
  const text = JSON.stringify(buildRunJsonFile(detail, loginName, new Date()), null, 2);
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  try {
    const a = document.createElement('a');
    a.href = url;
    a.download = runJsonFileName(detail);
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    URL.revokeObjectURL(url);
  }
}
