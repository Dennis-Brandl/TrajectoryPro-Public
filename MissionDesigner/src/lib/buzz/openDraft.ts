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

import { useLibraryStore } from '@/stores/libraryStore'
import { useSpecificationStore } from '@/stores/specificationStore'

/**
 * Opens a draft Buzz made in the editor. The import may have created an environment and an
 * action library, and the stores were filled at sign-in: read them again first, as the
 * package import does (stores/specificationStore/flows.ts importWorkflow).
 */
export async function openBuzzDraft(rootSpecId: string, libraryId: string): Promise<void> {
  await useSpecificationStore.getState().loadLibraries()
  await useSpecificationStore.getState().loadTree(rootSpecId)
  await useLibraryStore.getState().fetchLibraries()
  // Changing the kind of library shown, or the team, clears the selection: do both first.
  // A page loaded at /buzz has no team yet; left so, the sidebar picks one as it appears.
  const view = useLibraryStore.getState()
  if (view.activeEntityType !== 'workflow') view.setActiveEntityType('workflow')
  const teamId = view.libraries.find((l) => l.id === libraryId)?.teamId
  if (teamId && teamId !== view.selectedTeamId) view.setSelectedTeamId(teamId)
  useLibraryStore.getState().setSelectedSpecification(rootSpecId, libraryId)
}
