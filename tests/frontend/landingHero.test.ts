// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { initLanding } from '../../public/js/landing.js';
import { initHero, initReveal } from '../../public/js/landing/hero.js';
import { DEFAULT_INTERVAL } from '../../public/js/landing/tabs.js';
import { $, fakeWindow, loadLanding, setSlotHeight } from './landingHelpers.js';

describe('initHero', () => {
  beforeEach(loadLanding);

  it('is disabled under reduced motion or without a hero', () => {
    expect(initHero($('[data-hero-slot]'), { reducedMotion: true })).toBeNull();
    expect(initHero(document.createElement('div'))).toBeNull();
  });

  /** A hero over a 788px slot driven by a fake window. */
  function mountHero() {
    const slot = $('[data-hero-slot]');
    const hero = $('.hero');
    setSlotHeight(slot, 788);
    const win = fakeWindow();
    const onCondense = vi.fn();
    const ctrl = initHero(slot, { win: win as unknown as Window & typeof globalThis, onCondense });
    return { slot, hero, win, onCondense, ctrl };
  }

  it('shrinks the hero with scroll, coalescing scroll events into one frame', () => {
    const { slot, hero, win, ctrl } = mountHero();
    expect(hero.style.height).toBe('760px');
    expect(ctrl?.condensed).toBe(false);

    win.scrollY = 100;
    win.listeners.scroll?.();
    win.listeners.scroll?.(); // coalesced into one frame
    expect(win.frames).toHaveLength(1);
    win.flush();
    expect(hero.style.height).toBe('660px');
    expect(slot.style.getPropertyValue('--hero-progress')).toBe('0.202');
  });

  it('swaps to the condensed banner, back again, follows resize and cleans up', () => {
    const { slot, hero, win, onCondense, ctrl } = mountHero();

    win.scrollY = 400;
    win.listeners.scroll?.();
    win.flush();
    expect(ctrl?.condensed).toBe(true);
    expect(slot.classList.contains('is-condensed')).toBe(true);
    expect(onCondense).toHaveBeenLastCalledWith(true);

    win.scrollY = 0;
    ctrl?.update();
    expect(slot.classList.contains('is-condensed')).toBe(false);
    expect(onCondense).toHaveBeenLastCalledWith(false);

    setSlotHeight(slot, 628);
    win.listeners.resize?.();
    expect(hero.style.height).toBe('600px');

    ctrl?.destroy();
    expect(hero.style.height).toBe('');
    expect(win.listeners.scroll).toBeUndefined();
  });

  it('leaves the height alone when layout is unavailable', () => {
    const win = fakeWindow({});
    const ctrl = initHero($('[data-hero-slot]'), { win: win as unknown as Window });
    expect($('.hero').style.height).toBe('');
    expect(ctrl?.condensed).toBe(false);
    ctrl?.destroy();
  });
});

describe('initReveal', () => {
  it('reveals immediately without IntersectionObserver or with reduced motion', () => {
    const a = document.createElement('div');
    const b = document.createElement('div');
    expect(initReveal([a], { win: {} as unknown as Window & typeof globalThis })).toBeNull();
    expect(initReveal([b], { reducedMotion: true })).toBeNull();
    expect(a.classList.contains('is-visible') && b.classList.contains('is-visible')).toBe(true);
  });

  it('reveals each element once it intersects', () => {
    let callback: (entries: { isIntersecting: boolean; target: Element }[]) => void = () => undefined;
    const observe = vi.fn();
    const unobserve = vi.fn();
    class FakeIO {
      constructor(cb: typeof callback) {
        callback = cb;
      }
      observe = observe;
      unobserve = unobserve;
    }
    const el = document.createElement('div');
    const other = document.createElement('div');
    initReveal([el, other], { win: { IntersectionObserver: FakeIO } as unknown as Window & typeof globalThis });
    expect(observe).toHaveBeenCalledTimes(2);
    callback([
      { isIntersecting: false, target: other },
      { isIntersecting: true, target: el },
    ]);
    expect(el.classList.contains('is-visible')).toBe(true);
    expect(other.classList.contains('is-visible')).toBe(false);
    expect(unobserve).toHaveBeenCalledWith(el);
  });
});

describe('initLanding', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    loadLanding();
  });
  afterEach(() => vi.useRealTimers());

  const stubMatchMedia = (reduce: boolean) =>
    vi.fn((query: string) => ({ matches: reduce && query.includes('reduce') })) as unknown as typeof window.matchMedia;

  it('wires tabs, hero, nav links, reveals and canvases', () => {
    const stop = vi.fn();
    const mount = vi.fn(() => stop);
    const slot = $('[data-hero-slot]');
    setSlotHeight(slot, 788);
    const win = Object.assign(fakeWindow(), { matchMedia: stubMatchMedia(false) });
    const page = initLanding(document, win as unknown as Window & typeof globalThis, { mount });

    expect(document.documentElement.classList.contains('js')).toBe(true);
    expect(page.reducedMotion).toBe(false);
    expect(page.tabs?.playing).toBe(true);
    expect(mount.mock.calls.map((call: unknown[]) => (call[1] as { scene: string }).scene)).toEqual([
      'sky',
      'hill',
      'sky',
      'rock',
    ]);
    expect(
      Array.from(document.querySelectorAll('[data-reveal]')).every((el) => el.classList.contains('is-visible')),
    ).toBe(true);

    // Nav icon links select the matching feature tab.
    $('a[data-tab="live"]').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(page.tabs?.key).toBe('live');
    $('[data-nav-root]').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(page.tabs?.key).toBe('live');

    // Condensing highlights the active tab in the nav; expanding restores Overview.
    const current = () => document.querySelector('[data-nav-root] [aria-current="true"]')?.getAttribute('data-nav');
    expect(current()).toBe('overview');
    win.scrollY = 496;
    page.hero?.update();
    expect(current()).toBe('live');
    page.tabs?.show('photos');
    expect(current()).toBe('photos');
    win.scrollY = 0;
    page.hero?.update();
    expect(current()).toBe('overview');

    page.destroy();
    expect(stop).toHaveBeenCalledTimes(4);
  });

  it('respects prefers-reduced-motion via matchMedia', () => {
    const win = Object.assign(fakeWindow(), { matchMedia: stubMatchMedia(true) });
    const page = initLanding(document, win as unknown as Window & typeof globalThis, { mount: () => () => undefined });
    expect(page.reducedMotion).toBe(true);
    expect(page.hero).toBeNull();
    expect(page.tabs?.playing).toBe(false);
    vi.advanceTimersByTime(DEFAULT_INTERVAL * 3);
    expect(page.tabs?.key).toBe('voice');
    page.destroy();
  });

  it('condenses the hero on a page without a nav', () => {
    $('[data-nav-root]').remove();
    setSlotHeight($('[data-hero-slot]'), 788);
    const win = Object.assign(fakeWindow(), { matchMedia: stubMatchMedia(false) });
    const page = initLanding(document, win as unknown as Window & typeof globalThis, { mount: () => () => undefined });
    win.scrollY = 496;
    page.hero?.update();
    expect(page.hero?.condensed).toBe(true);
    page.destroy();
  });

  it('copes with an empty document and no matchMedia', () => {
    document.body.innerHTML = '';
    const page = initLanding(document, {} as unknown as Window & typeof globalThis, { mount: () => () => undefined });
    expect(page.tabs).toBeNull();
    expect(page.hero).toBeNull();
    page.destroy();
  });

  it('auto-initialises on DOMContentLoaded only while the document is still loading', async () => {
    document.body.innerHTML = '';
    document.documentElement.className = '';
    const state = vi.spyOn(document, 'readyState', 'get').mockReturnValue('interactive');
    vi.resetModules();
    await import('../../public/js/landing.js');
    state.mockRestore();
    expect(document.documentElement.classList.contains('js')).toBe(false);
    document.dispatchEvent(new Event('DOMContentLoaded'));
    expect(document.documentElement.classList.contains('js')).toBe(true);
  });
});
