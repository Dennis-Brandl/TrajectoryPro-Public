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
// Final fix wave 2026-12-12: D2 (readable link colour) and D3 ({{token}} links) on the canvas and in Preview.
import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import type { FormDocument } from '@mission/form-schema'
import { FormDocumentCanvas } from '../FormDocumentCanvas'
import { PreviewCanvas } from '../preview/PreviewCanvas'
import { useFormDocumentStore } from '@/stores/formDocumentStore'
import { FORM_LINK_COLOR } from '@/lib/form-document/link-color'

const doc = (): FormDocument => ({
  version: 2,
  sections: [
    {
      id: 'c',
      role: 'content',
      rows: [
        {
          id: 'r1',
          blocks: [
            {
              id: 'a',
              type: 'text',
              content: 'See <a href="https://example.com/sop">SOP</a> or the <a href="{{SopUrl}}">site procedure</a>.',
            },
          ],
        },
      ],
    },
  ],
})

beforeEach(() => {
  useFormDocumentStore.getState().close()
  useFormDocumentStore.getState().openForNode('n', doc())
})

describe('links on the Designer canvas and in Preview', () => {
  it('canvas: links use the readable form link colour', () => {
    render(<FormDocumentCanvas />)
    expect(screen.getByTestId('bp-frame').style.getPropertyValue('--form-color-link')).toBe(FORM_LINK_COLOR)
  })

  it('preview: links use the readable form link colour', () => {
    render(<PreviewCanvas />)
    expect(screen.getByTestId('preview-frame').style.getPropertyValue('--form-color-link')).toBe(FORM_LINK_COLOR)
  })

  it('canvas: a {{token}} link draws as an inert token link', () => {
    render(<FormDocumentCanvas />)
    const a = screen.getByTestId('bp-frame').querySelector('a.tfk-token-link')
    expect(a).not.toBeNull()
    expect(a!.hasAttribute('href')).toBe(false)
    expect(a!.textContent).toBe('site procedure')
  })

  it('preview: a {{token}} link draws as an inert token link; the web link still opens a new tab', () => {
    render(<PreviewCanvas />)
    const frame = screen.getByTestId('preview-frame')
    const token = frame.querySelector('a.tfk-token-link')
    expect(token).not.toBeNull()
    expect(token!.hasAttribute('href')).toBe(false)
    const web = frame.querySelector('a[href="https://example.com/sop"]')
    expect(web!.getAttribute('target')).toBe('_blank')
  })
})
