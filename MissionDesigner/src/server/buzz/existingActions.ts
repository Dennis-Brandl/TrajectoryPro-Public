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

import { GLOBAL_TEAM_ID } from '@/lib/global-team'
import { compareSemver } from '@/types/version'
import { specReadDao } from '../dao/specReadDao'
import type { V2Session } from '../middleware/v2/permissions'

/** An action the author already has, as Buzz takes it: names only, no code. */
export interface ExistingAction {
  library: string
  name: string
  description: string
  inputs: string[]
  outputs: string[]
  /** The action's id. A draft step that uses the action refers to it by this. */
  oid: string
}

function parameterNames(list: unknown): string[] {
  if (!Array.isArray(list)) return []
  return list
    .map((p) => (p && typeof p === 'object' ? (p as { name?: unknown }).name : undefined))
    .filter((n): n is string => typeof n === 'string' && n.trim() !== '')
}

/**
 * The actions of every action library the author can see in `teamId` and in GLOBAL: one per name
 * and library, the newest version that is not obsolete.
 * Buzz uses one of these for a step when it fits, in place of proposing a new action.
 */
export async function listExistingActions(session: V2Session, teamId: string | null): Promise<ExistingAction[]> {
  const ctx = { sessionUserId: session.userId }
  const libraries = (await specReadDao.listVisibleLibraries(ctx, { entityType: 'action' })).filter(
    (l) => l.teamId === GLOBAL_TEAM_ID || (teamId !== null && l.teamId === teamId),
  )
  // The team's own libraries first: Buzz keeps the first action of a name.
  libraries.sort((a, b) => Number(a.teamId === GLOBAL_TEAM_ID) - Number(b.teamId === GLOBAL_TEAM_ID))
  const out: ExistingAction[] = []
  for (const lib of libraries) {
    // A library may hold several versions of one action. A draft calls the newest that is still in use.
    const newest = new Map<string, Awaited<ReturnType<typeof specReadDao.listRootSpecs>>[number]>()
    for (const meta of await specReadDao.listRootSpecs(ctx, lib.id)) {
      if (meta.state === 'Obsolete') continue
      const held = newest.get(meta.name)
      if (!held || compareSemver(meta.version ?? '', held.version ?? '') > 0) newest.set(meta.name, meta)
    }
    const metas = [...newest.values()]
    if (metas.length === 0) continue
    const { specs } = await specReadDao.getSpecs(
      ctx,
      metas.map((m) => m.id),
    )
    for (const meta of metas) {
      let data: { inputs?: unknown; outputs?: unknown } = {}
      try {
        data = JSON.parse(specs.get(meta.id)?.data ?? '{}') as typeof data
      } catch {
        // An action whose data cannot be read is still offered by name.
      }
      out.push({
        library: lib.name,
        name: meta.name,
        description: meta.description ?? '',
        inputs: parameterNames(data?.inputs),
        outputs: parameterNames(data?.outputs),
        oid: meta.id,
      })
    }
  }
  return out
}
