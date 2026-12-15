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

import type { ReactNode } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { ArrowLeft } from 'lucide-react'
import { Button } from '@mission/ui'
import { HeaderTools } from '@/components/shell/HeaderTools'
import { usePrincipal } from '@/stores/principalStore'
import { BuzzIcon } from './BuzzIcon'

/**
 * The frame of every Buzz page: a way back, the title, and the page's own tools in the header.
 * On a Designer where Buzz is not set up the page says so and shows nothing else.
 */
export function BuzzPageFrame({
  title,
  back = 'designer',
  tools,
  children,
}: {
  title: string
  /** Where Back goes: the editor, or the list of the author's Buzz drafts. */
  back?: 'designer' | 'drafts'
  tools?: ReactNode
  children: ReactNode
}) {
  const navigate = useNavigate()
  const principal = usePrincipal()
  return (
    <div className="h-full w-full flex flex-col bg-side-panel text-foreground">
      <HeaderTools>
        <Button
          variant="ghost"
          size="sm"
          className="shrink-0"
          onClick={() => void navigate({ to: back === 'drafts' ? '/buzz' : '/' })}
        >
          <ArrowLeft className="h-4 w-4 mr-1" />
          {back === 'drafts' ? 'Buzz drafts' : 'Back'}
        </Button>
        <BuzzIcon className="h-6 w-6 shrink-0" alt="" />
        <h1 className="min-w-0 truncate text-sm font-semibold text-foreground">{title}</h1>
        {principal?.buzz && tools}
      </HeaderTools>
      <div className="flex-1 min-h-0 overflow-auto">
        {principal?.buzz ? (
          children
        ) : (
          <p className="p-6 text-sm text-muted-foreground">Buzz is not set up on this Designer.</p>
        )}
      </div>
    </div>
  )
}
