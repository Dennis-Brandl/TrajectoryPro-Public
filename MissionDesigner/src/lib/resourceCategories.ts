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

import { TYPE_NAME_MAX } from '@/lib/packageFormat/type-name'

/**
 * Resource Categories offered as suggestions (spec 2026-12-06; any text is still accepted).
 * A future ISA-95 Work Master hint: e.g. "Equipment (Role)" becomes an Equipment Specification.
 */
export const RESOURCE_CATEGORIES: readonly string[] = [
  'Equipment (Role)',
  'Physical Asset',
  'Database',
  'Location',
  'Person',
  'Personnel',
  'Unit',
  'Machine',
  'Device',
  'Storage Unit',
  'Line',
]

export const MAX_RESOURCE_CATEGORY_LENGTH = TYPE_NAME_MAX

/** The value written on the wire: trimmed; undefined when blank, not a string, or over 50. */
export function categoryForExport(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const t = raw.trim()
  return t === '' || t.length > MAX_RESOURCE_CATEGORY_LENGTH ? undefined : t
}

/** Spread into an exported resource: `{ category }` only when there is one. */
export function categoryField(raw: unknown): { category?: string } {
  const c = categoryForExport(raw)
  return c === undefined ? {} : { category: c }
}

/** Spread into an imported resource: copy a string category, nothing otherwise. */
export function importedCategory(raw: unknown): { category?: string } {
  return typeof raw === 'string' && raw !== '' ? { category: raw } : {}
}
