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

import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { SpecificationHeader } from '@/components/canvas/SpecificationHeader'
import { useLibraryStore } from '@/stores/libraryStore'
import { useSpecificationStore } from '@/stores/specificationStore'
import type { Library, Specification } from '@/types/library'

// Spec 2026-12-06: the environments header is one dropdown with "Add environment..." on top.
vi.mock('@/components/canvas/OutdatedActionsChip', () => ({ OutdatedActionsChip: () => null }))

const spec = (id: string, libraryId: string, name: string, data: Record<string, unknown> = {}): Specification =>
  ({
    id,
    libraryId,
    name,
    version: '1.0.0',
    state: 'Draft',
    data,
    history: [],
    createdAt: 0,
    updatedAt: 0,
  }) as unknown as Specification

const updateInMemory = vi.fn()

function seed(chosen: string[]) {
  useLibraryStore.setState({
    libraries: [
      { id: 'wf-lib', name: 'Workflows', entityType: 'workflow' } as unknown as Library,
      { id: 'env-lib-1', name: 'Plant', entityType: 'environment' } as unknown as Library,
      { id: 'env-lib-2', name: 'Lab', entityType: 'environment' } as unknown as Library,
    ],
    specifications: new Map([
      ['wf-lib', [spec('wf1', 'wf-lib', 'Recipe', { environmentSpecIds: chosen })]],
      ['env-lib-1', [spec('ea', 'env-lib-1', 'Env A'), spec('eb', 'env-lib-1', 'Env B')]],
      ['env-lib-2', [spec('ec', 'env-lib-2', 'Env C')]],
    ]),
    selectedLibraryId: 'wf-lib',
    selectedSpecificationId: 'wf1',
    fetchSpecifications: vi.fn(async () => {}),
  } as never)
}

beforeEach(() => {
  cleanup()
  updateInMemory.mockReset()
  useSpecificationStore.setState({ updateInMemory } as never)
})

const trigger = () => screen.getByRole('button', { name: /Environments/ })
const lastSavedIds = () => updateInMemory.mock.calls[updateInMemory.mock.calls.length - 1]?.[1].data.environmentSpecIds

describe('SpecificationHeader environments dropdown', () => {
  it('the trigger shows the first environment and +N more', () => {
    seed(['ea', 'eb', 'ec'])
    render(<SpecificationHeader />)
    expect(trigger().textContent).toContain('Env A')
    expect(trigger().textContent).toContain('(+2 more)')
    // No tag row: the other environments are not on screen until the menu opens.
    expect(screen.queryByText('Env B')).toBeNull()
  })

  it('the trigger reads Add environment... when none are chosen', () => {
    seed([])
    render(<SpecificationHeader />)
    expect(trigger().textContent).toContain('Add environment...')
  })

  it('Add environment... is the first menu entry', async () => {
    seed(['ea'])
    const user = userEvent.setup()
    render(<SpecificationHeader />)
    await user.click(trigger())
    expect(screen.getAllByRole('menuitem')[0].textContent).toContain('Add environment...')
  })

  it('adding from the menu saves the new environment id', async () => {
    seed(['ea'])
    const user = userEvent.setup()
    render(<SpecificationHeader />)
    await user.click(trigger())
    await user.click(screen.getByRole('menuitem', { name: /Add environment/ }))
    await user.click(screen.getByRole('menuitem', { name: /Env C/ }))
    expect(lastSavedIds()).toEqual(['ea', 'ec'])
  })

  it('the ✕ removes an environment', async () => {
    seed(['ea', 'eb'])
    const user = userEvent.setup()
    render(<SpecificationHeader />)
    await user.click(trigger())
    await user.click(screen.getByRole('button', { name: 'Remove Env A' }))
    expect(lastSavedIds()).toEqual(['eb'])
  })

  it('removing the last environment leaves the Add environment... trigger', async () => {
    seed(['ea'])
    const user = userEvent.setup()
    render(<SpecificationHeader />)
    await user.click(trigger())
    await user.click(screen.getByRole('button', { name: 'Remove Env A' }))
    expect(lastSavedIds()).toEqual([])
    await user.keyboard('{Escape}')
    expect(trigger().textContent).toContain('Add environment...')
  })

  // Final review: a keyboard user must be able to remove an environment too.
  it('Delete on a focused environment row removes it', async () => {
    seed(['ea', 'eb'])
    const user = userEvent.setup()
    render(<SpecificationHeader />)
    trigger().focus()
    await user.keyboard('{Enter}')
    const row = screen.getByRole('menuitem', { name: /Env B/ })
    row.focus()
    await user.keyboard('{Delete}')
    expect(lastSavedIds()).toEqual(['ea'])
  })
})
