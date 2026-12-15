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

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { LibraryItem } from '@/components/library/LibraryItem'
import { usePrincipalStore } from '@/stores/principalStore'
import type { MePrincipal } from '@/stores/specificationStore/apiClient'
import type { Library } from '@/types/library'

vi.mock('@/components/library/SpecificationItem', () => ({ SpecificationItem: () => <div /> }))
vi.mock('@/components/library/SpecTreeItem', () => ({ SpecTreeItem: () => <div /> }))
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => vi.fn() }))

const library = (entityType: Library['entityType']): Library => ({
  id: 'lib1',
  teamId: 'team-a',
  name: 'Kitchen Workflows',
  entityType,
  createdAt: 0,
  updatedAt: 0,
})
const principal = (rights: string[], buzz?: boolean): MePrincipal => ({
  userId: 'u1',
  isAdministrator: false,
  memberships: ['team-a'],
  rightsByTeam: { 'team-a': rights },
  teams: [{ id: 'team-a', name: 'A' }],
  editLockedStates: [],
  ...(buzz === undefined ? {} : { buzz }),
})
const props = {
  isExpanded: false,
  isSelected: false,
  specifications: [],
  onToggle: () => {},
  onSelect: () => {},
  onExpand: () => {},
  onImportRuntimePackage: vi.fn(),
}
function menuItems(): string[] {
  const trigger = screen.getByRole('button', { name: /library actions/i })
  fireEvent.pointerDown(trigger)
  fireEvent.click(trigger)
  return screen.getAllByRole('menuitem').map((el) => el.textContent ?? '')
}

beforeEach(() => vi.clearAllMocks())

describe('LibraryItem: Draft with Buzz', () => {
  it('is not offered when Buzz is not set up', () => {
    for (const p of [principal(['workflow:create']), principal(['workflow:create'], false)]) {
      usePrincipalStore.setState({ principal: p })
      const { unmount } = render(<LibraryItem {...props} library={library('workflow')} />)
      expect(menuItems()).not.toContain('Draft with Buzz…')
      unmount()
    }
  })

  it('sits directly under Import Workflow Package for an author who may create workflows there', () => {
    usePrincipalStore.setState({ principal: principal(['workflow:create'], true) })
    render(<LibraryItem {...props} library={library('workflow')} />)
    const items = menuItems()
    expect(items.indexOf('Draft with Buzz…')).toBe(items.indexOf('Import Workflow Package') + 1)
  })

  it('is not offered to an author who may not create workflows there, or on another kind of library', () => {
    usePrincipalStore.setState({ principal: principal(['workflow:edit'], true) })
    const first = render(<LibraryItem {...props} library={library('workflow')} />)
    expect(menuItems()).not.toContain('Draft with Buzz…')
    first.unmount()
    usePrincipalStore.setState({ principal: principal(['action:create', 'action:edit'], true) })
    render(<LibraryItem {...props} library={library('action')} />)
    expect(menuItems()).not.toContain('Draft with Buzz…')
  })

  it('opens the start dialog for this library', () => {
    usePrincipalStore.setState({ principal: principal(['workflow:create'], true) })
    render(<LibraryItem {...props} library={library('workflow')} />)
    expect(screen.queryByLabelText('PDF document')).toBeNull()
    menuItems()
    fireEvent.click(screen.getByText('Draft with Buzz…'))
    expect(screen.getByLabelText('PDF document')).not.toBeNull()
    expect(screen.getAllByText('Kitchen Workflows').length).toBeGreaterThan(1)
  })
})
