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
import { Smartphone, Tablet, Monitor } from 'lucide-react'
import type { BreakpointKey } from '@mission/form-schema'
import { useFormDocumentStore } from '@/stores/formDocumentStore'

/** Cosmetic editing-frame widths (px). Container-query resolution keys off these.
 *  `base` must stay >= 1024 so the renderer's container query still resolves the desktop tier. */
export const BREAKPOINT_FRAME_WIDTH: Record<BreakpointKey, number> = { base: 1152, tablet: 768, phone: 390 }

/** A note popup is at most 32rem wide (the renderer's .tfk-note); on a phone it is the screen's width. */
export const NOTE_POPUP_WIDTH = 512

/** The frame width for the tab being edited: the screen's width, or the note popup's on it. */
export function frameWidth(bp: BreakpointKey, inNote: boolean): number {
  return inNote ? Math.min(BREAKPOINT_FRAME_WIDTH[bp], NOTE_POPUP_WIDTH) : BREAKPOINT_FRAME_WIDTH[bp]
}

/** The name of each screen type, as the tabs and the Inspector say it. */
export const SCREEN_NAME: Record<BreakpointKey, string> = { base: 'Desktop', tablet: 'Tablet', phone: 'Phone' }

const TABS: { key: BreakpointKey; label: string; Icon: typeof Smartphone }[] = [
  { key: 'base', label: SCREEN_NAME.base, Icon: Monitor },
  { key: 'tablet', label: SCREEN_NAME.tablet, Icon: Tablet },
  { key: 'phone', label: SCREEN_NAME.phone, Icon: Smartphone },
]

export function BreakpointTabs() {
  const active = useFormDocumentStore((s) => s.activeBreakpoint)
  const setActive = useFormDocumentStore((s) => s.setActiveBreakpoint)
  const inNote = useFormDocumentStore((s) => s.activeNoteId !== null)
  return (
    <>
      <div className="flex items-stretch border-b border-border bg-background shrink-0">
        {TABS.map(({ key, label, Icon }) => {
          const isActive = active === key
          return (
            <button
              key={key}
              type="button"
              onClick={() => setActive(key)}
              aria-pressed={isActive}
              className={isActive ? 'text-link' : 'text-muted-foreground'}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                height: 36,
                padding: '0 16px',
                border: 'none',
                borderBottom: isActive ? '2px solid var(--brand-accent)' : '2px solid transparent',
                background: 'transparent',
                fontSize: 13,
                fontWeight: isActive ? 600 : 400,
                cursor: 'pointer',
                flexShrink: 0,
              }}
            >
              <Icon size={14} />
              {label}
            </button>
          )
        })}
      </div>
      {inNote && (
        // The renderer's popup is at most 32rem wide, so its body is always under the 600px phone
        // threshold (NoteDialog noteBreakpoint): phone rows, else tablet, else the note's own.
        <p
          className="text-muted-foreground border-b border-border bg-background shrink-0"
          style={{ fontSize: 12, padding: '4px 16px' }}
        >
          A note opens at popup width. On every device it uses the Phone arrangement when one exists.
        </p>
      )}
    </>
  )
}
