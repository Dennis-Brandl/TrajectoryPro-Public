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

import { useEffect, useState, useMemo } from 'react'
import { ArrowLeft, ChevronDown, Plus, Server, X } from 'lucide-react'
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@mission/ui'
import { useLibraryStore } from '@/stores/libraryStore'
import { useSpecificationStore } from '@/stores/specificationStore'
import type { Specification } from '@/types/library'
import { OutdatedActionsChip } from './OutdatedActionsChip'

interface EnvironmentSpecWithLibrary {
  spec: Specification
  libraryName: string
}

/**
 * Header component for workflow/step specifications showing environment associations.
 * Allows selecting specific environment specifications (not just libraries).
 * Displays above the canvas when editing a specification.
 */
export function SpecificationHeader() {
  const selectedSpecificationId = useLibraryStore((s) => s.selectedSpecificationId)
  const selectedLibraryId = useLibraryStore((s) => s.selectedLibraryId)
  const libraries = useLibraryStore((s) => s.libraries)
  const specifications = useLibraryStore((s) => s.specifications)
  const fetchSpecifications = useLibraryStore((s) => s.fetchSpecifications)

  // Store environment specification IDs (not library IDs)
  const [environmentSpecIds, setEnvironmentSpecIds] = useState<string[]>([])
  const [isSaving, setIsSaving] = useState(false)
  // The menu shows the chosen environments ('list') or the picker for adding one ('add').
  const [menuMode, setMenuMode] = useState<'list' | 'add'>('list')

  // Get the selected specification
  const selectedSpecification = useMemo(() => {
    if (!selectedSpecificationId || !selectedLibraryId) return null
    const libSpecs = specifications.get(selectedLibraryId)
    return libSpecs?.find((s) => s.id === selectedSpecificationId) || null
  }, [selectedSpecificationId, selectedLibraryId, specifications])

  // Get all environment libraries
  const environmentLibraries = useMemo(() => libraries.filter((lib) => lib.entityType === 'environment'), [libraries])

  // Fetch specifications for all environment libraries (parallel)
  useEffect(() => {
    const toFetch = environmentLibraries.filter((lib) => !specifications.has(lib.id))
    if (toFetch.length > 0) {
      Promise.all(toFetch.map((lib) => fetchSpecifications(lib.id))).catch((err) =>
        console.error('Failed to fetch environment specs:', err),
      )
    }
  }, [environmentLibraries, specifications, fetchSpecifications])

  // Build list of all environment specs with their library names
  const allEnvironmentSpecs = useMemo(() => {
    const result: EnvironmentSpecWithLibrary[] = []
    for (const lib of environmentLibraries) {
      const libSpecs = specifications.get(lib.id) || []
      for (const spec of libSpecs) {
        result.push({ spec, libraryName: lib.name })
      }
    }
    return result
  }, [environmentLibraries, specifications])

  // Load specification's environment spec IDs when selection changes
  // Support both old format (environmentLibraryIds) and new format (environmentSpecIds)
  useEffect(() => {
    if (selectedSpecification) {
      const specData = selectedSpecification.data as { environmentSpecIds?: string[] } | undefined
      // Prefer new format, fall back to empty array (not old library IDs)
      setEnvironmentSpecIds(specData?.environmentSpecIds || selectedSpecification.environmentLibraryIds || [])
    }
  }, [selectedSpecification])

  // Get available environment specs (not yet selected)
  const availableEnvironmentSpecs = useMemo(
    () => allEnvironmentSpecs.filter((e) => !environmentSpecIds.includes(e.spec.id)),
    [allEnvironmentSpecs, environmentSpecIds],
  )

  // Group available specs by library for the dropdown
  const groupedAvailableSpecs = useMemo(() => {
    const groups = new Map<string, EnvironmentSpecWithLibrary[]>()
    for (const envSpec of availableEnvironmentSpecs) {
      const existing = groups.get(envSpec.libraryName) || []
      existing.push(envSpec)
      groups.set(envSpec.libraryName, existing)
    }
    return groups
  }, [availableEnvironmentSpecs])

  const handleAddEnvironment = async (envSpecId: string) => {
    if (!envSpecId || !selectedSpecificationId) return
    if (environmentSpecIds.includes(envSpecId)) return

    const newIds = [...environmentSpecIds, envSpecId]
    setEnvironmentSpecIds(newIds)
    setIsSaving(true)

    try {
      // Get existing spec data to preserve other properties
      const existingData = (selectedSpecification?.data || {}) as Record<string, unknown>
      useSpecificationStore.getState().updateInMemory(selectedSpecificationId, {
        data: { ...existingData, environmentSpecIds: newIds },
      })
    } catch (error) {
      // Revert on error
      setEnvironmentSpecIds(environmentSpecIds)
      console.error('Failed to add environment:', error)
    } finally {
      setIsSaving(false)
    }
  }

  const handleRemoveEnvironment = async (envSpecId: string) => {
    if (!selectedSpecificationId) return

    const newIds = environmentSpecIds.filter((id) => id !== envSpecId)
    setEnvironmentSpecIds(newIds)
    setIsSaving(true)

    try {
      // Get existing spec data to preserve other properties
      const existingData = (selectedSpecification?.data || {}) as Record<string, unknown>
      useSpecificationStore.getState().updateInMemory(selectedSpecificationId, {
        data: { ...existingData, environmentSpecIds: newIds },
      })
    } catch (error) {
      // Revert on error
      setEnvironmentSpecIds(environmentSpecIds)
      console.error('Failed to remove environment:', error)
    } finally {
      setIsSaving(false)
    }
  }

  // Find environment spec by ID
  const findEnvSpec = (specId: string) => {
    return allEnvironmentSpecs.find((e) => e.spec.id === specId)
  }

  if (!selectedSpecification) return null

  // Hide the header entirely when there are no environments to display or add
  if (environmentSpecIds.length === 0 && availableEnvironmentSpecs.length === 0) return null

  const firstEnvName = environmentSpecIds.length > 0 ? findEnvSpec(environmentSpecIds[0])?.spec.name || 'Unknown' : null
  const triggerText =
    firstEnvName === null
      ? 'Add environment...'
      : environmentSpecIds.length > 1
        ? `${firstEnvName} (+${environmentSpecIds.length - 1} more)`
        : firstEnvName

  return (
    <div className="h-10 bg-side-panel border-b border-border flex items-center px-4 gap-4">
      <div className="flex items-center gap-2 flex-1">
        <span className="text-xs text-muted-foreground whitespace-nowrap">Environments:</span>

        {/* One dropdown (spec 2026-12-06): "Add environment..." on top, then each chosen environment with ✕. */}
        <DropdownMenu onOpenChange={(open) => !open && setMenuMode('list')}>
          <DropdownMenuTrigger asChild>
            <Button
              variant="outline"
              size="sm"
              aria-label={`Environments: ${triggerText}`}
              className="h-7 max-w-80 text-xs gap-1.5"
              disabled={isSaving}
            >
              <Server className="h-3 w-3 text-emerald-600 shrink-0" />
              <span className="truncate">{triggerText}</span>
              <ChevronDown className="h-3 w-3 shrink-0" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="min-w-64">
            {menuMode === 'list' ? (
              <>
                <DropdownMenuItem
                  disabled={availableEnvironmentSpecs.length === 0}
                  onSelect={(e) => {
                    e.preventDefault()
                    setMenuMode('add')
                  }}
                  className="text-xs"
                >
                  <Plus className="h-3 w-3" />
                  <span>Add environment...</span>
                  {availableEnvironmentSpecs.length === 0 && (
                    <span className="ml-auto text-[11px] text-muted-foreground">No other environments</span>
                  )}
                </DropdownMenuItem>
                {environmentSpecIds.length > 0 && <DropdownMenuSeparator />}
                {environmentSpecIds.map((envSpecId) => {
                  const envSpec = findEnvSpec(envSpecId)
                  const name = envSpec?.spec.name || 'Unknown'
                  return (
                    <DropdownMenuItem
                      key={envSpecId}
                      onSelect={(e) => e.preventDefault()}
                      // Keyboard removal: Radix keeps Tab inside the menu, so the ✕ below is
                      // mouse-only and Delete / Backspace on the focused row removes it.
                      onKeyDown={(e) => {
                        if (e.key === 'Delete' || e.key === 'Backspace') {
                          e.preventDefault()
                          handleRemoveEnvironment(envSpecId)
                        }
                      }}
                      title="Press Delete to remove"
                      className="text-xs gap-2"
                    >
                      <Server className="h-3 w-3 text-emerald-600" />
                      <span className="truncate">{name}</span>
                      {envSpec && <span className="text-muted-foreground text-[11px]">({envSpec.libraryName})</span>}
                      <button
                        type="button"
                        aria-label={`Remove ${name}`}
                        tabIndex={-1}
                        onClick={(e) => {
                          e.stopPropagation()
                          handleRemoveEnvironment(envSpecId)
                        }}
                        className="ml-auto rounded p-0.5 text-muted-foreground hover:text-red-500"
                        disabled={isSaving}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </DropdownMenuItem>
                  )
                })}
              </>
            ) : (
              <>
                <DropdownMenuItem
                  onSelect={(e) => {
                    e.preventDefault()
                    setMenuMode('list')
                  }}
                  className="text-xs"
                >
                  <ArrowLeft className="h-3 w-3" />
                  <span>Back</span>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                {Array.from(groupedAvailableSpecs.entries()).map(([libraryName, specs]) => (
                  <div key={libraryName} role="group" aria-label={libraryName}>
                    <DropdownMenuLabel className="text-xs text-muted-foreground">{libraryName}</DropdownMenuLabel>
                    {specs.map((envSpec) => (
                      <DropdownMenuItem
                        key={envSpec.spec.id}
                        onSelect={() => handleAddEnvironment(envSpec.spec.id)}
                        className="text-xs gap-2"
                      >
                        <Server className="h-3 w-3 text-emerald-600" />
                        <span>{envSpec.spec.name}</span>
                      </DropdownMenuItem>
                    ))}
                  </div>
                ))}
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>

        {isSaving && <span className="text-xs text-muted-foreground">Saving...</span>}

        <OutdatedActionsChip />
      </div>
    </div>
  )
}
