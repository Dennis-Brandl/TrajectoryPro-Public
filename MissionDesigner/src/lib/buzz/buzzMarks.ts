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

import type { SectionClass, StepMark } from './types'

/** What each mark on a drafted step says to the author. */
export const STEP_MARK_LABELS: Record<StepMark, string> = {
  check_wording: 'Check wording',
  not_placed: 'Value not placed',
  new_action: 'Action guessed from the verb',
  extract_failed: 'Could not read: write by hand',
}

export const ACTION_MARK_LABELS: Record<'renamed' | 'review_params', string> = {
  renamed: 'Renamed: the name was taken',
  review_params: 'Check the inputs and outputs',
}

export const STRUCTURE_NOT_RESOLVED = 'Buzz could not work out the order of these steps. They are in the order written.'

export const SECTION_CLASSES: { value: SectionClass; label: string }[] = [
  { value: 'procedure', label: 'Procedure' },
  { value: 'equipment', label: 'Equipment' },
  { value: 'rules', label: 'Rules' },
  { value: 'background', label: 'Background' },
]

/** Names are the same action when they differ only in case and outer spaces, as Buzz compares them. */
export const sameName = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase()
