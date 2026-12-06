// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { must } from '../helpers/must.js';
import { RECENT_LIMIT, createSidebar, filterRecent, filterSearchable, toQuery } from '../../public/js/app/sidebar.js';
import { getElements } from '../../public/js/app/elements.js';
import { createCardStore } from '../../public/js/app/store.js';

function items(texts: string[], attribute?: 'data-search'): HTMLElement[] {
  return texts.map((text) => {
    const li = document.createElement('li');
    if (attribute) {
      li.setAttribute(attribute, text);
    } else {
      li.textContent = text;
    }
    return li;
  });
}
const shown = (list: HTMLElement[]) => list.filter((li) => !li.hidden).length;
const APP_HTML = readFileSync(resolve(process.cwd(), 'public/app.html'), 'utf8');
const key = (target: EventTarget, value: string, init: KeyboardEventInit = {}) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { key: value, bubbles: true, cancelable: true, ...init }));

describe('sidebar drawer and shortcuts', () => {
  let listeners: AbortController;
  afterEach(() => {
    listeners.abort();
    vi.unstubAllGlobals();
  });

  function setup() {
    document.body.innerHTML = new DOMParser().parseFromString(APP_HTML, 'text/html').body.innerHTML;
    const els = getElements(document);
    listeners = new AbortController();
    const sidebar = createSidebar({ els, store: createCardStore(null), doc: document, win: window });
    sidebar.bind(listeners.signal);
    return { els, sidebar };
  }

  it.each(['escape', 'backdrop', 'link', 'controller', 'abort'])(
    'restores the background and focus on %s close',
    (close) => {
      const { els, sidebar } = setup();
      const main = must(document.querySelector('main'), 'main');
      const skip = must(document.querySelector('.skip-link'), '.skip-link');
      skip.setAttribute('inert', '');
      els.menuBtn.click();
      expect(main.hasAttribute('inert')).toBe(true);
      expect(els.menuBtn.closest('[inert]')).not.toBeNull();
      expect(els.sidebar.closest('[inert]')).toBeNull();
      expect(els.backdrop.closest('[inert]')).toBeNull();
      expect(document.activeElement).toBe(els.brandBtn);
      const closers: Record<string, () => void> = {
        escape: () => key(els.brandBtn, 'Escape'),
        backdrop: () => {
          els.backdrop.click();
        },
        link: () => els.sidebar.querySelector<HTMLAnchorElement>('a[href]')?.click(),
        controller: () => {
          sidebar.closePanels();
        },
        abort: () => {
          listeners.abort();
        },
      };
      closers[close]?.();
      expect(main.hasAttribute('inert')).toBe(false);
      expect(els.menuBtn.closest('[inert]')).toBeNull();
      expect(skip.hasAttribute('inert')).toBe(true);
      expect(els.backdrop.hidden).toBe(true);
      expect(document.activeElement).toBe(els.menuBtn);
    },
  );

  it('contains Tab, Shift+Tab and programmatic focus while ignoring hidden or disabled controls', () => {
    const { els } = setup();
    const last = document.createElement('button');
    const disabled = document.createElement('button');
    disabled.disabled = true;
    disabled.tabIndex = 0;
    els.sidebar.append(last, disabled);
    els.menuBtn.click();
    key(els.brandBtn, 'Tab', { shiftKey: true });
    expect(document.activeElement).toBe(last);
    key(last, 'Tab');
    expect(document.activeElement).toBe(els.brandBtn);
    expect(key(els.brandBtn, 'Tab')).toBe(true);
    els.text.focus();
    expect(document.activeElement).toBe(els.brandBtn);
    els.sidebar.focus();
    key(els.sidebar, 'Tab');
    expect(document.activeElement).toBe(els.brandBtn);
  });

  it('keeps focus in an empty drawer and handles repeated opening without losing inert state', () => {
    const { els } = setup();
    els.sidebar.replaceChildren();
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    els.menuBtn.click();
    expect(document.activeElement).toBe(els.sidebar);
    key(els.sidebar, 'Tab');
    key(els.sidebar, 'Tab', { shiftKey: true });
    els.text.focus();
    expect(document.activeElement).toBe(els.sidebar);
    key(document.body, 'k', { ctrlKey: true });
    els.backdrop.click();
    expect(document.querySelector('main')?.hasAttribute('inert')).toBe(false);
  });

  it.each([{ ctrlKey: true }, { metaKey: true }])(
    'focuses search using the modifier shortcut %j from an input',
    (modifiers) => {
      const { els } = setup();
      els.text.focus();
      expect(key(els.text, 'K', modifiers)).toBe(false);
      expect(document.activeElement).toBe(els.search);
      expect(els.search.getAttribute('aria-keyshortcuts')).toBe('Control+K Meta+K');
      expect(els.search.parentElement?.querySelector('kbd')?.textContent).toBe('Ctrl/⌘ K');
    },
  );

  it('ignores slash and unmodified or Alt-modified K', () => {
    const { els } = setup();
    els.text.focus();
    key(document.body, '/');
    key(els.text, '/');
    key(document.body, 'k');
    key(document.body, 'k', { ctrlKey: true, altKey: true });
    expect(document.activeElement).toBe(els.text);
  });
});

describe('sidebar search', () => {
  it('normalizes the query', () => {
    expect(toQuery('  Chest PAIN ')).toBe('chest pain');
  });

  it('shows the first Recent items without a query, all of them on demand', () => {
    const recent = items(Array.from({ length: RECENT_LIMIT + 2 }, (_, n) => `Card ${String(n)}`));
    expect(filterRecent(recent, '', { limit: RECENT_LIMIT, showAll: false })).toBe(RECENT_LIMIT + 2);
    expect(shown(recent)).toBe(RECENT_LIMIT);
    filterRecent(recent, '', { limit: RECENT_LIMIT, showAll: true });
    expect(shown(recent)).toBe(RECENT_LIMIT + 2);
  });

  it('matches Recent items by text, including those past the limit', () => {
    const recent = items(['Fire — kitchen', 'Road accident — biker', 'Fire — forest']);
    expect(filterRecent(recent, 'fire', { limit: 1, showAll: false })).toBe(2);
    expect(recent.map((li) => li.hidden)).toEqual([false, true, false]);
    expect(filterRecent(recent, 'zzz', { limit: 1, showAll: false })).toBe(0);
    expect(shown(recent)).toBe(0);
  });

  it('treats an item without text content as not matching a query', () => {
    const blank = { textContent: null, hidden: false } as unknown as HTMLElement;
    expect(filterRecent([blank], 'fire', { limit: 1, showAll: false })).toBe(0);
    expect(blank.hidden).toBe(true);
  });

  it('filters suggestions and samples by their data-search text', () => {
    const cards = items(['Chest pain, 62-year-old father', 'Flood warning'], 'data-search');
    expect(filterSearchable(cards, 'flood')).toBe(1);
    expect(cards.map((li) => li.hidden)).toEqual([true, false]);
    expect(filterSearchable(cards, '')).toBe(2);
    expect(filterSearchable(items(['x']), 'x')).toBe(0); // no data-search attribute: never matches a query
  });
});
