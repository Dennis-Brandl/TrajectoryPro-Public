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
import { useId, useState } from 'react'
import type { Editor } from '@tiptap/core'
import { Button, Input, Label } from '@mission/ui'

/** Adds https:// to an address typed without a scheme; leaves http(s):, mailto: and {{…}} alone. Empty → null. */
export function normalizeLinkInput(text: string): string | null {
  const t = text.trim()
  if (t === '') return null
  if (t.startsWith('{{') || /^(https?|mailto):/i.test(t)) return t
  return `https://${t}`
}

/** The content editor's Link panel: the address of the link the caret is in (or empty), Apply
 *  and Remove link. Apply on text that is a note link turns it into a web link. */
export function LinkPopover({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  const inLink = editor.isActive('link')
  const [address, setAddress] = useState<string>(inLink ? ((editor.getAttributes('link').href as string) ?? '') : '')
  const fieldId = useId()

  const apply = () => {
    const href = normalizeLinkInput(address)
    if (href === null) return
    editor.chain().focus().extendMarkRange('link').unsetNoteLink().setLink({ href }).run()
    onClose()
  }

  const remove = () => {
    editor.chain().focus().extendMarkRange('link').unsetLink().run()
    onClose()
  }

  return (
    <form
      className="border border-border bg-background rounded-md"
      style={{ display: 'flex', alignItems: 'flex-end', gap: 8, padding: 8, margin: '0 16px 8px' }}
      onSubmit={(e) => {
        e.preventDefault()
        apply()
      }}
    >
      <div className="flex flex-col gap-1.5" style={{ flex: 1 }}>
        <Label htmlFor={fieldId}>Address</Label>
        <Input
          id={fieldId}
          autoFocus
          placeholder="https://"
          value={address}
          onChange={(e) => setAddress(e.target.value)}
        />
      </div>
      <Button type="submit" disabled={normalizeLinkInput(address) === null}>
        Apply
      </Button>
      <Button type="button" variant="outline" disabled={!inLink} onClick={remove}>
        Remove link
      </Button>
    </form>
  )
}
