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

// Spec 2026-12-06: a resource's optional Category travels like its description.
import { describe, it, expect } from 'vitest'
import type { Specification } from '@/types/library'
import { exportEnvironmentSpec } from '../library-exporters'
import { extractWorkflowResourceSpecs } from '../parameter-extractors'
import { transformResourcePropertySpecs } from '@/lib/import/transformers'
import { RESOURCE_CATEGORIES, categoryForExport } from '@/lib/resourceCategories'
import { validateWorkflowLibrary } from '@/lib/import/schema-validator'

const envSpec = (resources: unknown[]) =>
  ({
    id: 'e1',
    libraryId: 'lib',
    name: 'Kitchen',
    description: null,
    version: '1.0.0',
    state: 'Draft',
    data: { resources, included_actions: [] },
    history: [],
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
  }) as unknown as Specification
const oven = (category?: unknown) => ({ name: 'Oven', resourceType: 'Single Use', count: 1, category })

describe('resource category', () => {
  it('the default list is the eleven categories in order', () => {
    expect(RESOURCE_CATEGORIES).toEqual([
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
    ])
  })

  it('exportEnvironmentSpec writes a trimmed category', () => {
    const out = exportEnvironmentSpec(envSpec([oven(' Machine ')]))
    expect(out.resource_property_specifications?.[0].category).toBe('Machine')
  })

  it('exportEnvironmentSpec omits a blank category', () => {
    const out = exportEnvironmentSpec(envSpec([oven('  ')]))
    expect('category' in (out.resource_property_specifications?.[0] ?? {})).toBe(false)
  })

  it('extractWorkflowResourceSpecs writes category', () => {
    const out = extractWorkflowResourceSpecs({ workflowResources: [oven('Device')] })
    expect(out?.[0].category).toBe('Device')
  })

  it('transformResourcePropertySpecs reads category back; absent stays undefined', () => {
    const back = transformResourcePropertySpecs([
      { name: 'A', resource_type: 'binary exclusive use', category: 'Line' },
      { name: 'B', resource_type: 'binary exclusive use' },
    ])
    expect(back?.[0].category).toBe('Line')
    expect(back?.[1].category).toBeUndefined()
    expect('category' in (back?.[1] ?? {})).toBe(false)
  })

  it('categoryForExport drops non-strings and over-long values', () => {
    expect(categoryForExport(7)).toBeUndefined()
    expect(categoryForExport('x'.repeat(51))).toBeUndefined()
    expect(categoryForExport('x'.repeat(50))).toBe('x'.repeat(50))
    expect(categoryForExport(undefined)).toBeUndefined()
  })
})

// Final review: a bad category in a package must be dropped leniently, not fail the import.
describe('import schema tolerates a non-string category', () => {
  const me = (local_id: string, oid: string) => ({
    local_id,
    oid,
    version: '1.0.0',
    last_modified_date: '2026-06-01T00:00:00Z',
  })
  const lib = (category: unknown) => ({
    ...me('Lib', 'lib-1'),
    workflow_specifications: [
      {
        schemaVersion: '4.0',
        ...me('Wf', 'wf-1'),
        resource_property_specifications: [{ name: 'Oven', resource_type: 'binary exclusive use', category }],
        steps: [
          { ...me('Start', 's1'), step_type: 'START', position: { x: 0, y: 0 } },
          { ...me('End', 'e1'), step_type: 'END', position: { x: 0, y: 0 } },
        ],
        connections: [{ from_step_id: 's1', to_step_id: 'e1' }],
      },
    ],
  })
  it.each([7, null])('category %j passes the workflow-library schema', (category) => {
    expect(validateWorkflowLibrary(lib(category)).success).toBe(true)
  })
  it('a string category passes too', () => {
    expect(validateWorkflowLibrary(lib('Machine')).success).toBe(true)
  })
})
