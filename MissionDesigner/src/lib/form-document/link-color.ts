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

// The readable link colour (MISSION_FORMKIT_SPEC §T.6) for the forms the Designer draws. A port of
// `linkColor` in mission-control-db (src/dao/pilot-theme.ts, colour math in src/lib/color.ts),
// which the Designer does not depend on. Same rule, same rounding, same test vectors.

type Triple = [number, number, number]

function parse(hex: string): Triple {
  return [parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255]
}

const toLinear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const fromLinear = (c: number): number => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)

function toOklab(hex: string): Triple {
  const [r0, g0, b0] = parse(hex)
  const r = toLinear(r0)
  const g = toLinear(g0)
  const b = toLinear(b0)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}

function channel(c: number): string {
  return Math.round(Math.min(1, Math.max(0, fromLinear(c))) * 255)
    .toString(16)
    .padStart(2, '0')
}

function fromOklab(L: number, a: number, b: number): string {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  return (
    '#' +
    channel(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s) +
    channel(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s) +
    channel(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)
  )
}

/** `color-mix(in oklab, a <p*100>%, b)` for #rrggbb colours. */
function mixOklab(a: string, b: string, p: number): string {
  const [aL, aA, aB] = toOklab(a)
  const [bL, bA, bB] = toOklab(b)
  return fromOklab(aL * p + bL * (1 - p), aA * p + bA * (1 - p), aB * p + bB * (1 - p))
}

function luminance(hex: string): number {
  const [r, g, b] = parse(hex)
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b)
}

/** WCAG 2.x contrast ratio, 1–21. */
export function contrast(a: string, b: string): number {
  const la = luminance(a)
  const lb = luminance(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

/** The accent if it reaches 4.5:1 on `bg`; else the accent mixed toward `text` in tenths, the
 *  first step that passes; else `text`. */
export function linkColor(accent: string, text: string, bg: string): string {
  if (contrast(accent, bg) >= 4.5) return accent
  for (let i = 1; i <= 9; i++) {
    const c = mixOklab(accent, text, 1 - i / 10)
    if (contrast(c, bg) >= 4.5) return c
  }
  return text
}

/** The light form tokens (@mission/form-tokens tokens/form.json) the canvas, Preview and the
 *  content editor draw with. A test keeps these equal to the token file. */
export const FORM_COLORS = { accent: '#3b82f6', text: '#0f172a', surface: '#ffffff' } as const

/** `--form-color-link` for every form the Designer draws. */
export const FORM_LINK_COLOR = linkColor(FORM_COLORS.accent, FORM_COLORS.text, FORM_COLORS.surface)
