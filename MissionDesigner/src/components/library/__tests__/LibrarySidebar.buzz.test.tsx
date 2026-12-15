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
import { LibrarySidebar } from '@/components/library/LibrarySidebar'
import { usePrincipalStore } from '@/stores/principalStore'
import { useLibraryStore } from '@/stores/libraryStore'
import type { MePrincipal } from '@/stores/specificationStore/apiClient'

const navigate = vi.fn()
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigate }))
vi.mock('@/components/library/LibraryTree', () => ({ LibraryTree: () => <div /> }))
vi.mock('@/components/library/TeamFilterDropdown', () => ({ TeamFilterDropdown: () => <div /> }))
vi.mock('@/components/library/CreateLibraryDialog', () => ({ CreateLibraryDialog: () => <div /> }))
vi.mock('@/components/library/use-library-export', () => ({ useLibraryExport: () => ({}) }))
vi.mock('@/components/library/use-library-import', () => ({ useLibraryImport: () => ({}) }))
vi.mock('@/components/export', () => ({ ExportMenu: () => <div />, ImportButton: () => <div /> }))

const principal = (buzz?: boolean): MePrincipal => ({
  userId: 'u1',
  isAdministrator: false,
  memberships: ['team-a'],
  rightsByTeam: { 'team-a': [] },
  teams: [{ id: 'team-a', name: 'A' }],
  editLockedStates: [],
  ...(buzz === undefined ? {} : { buzz }),
})

beforeEach(() => {
  vi.clearAllMocks()
  useLibraryStore.setState({ activeEntityType: 'workflow', selectedTeamId: 'team-a' })
})

describe('LibrarySidebar: Buzz drafts', () => {
  it('shows nothing of Buzz when Buzz is not set up', () => {
    for (const p of [principal(), principal(false)]) {
      usePrincipalStore.setState({ principal: p })
      const { unmount } = render(<LibrarySidebar />)
      expect(screen.queryByRole('button', { name: 'Buzz drafts' })).toBeNull()
      unmount()
    }
  })

  it('opens the list of Buzz drafts', () => {
    usePrincipalStore.setState({ principal: principal(true) })
    render(<LibrarySidebar />)
    fireEvent.click(screen.getByRole('button', { name: 'Buzz drafts' }))
    expect(navigate).toHaveBeenCalledWith({ to: '/buzz' })
  })

  it('offers it only beside the workflow libraries', () => {
    usePrincipalStore.setState({ principal: principal(true) })
    useLibraryStore.setState({ activeEntityType: 'action' })
    render(<LibrarySidebar />)
    expect(screen.queryByRole('button', { name: 'Buzz drafts' })).toBeNull()
  })
})
