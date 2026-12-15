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

import { unzipSync, zipSync } from 'fflate';

// A fixed entry date, so that the same files always give the same bytes.
const ENTRY_DATE = new Date(2026, 0, 1);

export function zipPackage(files: Record<string, Uint8Array>): Uint8Array {
  const entries: Record<string, [Uint8Array, { mtime: Date; level: 6 }]> = {};
  for (const [name, bytes] of Object.entries(files)) entries[name] = [bytes, { mtime: ENTRY_DATE, level: 6 }];
  return zipSync(entries);
}

export function unzipPackage(zip: Uint8Array): Record<string, Uint8Array> {
  return unzipSync(zip);
}
