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
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { contrast, linkColor, FORM_COLORS, FORM_LINK_COLOR } from '../link-color'

describe('linkColor (MISSION_FORMKIT_SPEC §T.6, same rule as mission-control-db)', () => {
  it('keeps an accent that already reaches 4.5:1', () => {
    expect(linkColor('#1d4ed8', '#0b1220', '#ffffff')).toBe('#1d4ed8')
  })
  it('light: the first passing tenth step toward the text colour', () => {
    expect(linkColor('#60a5fa', '#0b1220', '#ffffff')).toBe('#4474b2')
  })
  it('dark: the first passing tenth step toward the text colour', () => {
    expect(linkColor('#1e3a8a', '#e5e7eb', '#0f172a')).toBe('#7b90bd')
  })
  it('falls back to the text colour when no mix passes', () => {
    expect(linkColor('#777777', '#808080', '#888888')).toBe('#808080')
  })
})

describe('the Designer form link colour', () => {
  it('uses the light form tokens the canvas and Preview draw with', () => {
    const tokens = JSON.parse(
      readFileSync(path.resolve('node_modules/@mission/form-tokens/tokens/form.json'), 'utf8'),
    ) as { color: { light: { accent: string; text: string; surface: string } } }
    expect(FORM_COLORS).toEqual({
      accent: tokens.color.light.accent,
      text: tokens.color.light.text,
      surface: tokens.color.light.surface,
    })
  })
  it('reads at 4.5:1 on the form surface', () => {
    expect(FORM_LINK_COLOR).toBe(linkColor(FORM_COLORS.accent, FORM_COLORS.text, FORM_COLORS.surface))
    expect(contrast(FORM_LINK_COLOR, FORM_COLORS.surface)).toBeGreaterThanOrEqual(4.5)
    // The raw accent does not, which is why the Designer sets --form-color-link at all.
    expect(contrast(FORM_COLORS.accent, FORM_COLORS.surface)).toBeLessThan(4.5)
  })
})
