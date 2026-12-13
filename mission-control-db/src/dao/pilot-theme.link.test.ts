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


import { describe, it, expect } from 'vitest';
import { contrast, mixOklab } from '../lib/color.js';
import {
  linkColor, LINK_TOKEN, resolveTheme, themeCss, effectiveColors, checkContrast, contrastRows, COLOR_LABELS, safeResolve,
  type PilotTheme,
} from './pilot-theme';

describe('linkColor (spec §T.6)', () => {
  it('keeps an accent that already reads as text', () => {
    expect(linkColor('#1d4ed8', '#0b1220', '#ffffff')).toBe('#1d4ed8');
  });

  it('darkens a pale accent on a light panel until 4.5:1', () => {
    const c = linkColor('#60a5fa', '#0b1220', '#ffffff');
    expect(c).not.toBe('#60a5fa');
    expect(contrast(c, '#ffffff')).toBeGreaterThanOrEqual(4.5);
  });

  it('lightens a dark accent on a dark panel', () => {
    const c = linkColor('#1e3a8a', '#e5e7eb', '#0f172a');
    expect(c).not.toBe('#1e3a8a');
    expect(contrast('#1e3a8a', '#0f172a')).toBeLessThan(4.5);
    expect(contrast(c, '#0f172a')).toBeGreaterThanOrEqual(4.5);
  });

  it.each([
    ['#60a5fa', '#0b1220', '#ffffff'],
    ['#1e3a8a', '#e5e7eb', '#0f172a'],
  ])('takes the first tenth-step that passes, not a later one (%s toward %s on %s)', (accent, text, bg) => {
    const mix = (k: number) => (k === 0 ? accent : mixOklab(accent, text, 1 - k / 10));
    let k = 1;
    while (k <= 9 && contrast(mix(k), bg) < 4.5) k++;
    expect(k).toBeLessThanOrEqual(9);
    expect(linkColor(accent, text, bg)).toBe(mix(k));
    expect(contrast(mix(k), bg)).toBeGreaterThanOrEqual(4.5);
    // the step before (k - 1; k - 1 = 0 is the accent itself) does not pass
    expect(contrast(mix(k - 1), bg)).toBeLessThan(4.5);
    // and a later step is a different colour, so taking it would have been caught
    expect(mix(k + 1)).not.toBe(mix(k));
  });

  it('falls back to the text colour when no mix reaches 4.5:1', () => {
    expect(linkColor('#777777', '#808080', '#888888')).toBe('#808080');
  });

  it('is deterministic', () => {
    expect(linkColor('#60a5fa', '#0b1220', '#ffffff')).toBe(linkColor('#60a5fa', '#0b1220', '#ffffff'));
  });
});

describe('link in the theme', () => {
  const pale: PilotTheme = { schema: 1, colors: { light: { brand: '#8fb4ff' }, dark: { brand: '#1e3a8a' } } };

  it('is exposed as an effective colour with a label', () => {
    const eff = effectiveColors(resolveTheme([]), 'light');
    expect(eff.link).toBe(linkColor(eff.accent, eff.text, eff.surfaceRaised));
    expect(COLOR_LABELS.link).toBe('Link text');
    expect(LINK_TOKEN).toBe('--pilot-link');
  });

  it('has a 4.5:1 pair against the raised surface after the accent row', () => {
    const rows = contrastRows(resolveTheme([])).filter((r) => r.mode === 'light').map((r) => `${r.fg}/${r.bg}/${r.min}`);
    const i = rows.indexOf('accent/surfaceRaised/3');
    expect(rows[i + 1]).toBe('link/surfaceRaised/4.5');
  });

  it('link pair passes for every theme that passes today', () => {
    for (const layers of [[], [pale], [{ schema: 1, colors: { light: { accent: '#f5b301' } } } as PilotTheme]]) {
      const t = resolveTheme(layers);
      const today = checkContrast(t).failures.filter((f) => f.fg !== 'link');
      if (today.length > 0) continue;
      expect(checkContrast(t).failures.filter((f) => f.fg === 'link')).toEqual([]);
    }
  });

  it('an empty theme emits no --pilot-link', () => {
    expect(themeCss(resolveTheme([]))).not.toContain('--pilot-link');
  });

  it('a pale accent emits --pilot-link for that mode only', () => {
    const t = resolveTheme([pale]);
    const eff = effectiveColors(t, 'light');
    expect(eff.link).not.toBe(eff.accent);
    const css = themeCss(t);
    const light = css.slice(css.indexOf('data-pilot-mode="light"'), css.indexOf('data-pilot-mode="dark"'));
    expect(light).toContain(`--pilot-link: ${eff.link};`);
  });

  it('a themed colour that leaves link at the default value emits nothing for it', () => {
    const css = themeCss(resolveTheme([{ schema: 1, colors: { light: { border: '#cccccc' } } }]));
    expect(css).not.toContain('--pilot-link');
  });
});

describe('link and the runtime fallback', () => {
  it('a text override that fails reverts the text only; the accent override survives', () => {
    const wc: PilotTheme = { schema: 1, colors: { light: { accent: '#3b82f6', text: '#9ca3af' } } };
    const broken = checkContrast(resolveTheme([wc])).failures;
    expect(broken.some((f) => f.fg === 'text')).toBe(true);
    expect(broken.some((f) => f.fg === 'link')).toBe(true); // the symptom, not the cause
    const t = safeResolve({ schema: 1 }, [wc]);
    expect(t.colors.light.text).toBeNull();
    expect(t.colors.light.accent).toBe('#3b82f6');
    expect(checkContrast(t).failures).toEqual([]);
  });

  it('a theme whose text passes never has a link failure, for a pale accent in both modes', () => {
    const t = resolveTheme([{ schema: 1, colors: { light: { accent: '#fde68a' }, dark: { accent: '#1e3a8a' } } }]);
    expect(checkContrast(t).failures.filter((f) => f.fg === 'link')).toEqual([]);
    for (const mode of ['light', 'dark'] as const) {
      const e = effectiveColors(t, mode);
      expect(contrast(e.link, e.surfaceRaised)).toBeGreaterThanOrEqual(4.5);
      expect(e.link).not.toBe(e.accent);
    }
  });
});

describe('linkColor test vectors (spec §T.6; shared with the Android port)', () => {
  it('light: the first passing tenth step', () => {
    expect(linkColor('#60a5fa', '#0b1220', '#ffffff')).toBe('#4474b2');
  });
  it('dark: the first passing tenth step', () => {
    expect(linkColor('#1e3a8a', '#e5e7eb', '#0f172a')).toBe('#7b90bd');
  });
});
