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

import { useEffect, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { toast } from 'sonner'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@mission/ui'
import { buzzApi, buzzErrorDetails, buzzErrorMessage } from '@/lib/buzz/buzzApi'
import { STRUCTURE_NOT_RESOLVED } from '@/lib/buzz/buzzMarks'
import { openBuzzDraft } from '@/lib/buzz/openDraft'
import { ApiError } from '@/stores/specificationStore/apiClient'
import type { DraftAction, Edits, JobSummary, Review, SectionClass } from '@/lib/buzz/types'
import { BuzzActionsTab } from './BuzzActionsTab'
import { BuzzDocumentPane } from './BuzzDocumentPane'
import { BuzzNotReadTab } from './BuzzNotReadTab'
import { BuzzResourcesTab } from './BuzzResourcesTab'
import { BuzzStepsPane } from './BuzzStepsPane'

interface DraftRef {
  rootSpecId: string
  libraryId: string
}

/**
 * The review of a finished job: the document on the left, what Buzz drafted from it on the right.
 * Everything here changes the Buzz job. Nothing exists in Designer's libraries until "Create draft".
 * `onRerun` takes the job once it is back in the queue to be read again.
 */
export function BuzzReview({ job, onRerun }: { job: JobSummary; onRerun: (job: JobSummary) => void }) {
  const navigate = useNavigate()
  const [review, setReview] = useState<Review | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [procedureId, setProcedureId] = useState<string | null>(null)
  const [selectedStepId, setSelectedStepId] = useState<string | null>(null)
  /** Section classes the author changed and Buzz has not read again. */
  const [newClass, setNewClass] = useState<Record<string, SectionClass>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [editsLost, setEditsLost] = useState<number | null>(null)
  const [creating, setCreating] = useState(false)
  const [existing, setExisting] = useState<DraftRef | null>(null)
  const [refused, setRefused] = useState<{ title: string; details: string[] } | null>(null)

  useEffect(() => {
    let stopped = false
    buzzApi.getReview(job.id).then(
      (r) => !stopped && setReview(r),
      (err: unknown) => !stopped && setLoadError(buzzErrorMessage(err)),
    )
    return () => {
      stopped = true
    }
  }, [job.id])

  if (!review)
    return loadError ? (
      <p role="alert" className="p-6 text-sm text-destructive">
        {loadError}
      </p>
    ) : (
      <p className="p-6 text-sm text-muted-foreground">Loading…</p>
    )

  const { result, edits } = review
  const procedure = result.procedures.find((p) => p.id === procedureId) ?? result.procedures[0]
  const selectedStep = procedure?.steps.find((s) => s.id === selectedStepId) ?? null
  const actionOf = Object.fromEntries(result.assignments.map((a) => [a.stepId, a.actionName]))
  const stepCount: Record<string, number> = {}
  for (const a of result.assignments) stepCount[a.actionName] = (stepCount[a.actionName] ?? 0) + 1
  const canCreate = procedure !== undefined && review.packages.some((p) => p.procedureId === procedure.id)

  const classes: Record<string, SectionClass | undefined> = {}
  for (const s of result.document.sections) classes[s.id] = newClass[s.id] ?? s.class
  const changed = Object.fromEntries(
    result.document.sections
      .filter((s) => newClass[s.id] !== undefined && newClass[s.id] !== s.class)
      .map((s) => [s.id, newClass[s.id]]),
  )
  const changedCount = Object.keys(changed).length

  const save = async (next: Edits) => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      setReview(await buzzApi.saveEdits(job.id, next))
    } catch (err) {
      setError(buzzErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  // Named as the screen shows it: Buzz stores each edit under the name it first gave the action.
  const rename = (action: DraftAction, to: string) =>
    void save({ ...edits, actionRename: { ...edits.actionRename, [action.name]: to } })

  const readAgain = async (confirmed: boolean) => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      if (!confirmed) {
        const lost = await buzzApi.rerunCheck(job.id, 'classify')
        if (lost > 0) {
          setEditsLost(lost)
          return
        }
      }
      setEditsLost(null)
      await buzzApi.saveEdits(job.id, { ...edits, sectionClass: { ...edits.sectionClass, ...changed } })
      onRerun(await buzzApi.rerun(job.id, 'classify'))
    } catch (err) {
      setError(buzzErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const open = async (ref: DraftRef) => {
    setError(null)
    try {
      await openBuzzDraft(ref.rootSpecId, ref.libraryId)
    } catch {
      // The draft exists. Leave a way to try again: "Create draft" would only say it was already created.
      setExisting(ref)
      setError('Designer could not open the draft. Reload the page, then look for it in its library.')
      return
    }
    void navigate({ to: '/' })
  }

  const createDraft = async () => {
    if (creating || !procedure) return
    setCreating(true)
    setError(null)
    setExisting(null)
    try {
      const ref = await buzzApi.createDraft(job.id, procedure.id)
      // The name it has in the library: the import changes it when one of that name is already there.
      toast.success(`Draft "${ref.name}" created`)
      await open(ref)
    } catch (err) {
      const body = err instanceof ApiError ? err.body : {}
      const code = err instanceof ApiError ? err.code : ''
      if (code === 'buzz_draft_exists' && typeof body.rootSpecId === 'string' && typeof body.libraryId === 'string')
        setExisting({ rootSpecId: body.rootSpecId, libraryId: body.libraryId })
      else if (code === 'buzz_import_warnings' || code === 'buzz_package_invalid')
        setRefused({ title: buzzErrorMessage(err), details: buzzErrorDetails(err) })
      else setError(buzzErrorMessage(err))
    } finally {
      setCreating(false)
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col text-sm">
      <div className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-2">
        <h2 className="min-w-0 truncate text-base font-semibold">{job.draftName}</h2>
        {result.procedures.length > 1 && (
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            Procedure
            <select
              className="h-8 rounded-md border border-input bg-background px-2 text-sm text-foreground"
              value={procedure?.id ?? ''}
              onChange={(e) => {
                setProcedureId(e.target.value)
                setSelectedStepId(null)
                setExisting(null)
              }}
            >
              {result.procedures.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="flex-1" />
        {existing && (
          <>
            <span>This draft was already created.</span>
            <Button variant="outline" size="sm" onClick={() => void open(existing)}>
              Open it
            </Button>
          </>
        )}
        {procedure && (
          <Button size="sm" disabled={creating || !canCreate} onClick={() => void createDraft()}>
            {creating ? 'Creating…' : 'Create draft'}
          </Button>
        )}
      </div>

      {error && (
        <p role="alert" className="border-b border-border px-4 py-2 text-destructive">
          {error}
        </p>
      )}
      {changedCount > 0 && (
        <div className="flex items-center gap-3 border-b border-border bg-accent/40 px-4 py-2">
          <span>
            You changed the class of {changedCount === 1 ? '1 section' : `${changedCount} sections`}. Read the document
            again from these sections?
          </span>
          <Button size="sm" disabled={busy} onClick={() => void readAgain(false)}>
            Read again
          </Button>
        </div>
      )}

      <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-2">
        <div className="min-h-0 overflow-auto border-r border-border">
          <BuzzDocumentPane
            document={result.document}
            classes={classes}
            selectedStep={selectedStep}
            onClassChange={(id, value) => setNewClass((c) => ({ ...c, [id]: value }))}
          />
        </div>
        <div className="min-h-0 overflow-auto p-4">
          {!procedure ? (
            <p className="text-muted-foreground">
              Buzz found no procedure in this document. If a section holds one, set its class to Procedure and read
              again.
            </p>
          ) : (
            <>
              {procedure.structureNotResolved && (
                <p className="mb-3 rounded-md border border-border bg-accent/40 p-2">{STRUCTURE_NOT_RESOLVED}</p>
              )}
              {!canCreate && (
                <div className="mb-3 rounded-md border border-border p-2">
                  <p>Buzz could not build a draft of this procedure.</p>
                  {review.problems.length > 0 && (
                    <ul className="mt-1 list-disc pl-5 text-muted-foreground">
                      {review.problems.map((p, i) => (
                        <li key={i}>{p}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
              <Tabs defaultValue="steps">
                <TabsList>
                  <TabsTrigger value="steps">Steps</TabsTrigger>
                  <TabsTrigger value="actions">Actions</TabsTrigger>
                  <TabsTrigger value="resources">Resources</TabsTrigger>
                  <TabsTrigger value="notread">Not read</TabsTrigger>
                </TabsList>
                <TabsContent value="steps">
                  <BuzzStepsPane
                    procedure={procedure}
                    actions={result.actions}
                    actionOf={actionOf}
                    selectedStepId={selectedStepId}
                    disabled={busy}
                    onSelect={setSelectedStepId}
                    onActionChange={(stepId, name) =>
                      void save({ ...edits, stepAction: { ...edits.stepAction, [stepId]: name } })
                    }
                  />
                </TabsContent>
                <TabsContent value="actions">
                  <BuzzActionsTab
                    actions={result.actions}
                    stepCount={stepCount}
                    disabled={busy}
                    onRename={rename}
                    onMerge={(action, into) =>
                      void save({ ...edits, actionMerge: { ...edits.actionMerge, [action.name]: into } })
                    }
                  />
                </TabsContent>
                <TabsContent value="resources">
                  <BuzzResourcesTab
                    resources={result.resources}
                    dropped={edits.resourcesDropped}
                    disabled={busy}
                    onKeep={(name, keep) =>
                      void save({
                        ...edits,
                        resourcesDropped: keep
                          ? edits.resourcesDropped.filter((n) => n !== name)
                          : [...edits.resourcesDropped.filter((n) => n !== name), name],
                      })
                    }
                  />
                </TabsContent>
                <TabsContent value="notread">
                  <BuzzNotReadTab result={result} />
                </TabsContent>
              </Tabs>
            </>
          )}
        </div>
      </div>

      <AlertDialog open={editsLost !== null} onOpenChange={(isOpen) => !isOpen && setEditsLost(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Read the document again</AlertDialogTitle>
            <AlertDialogDescription>This discards {editsLost} of your changes. Continue?</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void readAgain(true)}>Continue</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={refused !== null} onOpenChange={(isOpen) => !isOpen && setRefused(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>The draft was not created</DialogTitle>
            <DialogDescription>{refused?.title}</DialogDescription>
          </DialogHeader>
          <ul className="max-h-72 list-disc space-y-1 overflow-auto pl-5 text-sm">
            {refused?.details.map((d, i) => (
              <li key={i}>{d}</li>
            ))}
          </ul>
          <DialogFooter>
            <Button onClick={() => setRefused(null)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
