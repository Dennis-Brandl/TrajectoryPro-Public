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
// Sections and rows, shared by the form (FormDocumentView) and the note popup (NoteDialog).
import type { BreakpointKey, Row, Section } from '@mission/form-schema'
import { resolveSectionRows } from '@mission/form-schema'
import { blockLayoutClasses, blockLayoutStyle } from './blockClasses'
import { useFormRenderer } from './context'
import { renderBlock } from './blocks/index'

export function SectionView({
  section,
  bp,
  onTimerSettle,
}: {
  section: Section
  bp: BreakpointKey
  onTimerSettle: (fieldName: string) => void
}) {
  const rows = resolveSectionRows(section, bp)
  return (
    <section className="tfk-section" data-section-id={section.id} data-section-role={section.role}>
      {rows.map((row) => (
        <RowView key={row.id} row={row} onTimerSettle={onTimerSettle} />
      ))}
    </section>
  )
}

export function RowView({ row, onTimerSettle }: { row: Row; onTimerSettle: (fieldName: string) => void }) {
  const { mode } = useFormRenderer()
  return (
    <div className={`tfk-row tfk-gap-${row.gap ?? 'md'}`} data-row-id={row.id}>
      {row.blocks.map((block) => (
        <div
          key={block.id}
          className={blockLayoutClasses(block.layout)}
          style={blockLayoutStyle(block.layout)}
          data-min-height={block.layout?.minHeight !== undefined ? '' : undefined}
          data-max-width={block.layout?.maxWidth !== undefined ? '' : undefined}
          data-block-id={block.id}
          data-block-type={block.type}
          inert={mode === 'edit' ? true : undefined}
        >
          {renderBlock(block, onTimerSettle)}
        </div>
      ))}
    </div>
  )
}
