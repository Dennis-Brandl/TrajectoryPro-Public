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
import { useMemo } from 'react'
import type { HeaderBlock } from '@mission/form-schema'
import { sanitizeHtml } from '../sanitize'
import { useFormRenderer } from '../context'
import { alignClass, sizeClasses, useAuthoredColor, useGuardedHtml } from './common'

export function HeaderBlockView({ block }: { block: HeaderBlock }) {
  const { noteIds, tokenLinks = false } = useFormRenderer()
  // See TextBlockView: re-parsing on every keystroke is the default without this.
  const html = useGuardedHtml(
    useMemo(
      () => sanitizeHtml(block.content, { noteIds, keepTokenLinks: tokenLinks }),
      [block.content, noteIds, tokenLinks],
    ),
  )
  const color = useAuthoredColor(block.color)
  return (
    <h2
      className={`tfk-heading ${sizeClasses(block.size, block.sizeAt, 'xl')}${block.fontWeight === 'normal' ? '' : ' tfk-bold'}${alignClass(block.align)}`}
      style={color ? { color } : undefined}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  )
}
