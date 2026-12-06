// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import axe from 'axe-core';
import { JSDOM } from 'jsdom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { must } from '../helpers/must.js';
import { $, loadLanding } from './landingHelpers.js';
import { syncNav } from '../../public/js/landing.js';
import { heroHeight, heroProgress } from '../../public/js/landing/hero.js';
import { DEFAULT_INTERVAL, initTabs } from '../../public/js/landing/tabs.js';
import type { TabsController } from '../../public/js/landing/tabs.js';

const LANDING_HTML = readFileSync(resolve(process.cwd(), 'public/index.html'), 'utf8');
const LANDING_CSS = readFileSync(resolve(process.cwd(), 'public/css/landing.css'), 'utf8');

const AXE_OPTIONS: axe.RunOptions = {
  runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] },
  // jsdom cannot compute colours; text colours are near-black on light surfaces by design.
  rules: { 'color-contrast': { enabled: false } },
  resultTypes: ['violations'],
};

const tabs = (): HTMLButtonElement[] => Array.from(document.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
const selectedKeys = (): (string | undefined)[] =>
  tabs()
    .filter((t) => t.getAttribute('aria-selected') === 'true')
    .map((t) => t.dataset.key);
const visiblePanels = (): string[] =>
  Array.from(document.querySelectorAll<HTMLElement>('[role="tabpanel"]'))
    .filter((p) => !p.hidden)
    .map((p) => p.id);
const activeScene = (): string | undefined =>
  document.querySelector<HTMLElement>('[data-scene-key].is-active')?.dataset.sceneKey;
const key = (target: Element, name: string): boolean =>
  target.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));

describe('landing page markup', () => {
  it('has zero axe violations', async () => {
    const dom = new JSDOM(LANDING_HTML, { runScripts: 'outside-only' });
    dom.window.eval(axe.source);
    const results = await (dom.window as unknown as { axe: typeof axe }).axe.run(dom.window.document, AXE_OPTIONS);
    expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
  });

  it('declares language, metadata, landmarks, one h1 and a skip link', () => {
    const { document: doc } = new JSDOM(LANDING_HTML).window;
    expect(doc.documentElement.lang).toBe('en');
    expect(doc.querySelector('meta[name="description"]')?.getAttribute('content')?.length).toBeGreaterThan(50);
    expect(doc.querySelector('link[rel="icon"]')?.getAttribute('href')).toBe('/favicon.svg');
    expect(doc.querySelectorAll('h1')).toHaveLength(1);
    for (const selector of ['header', 'nav[aria-label="Sections"]', 'main#main', 'footer']) {
      expect(doc.querySelector(selector), selector).not.toBeNull();
    }
    expect(doc.querySelector('a.skip-link')?.getAttribute('href')).toBe('#main');
  });

  it('is compatible with a strict CSP (no inline scripts, styles, handlers or external assets)', () => {
    const { document: doc } = new JSDOM(LANDING_HTML).window;
    expect(doc.querySelectorAll('script:not([src])')).toHaveLength(0);
    expect(doc.querySelectorAll('[style]')).toHaveLength(0);
    expect(doc.querySelectorAll('style')).toHaveLength(0);
    const handlers = Array.from(doc.querySelectorAll('*')).filter((el) =>
      Array.from(el.attributes).some((attr) => attr.name.startsWith('on')),
    );
    expect(handlers).toHaveLength(0);
    const assets = Array.from(doc.querySelectorAll('script[src], link[href], img[src]')).map(
      (el) => el.getAttribute('src') ?? el.getAttribute('href') ?? '',
    );
    expect(assets.every((url) => url.startsWith('/'))).toBe(true);
    expect(doc.querySelector('script[type="module"]')?.getAttribute('src')).toBe('/js/landing.js');
  });

  it('wires every tab to a labelled panel and keeps one tab in the tab order', () => {
    const { document: doc } = new JSDOM(LANDING_HTML).window;
    const tabEls = Array.from(doc.querySelectorAll('[role="tab"]'));
    expect(tabEls.map((t) => t.querySelector('.tab-title')?.textContent)).toEqual([
      'Voice',
      'Photos & PDFs',
      'Verification',
      'Live check',
    ]);
    for (const tab of tabEls) {
      const panel = doc.getElementById(tab.getAttribute('aria-controls') ?? '');
      expect(panel?.getAttribute('role')).toBe('tabpanel');
      expect(panel?.getAttribute('aria-labelledby')).toBe(tab.id);
    }
    expect(doc.querySelectorAll('[role="tab"]:not([tabindex="-1"])')).toHaveLength(1);
    expect(doc.querySelector('[data-autoplay-toggle]')?.getAttribute('aria-label')).toMatch(/automatic tab rotation/);
  });

  it('links calls to action to the workspace and credits nothing it is not', () => {
    const { document: doc } = new JSDOM(LANDING_HTML).window;
    expect(doc.querySelector('.hero-cta')?.getAttribute('href')).toBe('/app');
    expect(doc.querySelector('.topbar-cta')?.textContent.trim()).toBe('Open workspace');
    expect(doc.querySelector('.badge')?.textContent.replace(/\s+/g, ' ').trim()).toBe('Powered by Gemini');
    expect(doc.querySelector('a[href="https://github.com/Dronzer2code/PW-aec"]')).not.toBeNull();
    expect(doc.querySelector('.footer')?.textContent).toMatch(/not a substitute for emergency services/);
    expect(doc.querySelectorAll('.preview[aria-hidden="true"], .feature-visual[aria-hidden="true"]')).toHaveLength(2);
  });

  it('disables motion and the sticky hero under prefers-reduced-motion', () => {
    const block = LANDING_CSS.slice(LANDING_CSS.indexOf('@media (prefers-reduced-motion: reduce)'));
    expect(block).toMatch(/animation: none !important/);
    expect(block).toMatch(/transition: none !important/);
    expect(block).toMatch(/\.hero-frame\s*\{\s*position: static;\s*\}/);
  });
});

describe('pure helpers', () => {
  it('heroHeight shrinks with scroll and clamps to the banner height', () => {
    expect(heroHeight(0, 760, 264)).toBe(760);
    expect(heroHeight(-40, 760, 264)).toBe(760);
    expect(heroHeight(100.4, 760, 264)).toBe(660);
    expect(heroHeight(5000, 760, 264)).toBe(264);
  });

  it('heroProgress maps scroll to [0, 1] and is 0 without a range', () => {
    expect(heroProgress(0, 760, 264)).toBe(0);
    expect(heroProgress(248, 760, 264)).toBe(0.5);
    expect(heroProgress(9999, 760, 264)).toBe(1);
    expect(heroProgress(-10, 760, 264)).toBe(0);
    expect(heroProgress(100, 0, 0)).toBe(0);
    expect(heroProgress(100, Number.NaN, 0)).toBe(0);
  });

  it('syncNav marks exactly one link as current and falls back to Overview', () => {
    loadLanding();
    const nav = $('[data-nav-root]');
    const current = () =>
      Array.from(nav.querySelectorAll('[aria-current="true"]')).map((a) => a.getAttribute('data-nav'));
    syncNav(nav, 'verify');
    expect(current()).toEqual(['verify']);
    syncNav(nav, 'unknown');
    expect(current()).toEqual(['overview']);
    syncNav(nav, undefined);
    expect(current()).toEqual(['overview']);
  });
});

describe('initTabs', () => {
  let controller: TabsController | null = null;
  const root = (): HTMLElement => $('[data-tabs]');

  beforeEach(() => {
    vi.useFakeTimers();
    loadLanding();
  });
  afterEach(() => {
    controller?.destroy();
    controller = null;
    vi.useRealTimers();
  });

  it('returns null when there are no tabs', () => {
    expect(initTabs(document.createElement('div'))).toBeNull();
  });

  it('initialises the first tab, its panel and its scene', () => {
    controller = initTabs(root(), { reducedMotion: true });
    expect(selectedKeys()).toEqual(['voice']);
    expect(visiblePanels()).toEqual(['panel-voice']);
    expect(activeScene()).toBe('voice');
    expect(controller?.key).toBe('voice');
    expect(root().style.getPropertyValue('--tab-interval')).toBe(`${String(DEFAULT_INTERVAL)}ms`);
  });

  it('switches tabs on click and reports the change', () => {
    const onChange = vi.fn();
    controller = initTabs(root(), { reducedMotion: true, onChange });
    tabs()[2]?.click();
    expect(selectedKeys()).toEqual(['verify']);
    expect(visiblePanels()).toEqual(['panel-verify']);
    expect(activeScene()).toBe('verify');
    expect(tabs().map((t) => t.tabIndex)).toEqual([-1, -1, 0, -1]);
    expect(onChange).toHaveBeenLastCalledWith('verify', 2);
  });

  it('supports Arrow, Home and End keys with wrap-around and moves focus', () => {
    controller = initTabs(root(), { reducedMotion: true });
    const [first] = tabs();
    if (!first) {
      throw new Error('no tabs');
    }
    first.focus();
    expect(key(first, 'ArrowLeft')).toBe(false); // default prevented
    expect(selectedKeys()).toEqual(['live']);
    expect(document.activeElement).toBe(tabs()[3]);
    key(must(document.activeElement, 'active element'), 'ArrowRight');
    expect(selectedKeys()).toEqual(['voice']);
    key(must(document.activeElement, 'active element'), 'End');
    expect(selectedKeys()).toEqual(['live']);
    key(must(document.activeElement, 'active element'), 'Home');
    expect(selectedKeys()).toEqual(['voice']);
    expect(key(must(document.activeElement, 'active element'), 'Enter')).toBe(true); // ignored keys are not prevented
    expect(selectedKeys()).toEqual(['voice']);
  });

  it('show() selects by key and ignores unknown keys', () => {
    controller = initTabs(root(), { reducedMotion: true });
    controller?.show('photos');
    expect(controller?.index).toBe(1);
    controller?.show('nope');
    expect(controller?.index).toBe(1);
  });

  it('auto-advances on an interval and restarts the progress bar', () => {
    controller = initTabs(root(), { interval: 1000 });
    expect(controller?.playing).toBe(true);
    expect(root().classList.contains('is-playing')).toBe(true);
    expect(tabs()[0]?.querySelector('.tab-progress')?.classList.contains('is-running')).toBe(true);
    vi.advanceTimersByTime(999);
    expect(selectedKeys()).toEqual(['voice']);
    vi.advanceTimersByTime(1);
    expect(selectedKeys()).toEqual(['photos']);
    vi.advanceTimersByTime(3000);
    expect(selectedKeys()).toEqual(['voice']); // wrapped around
  });

  it('keeps rotating while hovered (only the toggle pauses), and resumes with the remaining time', () => {
    controller = initTabs(root(), { interval: 1000 });
    root().dispatchEvent(new MouseEvent('mouseenter'));
    expect(root().classList.contains('is-held')).toBe(false);
    vi.advanceTimersByTime(600);
    const toggle = $('[data-autoplay-toggle]');
    toggle.click(); // pause at 600 ms
    vi.advanceTimersByTime(5000);
    expect(selectedKeys()).toEqual(['voice']);
    toggle.click(); // resume: 400 ms left, not a fresh 1000 ms
    vi.advanceTimersByTime(399);
    expect(selectedKeys()).toEqual(['voice']);
    vi.advanceTimersByTime(1);
    expect(selectedKeys()).toEqual(['photos']);
    expect(toggle.getAttribute('title')).toBe('Pause automatic tab rotation');
  });

  it('holds while focus is inside, but not for the toggle itself', () => {
    controller = initTabs(root(), { interval: 1000 });
    tabs()[0]?.focus();
    vi.advanceTimersByTime(3000);
    expect(selectedKeys()).toEqual(['voice']);
    // focus moving within the showcase keeps the hold
    tabs()[0]?.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: tabs()[1] ?? null }));
    vi.advanceTimersByTime(3000);
    expect(selectedKeys()).toEqual(['voice']);
    tabs()[0]?.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: document.body }));
    vi.advanceTimersByTime(1000);
    expect(selectedKeys()).toEqual(['photos']);
    $('[data-autoplay-toggle]').dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(root().classList.contains('is-held')).toBe(false);
  });

  it('the toggle pauses and resumes rotation and updates its label', () => {
    controller = initTabs(root(), { interval: 1000 });
    const toggle = $('[data-autoplay-toggle]');
    expect(toggle.getAttribute('aria-label')).toBe('Pause automatic tab rotation');
    toggle.click();
    expect(controller?.playing).toBe(false);
    expect(toggle.getAttribute('aria-label')).toBe('Play automatic tab rotation');
    expect(root().classList.contains('is-playing')).toBe(false);
    vi.advanceTimersByTime(5000);
    expect(selectedKeys()).toEqual(['voice']);
    toggle.click();
    expect(controller?.playing).toBe(true);
    vi.advanceTimersByTime(1000);
    expect(selectedKeys()).toEqual(['photos']);
    controller?.pause();
    controller?.play();
    expect(controller?.playing).toBe(true);
  });

  it('play() while already playing keeps the running timer', () => {
    controller = initTabs(root(), { interval: 1000 });
    vi.advanceTimersByTime(600);
    controller?.play();
    vi.advanceTimersByTime(400);
    expect(selectedKeys()).toEqual(['photos']);
  });

  it('play() overrides a focus hold', () => {
    controller = initTabs(root(), { interval: 1000 });
    tabs()[0]?.focus();
    expect(root().classList.contains('is-held')).toBe(true);
    controller?.play();
    expect(root().classList.contains('is-held')).toBe(false);
    vi.advanceTimersByTime(1000);
    expect(selectedKeys()).toEqual(['photos']);
  });

  it('focus leaving the toggle does not restart the timer', () => {
    controller = initTabs(root(), { interval: 1000 });
    vi.advanceTimersByTime(600);
    const toggle = $('[data-autoplay-toggle]');
    toggle.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    toggle.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: document.body }));
    vi.advanceTimersByTime(400);
    expect(selectedKeys()).toEqual(['photos']);
  });

  it('does not auto-advance under reduced motion until the user presses play', () => {
    controller = initTabs(root(), { interval: 1000, reducedMotion: true });
    expect(controller?.playing).toBe(false);
    expect($('[data-autoplay-toggle]').getAttribute('aria-label')).toBe('Play automatic tab rotation');
    vi.advanceTimersByTime(10_000);
    expect(selectedKeys()).toEqual(['voice']);
  });

  it('destroy() stops the timer and detaches listeners', () => {
    controller = initTabs(root(), { interval: 1000 });
    controller?.destroy();
    vi.advanceTimersByTime(5000);
    tabs()[3]?.click();
    expect(selectedKeys()).toEqual(['voice']);
    controller = null;
  });

  it('tolerates tabs without panels or progress bars', () => {
    const host = document.createElement('div');
    host.innerHTML =
      '<button role="tab" data-key="a" aria-selected="false"></button><button role="tab" data-key="b"></button>';
    const c = initTabs(host, { reducedMotion: true });
    expect(c?.key).toBe('a');
    c?.select(1);
    expect(c?.key).toBe('b');
    c?.destroy();
  });
});
