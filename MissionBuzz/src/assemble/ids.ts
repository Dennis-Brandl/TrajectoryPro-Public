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

/**
 * An id made from a seed, so the same draft always gets the same ids. Trajectory ids are snowflake-shaped
 * numeric strings; these are 18 digits and start with 9, clear of the live time-based allocator.
 * (Same construction as .claude/skills/build-workflows/lib/build-forms.mjs.)
 */
export function oid(seed: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < seed.length; i++) {
    h1 = Math.imul(h1 ^ seed.charCodeAt(i), 0x01000193) >>> 0;
    h2 = Math.imul(h2 + seed.charCodeAt(i) + i, 0x85ebca6b) >>> 0;
  }
  const digits = (BigInt(h1) * 1000000007n + BigInt(h2)).toString().padStart(12, '7');
  return `9${digits}`.slice(0, 18).padEnd(18, '3');
}

/** The workflow name as a file name: everything outside A-Z a-z 0-9 . _ - becomes _, at most 200 characters. */
export const safeName = (name: string): string => name.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 200);

/** The date written on a package when the caller gives none. Fixed, so that the same input gives the same bytes. */
export const DEFAULT_STAMP = '2026-01-01T00:00:00.000Z';
