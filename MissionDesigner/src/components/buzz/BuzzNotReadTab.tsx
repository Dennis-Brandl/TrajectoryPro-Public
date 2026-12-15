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

import { STAGE_LABELS } from '@/lib/buzz/labels'
import type { JobResult, StageName } from '@/lib/buzz/types'

/** Where a piece Buzz could not read is, and what kind of piece it is. */
function pieceOf(result: JobResult, pieceId: string): { where: string; what: string } {
  for (const section of result.document.sections) {
    const paragraph = section.paragraphs.find((p) => p.id === pieceId)
    if (paragraph) return { where: `Page ${paragraph.page}`, what: 'a paragraph' }
    if (section.id === pieceId) return { where: section.heading || 'A section', what: 'this section' }
  }
  const procedure = result.procedures.find((p) => p.id === pieceId)
  if (procedure) return { where: procedure.name, what: 'this procedure' }
  return { where: 'The document', what: 'a piece' }
}

/** What Buzz left out: figures, tables it set aside, and pieces the model gave no usable answer for. */
export function BuzzNotReadTab({ result }: { result: JobResult }) {
  const { setAside } = result.document
  if (setAside.length === 0 && result.failures.length === 0)
    return <p className="text-sm text-muted-foreground">Buzz read everything it found in this document.</p>
  return (
    <ul className="list-disc space-y-1 pl-5 text-sm">
      {setAside.map((s, i) => (
        <li key={`s${i}`}>
          Page {s.page}: {s.note} ({s.kind})
        </li>
      ))}
      {result.failures.map((f, i) => {
        const { where, what } = pieceOf(result, f.pieceId)
        return (
          <li key={`f${i}`}>
            {where}: {STAGE_LABELS[f.stage as StageName] ?? 'Buzz'} could not read {what} ({f.reason}).
          </li>
        )
      })}
    </ul>
  )
}
