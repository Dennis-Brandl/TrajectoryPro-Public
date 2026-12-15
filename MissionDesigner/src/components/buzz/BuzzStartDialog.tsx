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

import { useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
} from '@mission/ui'
import { buzzApi, buzzErrorMessage, MAX_BUZZ_PDF_BYTES, MAX_DRAFT_NAME_LENGTH } from '@/lib/buzz/buzzApi'
import { BuzzIcon } from './BuzzIcon'

interface BuzzStartDialogProps {
  open: boolean
  /** The workflow library the draft will be created in. */
  library: { id: string; name: string }
  onClose: () => void
}

/** What stops this file from being sent, or null when it may be. */
function fileProblem(file: File): string | null {
  if (!file.name.toLowerCase().endsWith('.pdf')) return 'Choose a PDF file.'
  if (file.size > MAX_BUZZ_PDF_BYTES) return 'This file is larger than 25 MB.'
  return null
}

/**
 * Where an author hands a PDF to Buzz: pick the file, name the draft, start.
 * The job then runs on its own page; nothing is created in Designer until the author
 * has reviewed what Buzz found.
 */
export function BuzzStartDialog({ open, library, onClose }: BuzzStartDialogProps) {
  const navigate = useNavigate()
  const [file, setFile] = useState<File | null>(null)
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [starting, setStarting] = useState(false)

  const close = () => {
    setFile(null)
    setName('')
    setError(null)
    onClose()
  }

  const pickFile = (picked: File | undefined) => {
    if (!picked) return
    const problem = fileProblem(picked)
    setError(problem)
    setFile(problem ? null : picked)
    // The file's name is the usual name for the draft, unless the author already gave one.
    if (!problem && name.trim() === '') setName(picked.name.replace(/\.pdf$/i, '').slice(0, MAX_DRAFT_NAME_LENGTH))
  }

  const start = async () => {
    if (!file || name.trim() === '' || starting) return
    setStarting(true)
    setError(null)
    try {
      const jobId = await buzzApi.startJob(file, library.id, name.trim())
      close()
      void navigate({ to: '/buzz/$jobId', params: { jobId } })
    } catch (err) {
      setError(buzzErrorMessage(err))
    } finally {
      setStarting(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(isOpen) => {
        if (!isOpen && !starting) close()
      }}
    >
      <DialogContent>
        <DialogHeader>
          <div className="flex items-center gap-3">
            <BuzzIcon className="h-14 w-14 shrink-0" />
            <div className="space-y-1.5">
              <DialogTitle>Draft with Buzz</DialogTitle>
              <DialogDescription>
                Buzz reads a procedure from a PDF and drafts a workflow from it. You review what it found before
                anything is created.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div>
            <Label htmlFor="buzz-file">PDF document</Label>
            <Input
              id="buzz-file"
              type="file"
              accept=".pdf,application/pdf"
              disabled={starting}
              onChange={(e) => pickFile(e.target.files?.[0])}
              className="mt-1"
            />
            <p className="mt-1 text-xs text-muted-foreground">
              Buzz reads the text of the PDF. Drawings and scanned pages are not read.
            </p>
          </div>
          <div>
            <Label htmlFor="buzz-draft-name">Draft name</Label>
            <Input
              id="buzz-draft-name"
              value={name}
              maxLength={MAX_DRAFT_NAME_LENGTH}
              disabled={starting}
              onChange={(e) => setName(e.target.value)}
              className="mt-1"
            />
          </div>
          <div className="text-sm">
            <span className="text-muted-foreground">Library: </span>
            <span className="font-medium">{library.name}</span>
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={close} disabled={starting}>
            Cancel
          </Button>
          <Button onClick={() => void start()} disabled={!file || name.trim() === '' || starting}>
            {starting ? 'Starting…' : 'Start'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
