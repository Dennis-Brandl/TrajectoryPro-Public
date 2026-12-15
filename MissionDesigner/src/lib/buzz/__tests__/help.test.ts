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

// @vitest-environment node

// Help section 20 must use the words the Buzz screens use, so an author can find what Help names.

import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { ACTION_MARK_LABELS, SECTION_CLASSES, STEP_MARK_LABELS, STRUCTURE_NOT_RESOLVED } from '../buzzMarks'
import { STAGE_LABELS } from '../labels'

const ROOT = path.resolve(__dirname, '../../../..')
const help = fs.readFileSync(path.join(ROOT, 'HELP.md'), 'utf8').replace(/\r\n/g, '\n')
const HEADING = '## 20. Drafting a Workflow from a Document (Buzz)'

function section(): string {
  const start = help.indexOf(`\n${HEADING}\n`)
  if (start < 0) return ''
  const rest = help.slice(start + HEADING.length + 2)
  const end = rest.search(/\n## /)
  return end < 0 ? rest : rest.slice(0, end)
}

describe('Help section 20, Buzz', () => {
  it('is in the table of contents and comes after section 19', () => {
    expect(help).toContain(
      '20. [Drafting a Workflow from a Document (Buzz)](#20-drafting-a-workflow-from-a-document-buzz)',
    )
    expect(help.indexOf(`\n${HEADING}\n`)).toBeGreaterThan(help.indexOf('\n## 19. File Format Reference\n'))
  })

  it('shows only images that exist', () => {
    const images = [...section().matchAll(/!\[[^\]]*\]\(\/help-images\/([^)]+)\)/g)].map((m) => m[1])
    expect(images.length).toBeGreaterThanOrEqual(4)
    for (const name of images) {
      expect(fs.existsSync(path.join(ROOT, 'public', 'help-images', name)), name).toBe(true)
    }
  })

  it('names every stage, mark and section class as the screens do', () => {
    const text = section()
    const words = [
      ...Object.values(STAGE_LABELS),
      ...Object.values(STEP_MARK_LABELS),
      ...Object.values(ACTION_MARK_LABELS),
      ...SECTION_CLASSES.map((c) => c.label),
      STRUCTURE_NOT_RESOLVED,
    ]
    for (const word of words) expect(text, word).toContain(word)
  })

  it('names the buttons and menu entries an author presses', () => {
    const text = section()
    for (const word of [
      'Draft with Buzz…',
      'Buzz drafts',
      'Create draft',
      'Read again',
      'Run again',
      'Cancel',
      'Rename',
      'Merge into…',
      'Keep',
      'Not read',
      'Open it',
      'All jobs',
      'Test connection',
      'Reset to defaults',
      'Model server URL',
      'Words per question',
    ]) {
      expect(text, word).toContain(word)
    }
  })

  it('states the limits and how long a document is kept', () => {
    const text = section()
    expect(text).toContain('25 MB')
    expect(text).toContain('100 pages')
    expect(text).toMatch(/seven days|7 days/)
  })

  it('is pointed to from Export and Import', () => {
    const start = help.indexOf('\n## 13. Export and Import\n')
    const end = help.indexOf('\n## 14. ')
    expect(help.slice(start, end)).toContain('#20-drafting-a-workflow-from-a-document-buzz')
  })
})
