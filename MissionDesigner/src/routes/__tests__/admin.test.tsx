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

const search: { tab?: string } = {}
// The address holds the open tab; a test draws the page again after a change of address.
const navigate = vi.hoisted(() => vi.fn())

vi.mock('@tanstack/react-router', () => ({
  createFileRoute: () => (opts: unknown) => ({ options: opts }),
  getRouteApi: () => ({
    useRouteContext: () => ({ user: { id: 'u1', isAdministrator: true } }),
    useSearch: () => search,
  }),
  useNavigate: () => navigate,
  useBlocker: () => {},
}))
vi.mock('@/components/shell/HeaderTools', () => ({ HeaderTools: () => null }))
vi.mock('@/components/admin/AccountsTab', () => ({ AccountsTab: () => <div>accounts-content</div> }))
vi.mock('@/components/admin/TeamsTab', () => ({ TeamsTab: () => <div>teams-content</div> }))
vi.mock('@/components/admin/RolesTab', () => ({ RolesTab: () => <div /> }))
vi.mock('@/components/admin/ESignatureRolesTab', () => ({ ESignatureRolesTab: () => <div /> }))
vi.mock('@/components/admin/LibraryAdminTab', () => ({ LibraryAdminTab: () => <div /> }))
vi.mock('@/components/admin/DatabaseTab', () => ({ DatabaseTab: () => <div /> }))
vi.mock('@/components/admin/CleanupTab', () => ({ CleanupTab: () => <div /> }))

vi.mock('@/components/admin/BuzzSettingsTab', () => ({ BuzzSettingsTab: () => <div>buzz-content</div> }))
const principal = { buzz: false }
vi.mock('@/stores/principalStore', () => ({ usePrincipal: () => principal }))

import { AdminPage } from '@/routes/_authenticated/admin'

describe('AdminPage tab bar', () => {
  beforeEach(() => {
    delete search.tab
    navigate.mockReset()
    navigate.mockImplementation((to: { search?: { tab?: string } }) => void (search.tab = to.search?.tab))
    principal.buzz = false
  })

  it('opens the tab named in ?tab= (the rail Teams icon)', () => {
    search.tab = 'teams'
    render(<AdminPage />)
    expect(screen.getByText('teams-content')).toBeTruthy()
  })

  it('has a Buzz tab only when Buzz is set up', () => {
    search.tab = 'buzz'
    const { unmount } = render(<AdminPage />)
    expect(screen.queryByRole('tab', { name: 'Buzz' })).toBeNull()
    expect(screen.queryByText('buzz-content')).toBeNull()
    expect(screen.getByText('accounts-content')).toBeTruthy()
    unmount()
    principal.buzz = true
    render(<AdminPage />)
    expect(screen.getByRole('tab', { name: 'Buzz' }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByText('buzz-content')).toBeTruthy()
  })

  it('keeps the tab names and switches content', () => {
    const { rerender } = render(<AdminPage />)
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual([
      'Accounts',
      'Teams',
      'Roles',
      'E-Signature Roles',
      'Action Libraries',
      'Environment Libraries',
      'Step Libraries',
      'Workflows',
      'Database',
      'Cleanup',
    ])
    expect(screen.getByText('accounts-content')).toBeTruthy()
    // The active tab is plain shared Tabs styling: no extra underline element inside it.
    expect(screen.getByRole('tab', { selected: true }).querySelector('div')).toBeNull()
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Teams' }), { button: 0 })
    expect(navigate).toHaveBeenCalledWith({ to: '/admin', search: { tab: 'teams' }, replace: true })
    rerender(<AdminPage />)
    expect(screen.getByText('teams-content')).toBeTruthy()
    expect(screen.getByRole('tab', { name: 'Teams' }).getAttribute('aria-selected')).toBe('true')
  })
})
