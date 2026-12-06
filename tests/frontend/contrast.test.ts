import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { must } from '../helpers/must.js';

/**
 * WCAG 2.x contrast checks on the design tokens (light theme only): the shared ones in base.css plus
 * the workspace ones in app-shell.css, and the colours the landing and 404 pages use. jsdom cannot
 * compute rendered colours, so the tokens themselves are verified, along with the rule that each
 * token is defined once.
 */
const STYLESHEETS = ['base.css', 'landing.css', 'app-shell.css', 'app-pages.css', 'app-card.css', 'notFound.css'];
const readCss = (name: string): string => readFileSync(resolve(process.cwd(), 'public/css', name), 'utf8');
const BASE_CSS = readCss('base.css');
const SHELL_CSS = readCss('app-shell.css');
const NOT_FOUND_CSS = readCss('notFound.css');
const APP_CSS = ['base.css', 'app-shell.css', 'app-pages.css', 'app-card.css'].map(readCss).join('\n');

function tokens(block: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{3,6})\b/gi)) {
    out[must(m[1], 'token name')] = must(m[2], 'token value').toLowerCase();
  }
  return out;
}

/** The first `:root { ... }` block of a stylesheet ('' when it has none). */
function rootBlock(css: string): string {
  const start = css.indexOf(':root {');
  return start < 0 ? '' : css.slice(start, css.indexOf('}', start));
}
const theme = { ...tokens(rootBlock(BASE_CSS)), ...tokens(rootBlock(SHELL_CSS)) };

function luminance(hex: string): number {
  const full =
    hex.length === 4
      ? `#${hex
          .slice(1)
          .split('')
          .map((c) => c + c)
          .join('')}`
      : hex;
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(full.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two hex colours. */
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const get = (key: string): string => {
  const value = theme[key];
  if (!value) {
    throw new Error(`missing token --${key}`);
  }
  return value;
};

const SURFACES = ['page', 'surface-sunken', 'side', 'surface', 'surface-2'] as const;
const TEXT_PAIRS: [string, string][] = [
  ...(['ink', 'ink-2', 'muted'] as const).flatMap((fg): [string, string][] => SURFACES.map((bg) => [fg, bg])),
  ['on-dark', 'dark'],
  ['on-dark', 'dark-hover'],
  ['ink', 'neutral-bg'],
  ['muted', 'neutral-bg'],
  ['ok-fg', 'ok-bg'],
  ['info-fg', 'info-bg'],
  ['warn-fg', 'warn-bg'],
  ['danger-fg', 'danger-bg'],
  ['neutral-fg', 'neutral-bg'],
  ['danger-fg', 'surface'],
  ['warn-fg', 'surface'],
  ['ok-fg', 'surface'],
  ['info-fg', 'surface'],
  ['ink-2', 'warn-bg'],
  ['muted', 'warn-bg'],
  ['ink', 'danger-bg'],
  ...(['critical', 'high', 'moderate', 'low'] as const).flatMap((s): [string, string][] => [
    [`sev-${s}-fg`, `sev-${s}-bg`],
    [`sev-${s}-fg`, 'surface'],
    [`sev-${s}-fg`, 'surface-2'],
    ['ink', `sev-${s}-bg`],
  ]),
];
/** Input borders and focus indicators (WCAG 1.4.11 non-text contrast). */
const UI_PAIRS: [string, string][] = [
  ['border-input', 'surface'],
  ['border-input', 'side'],
  ['focus', 'surface'],
  ['focus', 'side'],
  ['focus', 'surface-sunken'],
  ['focus', 'page'],
  ['focus', 'surface-2'],
  ['dark', 'surface'],
  ['danger-fg', 'danger-bg'],
];

describe('light theme tokens', () => {
  it.each(TEXT_PAIRS)('%s on %s meets 4.5:1 (text)', (fg, bg) => {
    expect(contrast(get(fg), get(bg))).toBeGreaterThanOrEqual(4.5);
  });

  it.each(UI_PAIRS)('%s against %s meets 3:1 (WCAG 1.4.11 non-text)', (fg, bg) => {
    expect(contrast(get(fg), get(bg))).toBeGreaterThanOrEqual(3);
  });

  it('white call-button text meets 4.5:1', () => {
    expect(contrast('#ffffff', get('call-bg'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast('#ffffff', get('call-hover'))).toBeGreaterThanOrEqual(4.5);
  });

  it('ships no dark theme (light only, matching the landing page)', () => {
    expect(APP_CSS).not.toContain('prefers-color-scheme');
  });
});

describe('landing and 404 page colours', () => {
  it.each([
    ['ink', 'page'],
    ['ink', 'surface'],
    ['ink-2', 'surface'],
    ['muted', 'page'],
    ['muted', 'surface'],
    ['surface', 'ink'], // white text on the dark 404 button
  ])('%s on %s meets 4.5:1 (text)', (fg, bg) => {
    expect(contrast(get(fg), get(bg))).toBeGreaterThanOrEqual(4.5);
  });

  it.each([
    ['focus', 'page'],
    ['focus', 'surface'],
  ])('%s against %s meets 3:1 (focus indicator)', (fg, bg) => {
    expect(contrast(get(fg), get(bg))).toBeGreaterThanOrEqual(3);
  });

  it('404 stylesheet takes every colour from the tokens checked above', () => {
    expect(NOT_FOUND_CSS).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i);
    const used = [...NOT_FOUND_CSS.matchAll(/(?:^|[\s;{])(?:color|background):\s*var\(--([\w-]+)\)/g)].map((m) => m[1]);
    expect(new Set(used)).toEqual(new Set(['ink', 'muted', 'surface', 'surface-2']));
  });
});

describe('design tokens are defined once', () => {
  /** Names of the custom properties declared in the top-level `:root` block of each stylesheet. */
  const declaredIn = STYLESHEETS.map((file) => ({
    file,
    names: [...rootBlock(readCss(file)).matchAll(/(--[\w-]+)\s*:/g)].map((m) => must(m[1], 'token name')),
  }));

  it('no token is declared by two stylesheets', () => {
    const owners = new Map<string, string[]>();
    for (const { file, names } of declaredIn) {
      for (const name of names) {
        owners.set(name, [...(owners.get(name) ?? []), file]);
      }
    }
    const shared = [...owners]
      .filter(([, files]) => files.length > 1)
      .map(([name, files]) => `${name}: ${files.join(', ')}`);
    expect(shared).toEqual([]);
  });

  it('base.css owns the tokens every page uses', () => {
    expect(declaredIn[0]?.names).toEqual(
      expect.arrayContaining(['--page', '--surface', '--surface-2', '--line', '--ease', '--focus']),
    );
  });

  it('every var() without a fallback resolves to a declared custom property', () => {
    const css = STYLESHEETS.map(readCss).join('\n');
    const declared = new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
    const missing = [...css.matchAll(/var\((--[\w-]+)\)/g)].map((m) => m[1]).filter((name) => !declared.has(name));
    expect(missing).toEqual([]);
    expect(css).not.toContain('--ease-out');
  });
});

describe('contrast()', () => {
  it('matches known reference ratios', () => {
    expect(contrast('#000', '#fff')).toBeCloseTo(21, 5);
    expect(contrast('#777777', '#ffffff')).toBeCloseTo(4.48, 2);
  });
});
