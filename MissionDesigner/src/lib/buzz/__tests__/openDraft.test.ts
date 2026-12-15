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
import { openBuzzDraft } from '@/lib/buzz/openDraft'
import { useLibraryStore } from '@/stores/libraryStore'
import { useSpecificationStore } from '@/stores/specificationStore'
import type { Library } from '@/types/library'

const library: Library = {
  id: 'lib1',
  teamId: 'team-b',
  name: 'Kitchen Workflows',
  entityType: 'workflow',
  createdAt: 0,
  updatedAt: 0,
}
const order: string[] = []

beforeEach(() => {
  order.length = 0
  useSpecificationStore.setState({
    loadLibraries: vi.fn(async () => void order.push('loadLibraries')),
    loadTree: vi.fn(async () => void order.push('loadTree')),
  })
  useLibraryStore.setState({
    libraries: [library],
    fetchLibraries: vi.fn(async () => void order.push('fetchLibraries')),
    activeEntityType: 'workflow',
    selectedTeamId: 'team-b',
    selectedLibraryId: null,
    selectedSpecificationId: null,
  })
})

describe('openBuzzDraft', () => {
  it('reads the libraries and the new workflow again, then selects it', async () => {
    await openBuzzDraft('spec9', 'lib1')
    expect(order).toEqual(['loadLibraries', 'loadTree', 'fetchLibraries'])
    expect(useSpecificationStore.getState().loadTree).toHaveBeenCalledWith('spec9')
    expect(useLibraryStore.getState()).toMatchObject({
      selectedSpecificationId: 'spec9',
      selectedLibraryId: 'lib1',
      selectedTeamId: 'team-b',
    })
  })

  it("shows the library's team when no team, or another team, is chosen", async () => {
    // A page loaded at /buzz has no team yet. Left so, the sidebar picks one as it appears
    // and that clears the selection: the author would land on an empty editor.
    for (const before of [null, 'team-a']) {
      useLibraryStore.setState({ selectedTeamId: before, selectedSpecificationId: null })
      await openBuzzDraft('spec9', 'lib1')
      expect(useLibraryStore.getState()).toMatchObject({
        selectedTeamId: 'team-b',
        selectedSpecificationId: 'spec9',
        selectedLibraryId: 'lib1',
      })
    }
  })

  it('goes to the workflows when the author last looked at another kind of library', async () => {
    useLibraryStore.setState({ activeEntityType: 'environment' })
    await openBuzzDraft('spec9', 'lib1')
    expect(useLibraryStore.getState()).toMatchObject({
      activeEntityType: 'workflow',
      selectedSpecificationId: 'spec9',
      selectedLibraryId: 'lib1',
    })
  })
})
