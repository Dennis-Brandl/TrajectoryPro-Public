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

import { useNavigate } from '@tanstack/react-router'
import { Button } from '@mission/ui'
import { BuzzIcon } from './BuzzIcon'

/** Opens the list of the author's Buzz jobs. Rendered only where Buzz is set up. */
export function BuzzDraftsButton() {
  const navigate = useNavigate()
  return (
    <Button
      variant="outline"
      size="sm"
      aria-label="Buzz drafts"
      title="Buzz drafts"
      className="has-[>img]:px-1"
      onClick={() => void navigate({ to: '/buzz' })}
    >
      <BuzzIcon className="h-7 w-7" alt="" />
    </Button>
  )
}
