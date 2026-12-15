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

import { useEffect, useRef } from 'react'
import { SECTION_CLASSES } from '@/lib/buzz/buzzMarks'
import type { DraftStep, ExtractedDocument, SectionClass } from '@/lib/buzz/types'

function ParagraphText({ text, step }: { text: string; step: DraftStep | null }) {
  if (!step) return <>{text}</>
  const at = step.sourceQuote ? text.indexOf(step.sourceQuote) : -1
  // A quote Buzz could not find word for word is marked "check wording": show the whole paragraph.
  if (at < 0 || step.marks.includes('check_wording'))
    return <mark className="rounded-sm bg-yellow-300 px-0.5 text-black">{text}</mark>
  return (
    <>
      {text.slice(0, at)}
      <mark className="rounded-sm bg-yellow-300 px-0.5 text-black">{step.sourceQuote}</mark>
      {text.slice(at + step.sourceQuote.length)}
    </>
  )
}

/** The document by section. Each section's class can be changed; the change is kept by the review until "Read again". */
export function BuzzDocumentPane({
  document,
  classes,
  selectedStep,
  onClassChange,
}: {
  document: ExtractedDocument
  /** The class shown for each section: Buzz's, or the author's not yet read again. */
  classes: Record<string, SectionClass | undefined>
  selectedStep: DraftStep | null
  onClassChange: (sectionId: string, value: SectionClass) => void
}) {
  const selected = useRef<HTMLParagraphElement | null>(null)
  useEffect(() => {
    selected.current?.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
  }, [selectedStep?.id])

  return (
    <div className="space-y-5 p-4 text-sm">
      {document.sections.map((section) => (
        <section key={section.id}>
          <div className="mb-1 flex items-center gap-2">
            <h3 className="min-w-0 flex-1 truncate font-semibold">{section.heading || 'No heading'}</h3>
            <select
              aria-label={`Class of ${section.heading || 'section'}`}
              className="h-7 rounded-md border border-input bg-background px-2 text-xs"
              value={classes[section.id] ?? ''}
              onChange={(e) => onClassChange(section.id, e.target.value as SectionClass)}
            >
              {classes[section.id] === undefined && <option value="">Not sorted</option>}
              {SECTION_CLASSES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
          {section.paragraphs.map((p) => {
            const isSelected = selectedStep?.paragraphId === p.id
            return (
              <p key={p.id} ref={isSelected ? selected : undefined} className="mb-2 leading-relaxed text-foreground/90">
                <ParagraphText text={p.text} step={isSelected ? selectedStep : null} />
              </p>
            )
          })}
        </section>
      ))}
    </div>
  )
}
