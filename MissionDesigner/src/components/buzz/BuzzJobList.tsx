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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@mission/ui'
import { buzzApi, buzzErrorMessage } from '@/lib/buzz/buzzApi'
import { isActive, statusLabel } from '@/lib/buzz/labels'
import type { AdminJob, JobSummary } from '@/lib/buzz/types'

const REFRESH_MS = 5000
const when = (iso: string): string => new Date(iso).toLocaleString()

/** Reads a list now, and again every 5 seconds while any job in it is waiting or running. */
function useJobList<T extends { status: JobSummary['status'] }>(
  read: () => Promise<T[]>,
): { jobs: T[] | null; error: string | null; reload: () => void } {
  const [jobs, setJobs] = useState<T[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [turn, setTurn] = useState(0)
  const anyActive = jobs?.some((j) => isActive(j.status)) ?? false

  useEffect(() => {
    let stopped = false
    read().then(
      (list) => {
        if (stopped) return
        setJobs(list)
        setError(null)
      },
      (err: unknown) => {
        if (!stopped) setError(buzzErrorMessage(err))
      },
    )
    return () => {
      stopped = true
    }
    // `read` is one of two fixed functions of buzzApi.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turn])

  useEffect(() => {
    if (!anyActive) return
    const timer = setInterval(() => setTurn((t) => t + 1), REFRESH_MS)
    return () => clearInterval(timer)
  }, [anyActive])

  return { jobs, error, reload: () => setTurn((t) => t + 1) }
}

function ListMessage({ error, empty }: { error: string | null; empty: string | null }) {
  if (error)
    return (
      <p role="alert" className="p-4 text-sm text-destructive">
        {error}
      </p>
    )
  return empty ? <p className="p-4 text-sm text-muted-foreground">{empty}</p> : null
}

/** The jobs this author started, each with Open and Delete. */
export function MyBuzzJobs() {
  const navigate = useNavigate()
  const { jobs, error, reload } = useJobList(buzzApi.listJobs)
  const [toDelete, setToDelete] = useState<JobSummary | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  const remove = async (job: JobSummary) => {
    setToDelete(null)
    setDeleteError(null)
    try {
      await buzzApi.remove(job.id)
    } catch (err) {
      setDeleteError(buzzErrorMessage(err))
    }
    reload()
  }

  return (
    <>
      <ListMessage
        error={error ?? deleteError}
        empty={
          jobs?.length === 0 ? 'No Buzz drafts yet. Start one from a workflow library’s menu: Draft with Buzz…' : null
        }
      />
      {jobs !== null && jobs.length > 0 && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>File</TableHead>
              <TableHead>Draft name</TableHead>
              <TableHead>Started</TableHead>
              <TableHead>Status</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {jobs.map((job) => (
              <TableRow key={job.id}>
                <TableCell>{job.fileName}</TableCell>
                <TableCell>{job.draftName}</TableCell>
                <TableCell>{when(job.createdAt)}</TableCell>
                <TableCell>{statusLabel(job)}</TableCell>
                <TableCell>
                  <div className="flex justify-end gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => void navigate({ to: '/buzz/$jobId', params: { jobId: job.id } })}
                    >
                      Open
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => setToDelete(job)}>
                      Delete
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      <AlertDialog open={toDelete !== null} onOpenChange={(open) => !open && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{toDelete?.draftName}”</AlertDialogTitle>
            <AlertDialogDescription>Delete this job and its copy of the document?</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => toDelete && void remove(toDelete)}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

/** For an administrator: that each job exists, whose it is and how it stands. Never what is in it. */
export function AllBuzzJobs() {
  const { jobs, error } = useJobList<AdminJob>(buzzApi.listAllJobs)
  return (
    <>
      <ListMessage error={error} empty={jobs?.length === 0 ? 'No jobs.' : null} />
      {jobs !== null && jobs.length > 0 && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Who</TableHead>
              <TableHead>Started</TableHead>
              <TableHead>File</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {jobs.map((job) => (
              <TableRow key={job.id}>
                <TableCell>{job.userName}</TableCell>
                <TableCell>{when(job.createdAt)}</TableCell>
                <TableCell>{job.fileName}</TableCell>
                <TableCell>{statusLabel(job)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </>
  )
}
