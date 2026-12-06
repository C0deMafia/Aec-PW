// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { makeCard } from './fixtures.js';
import { CONFIG, json, byId, visibleH1, key, boot, createCard, click, useWorkspaceHooks } from './appHelpers.js';

describe('app.js pages and tools', () => {
  useWorkspaceHooks();

  describe('pages and navigation', () => {
    it('lists created cards and links back to them', async () => {
      await boot(() => json(200, makeCard()), CONFIG, '/app/cards');
      expect(visibleH1()?.textContent).toBe('Action Cards');
      expect(byId('card-list-slot').textContent).toContain('No Action Cards yet');
      expect(byId('breadcrumb').querySelector('[aria-current="page"]')?.getAttribute('href')).toBe('/app/cards');
      expect(document.querySelector('[data-nav="cards"]')?.getAttribute('aria-current')).toBe('page');
      click('#card-list-slot a');
      expect(location.pathname).toBe('/app');
      expect(document.querySelector('[data-nav="new"]')?.getAttribute('aria-current')).toBe('page');
      expect(byId('breadcrumb').hidden).toBe(true);
      await createCard();
      click('[data-nav="cards"]');
      expect(byId('card-list-slot').querySelectorAll('a.card-row')).toHaveLength(1);
      click('#card-list-slot a.card-row');
      expect(document.activeElement?.id).toBe('card-title');
      expect(document.querySelector('[data-nav="cards"]')?.getAttribute('aria-current')).toBe('page');
    });

    it('handles unknown card ids and routes', async () => {
      await boot(() => json(200, makeCard()), CONFIG, '/app/cards');
      history.pushState(null, '', '/app/cards/missing');
      window.dispatchEvent(new PopStateEvent('popstate'));
      expect(visibleH1()?.textContent).toBe('Action Card not found');
      expect(byId('summary-slot').hidden).toBe(true);
      expect(document.title).toBe('Action Card not found · LifeBridge');

      history.pushState(null, '', '/app/nope');
      window.dispatchEvent(new PopStateEvent('popstate'));
      expect(visibleH1()?.textContent).toBe('Page not found');
      expect(document.activeElement).toBe(visibleH1());
      expect(byId('status').textContent).toBe('Page not found page');
    });

    it('restores cards from sessionStorage on reload', async () => {
      sessionStorage.setItem(
        'lifebridge.cards.v1',
        JSON.stringify([{ id: 'saved', createdAt: Date.now(), card: makeCard({ domain: 'fire' }) }]),
      );
      await boot(() => json(200, makeCard()), CONFIG, '/app/cards/saved');
      expect(byId('card-title').textContent).toBe('Fire');
      expect(byId('recent-list').textContent).toContain('Fire');
    });

    it('keeps cards in memory when the browser blocks sessionStorage', async () => {
      vi.spyOn(window, 'sessionStorage', 'get').mockImplementation(() => {
        throw new DOMException('Storage is disabled', 'SecurityError');
      });
      await boot(() => json(200, makeCard({ domain: 'fire' })));
      await createCard();
      expect(byId('recent-list').textContent).toContain('Fire');
    });

    it('switches country on the emergency page and keeps every country control in sync', async () => {
      await boot(() => json(200, makeCard()), CONFIG, '/app/emergency');
      expect(byId('call-slot').querySelectorAll('a.call-card')).toHaveLength(7);
      expect(byId('sos-link').getAttribute('href')).toBe('tel:112');
      const select = byId<HTMLSelectElement>('emergency-country');
      select.value = 'US';
      select.dispatchEvent(new Event('change'));
      expect(Array.from(byId('call-slot').querySelectorAll('a')).map((a) => a.getAttribute('href'))).toEqual([
        'tel:911',
      ]);
      expect(byId<HTMLSelectElement>('country-select').value).toBe('US');
      expect(byId<HTMLSelectElement>('qs-country').value).toBe('US');
      expect(byId('sos-link').getAttribute('href')).toBe('tel:911');
      expect(byId('sos-link').textContent).toContain('Emergency · 911');
      expect(byId('country-name').textContent).toBe('United States, emergency number 911');
    });

    it('opens quick settings from the brand card and syncs the language', async () => {
      await boot(() => json(200, makeCard()));
      const brand = byId('brand-btn');
      brand.click();
      expect(byId('quick-settings').hidden).toBe(false);
      expect(brand.getAttribute('aria-expanded')).toBe('true');
      const qs = byId<HTMLSelectElement>('qs-language');
      qs.value = 'hi';
      qs.dispatchEvent(new Event('change', { bubbles: true }));
      expect(byId<HTMLSelectElement>('language-select').value).toBe('hi');
      expect(byId('quick-settings').hidden).toBe(false);
      key(qs, 'Escape');
      expect(byId('quick-settings').hidden).toBe(true);
      expect(document.activeElement).toBe(brand);
      brand.click();
      document.body.click();
      expect(byId('quick-settings').hidden).toBe(true);
    });

    it('filters suggestions, samples and recent cards from the sidebar search', async () => {
      await boot(() => json(200, makeCard()));
      await createCard();
      click('[data-nav="new"]');
      const search = byId<HTMLInputElement>('search');
      key(document.body, 'k', { ctrlKey: true });
      expect(document.activeElement).toBe(search);
      key(byId('intake-text'), '/');
      search.value = 'chest';
      search.dispatchEvent(new Event('input'));
      const shown = (id: string) => Array.from(byId(id).children).filter((li) => !(li as HTMLElement).hidden).length;
      expect(shown('sample-list')).toBe(1);
      expect(shown('sample-grid')).toBe(1);
      expect(shown('recent-list')).toBe(0);
      expect(byId('search-empty').hidden).toBe(true);
      search.value = 'road accident';
      search.dispatchEvent(new Event('input'));
      expect(shown('recent-list')).toBe(1);
      search.value = 'zzz';
      search.dispatchEvent(new Event('input'));
      expect(byId('search-empty').hidden).toBe(false);
      key(search, 'Escape');
      expect(search.value).toBe('');
      expect(shown('sample-list')).toBe(3);
      key(search, 'Escape');
    });

    it('collapses Recent and shows overflow on demand', async () => {
      const entries = Array.from({ length: 7 }, (_, n) => ({
        id: `c${String(n)}`,
        createdAt: Date.now(),
        card: makeCard(),
      }));
      sessionStorage.setItem('lifebridge.cards.v1', JSON.stringify(entries));
      await boot(() => json(200, makeCard()));
      const shown = () => Array.from(byId('recent-list').children).filter((li) => !(li as HTMLElement).hidden).length;
      expect(shown()).toBe(5);
      expect(byId('recent-more-label').textContent).toBe('Show 2 more');
      byId('recent-more').click();
      expect(shown()).toBe(7);
      expect(byId('recent-more-label').textContent).toBe('Show less');
      byId('recent-toggle').click();
      expect(byId('recent-body').hidden).toBe(true);
      expect(byId('recent-toggle').getAttribute('aria-expanded')).toBe('false');
      byId('recent-toggle').click();
      expect(byId('recent-body').hidden).toBe(false);
    });

    it('runs the mobile drawer: open, Escape, backdrop, Ctrl+K and navigation close it', async () => {
      await boot(() => json(200, makeCard()));
      const menu = byId('menu-btn');
      const sidebar = byId('sidebar');
      menu.click();
      expect(sidebar.classList.contains('is-open')).toBe(true);
      expect(menu.getAttribute('aria-expanded')).toBe('true');
      expect(sidebar.contains(document.activeElement)).toBe(true);
      key(document.body, 'Escape');
      expect(sidebar.classList.contains('is-open')).toBe(false);
      expect(document.activeElement).toBe(menu);
      menu.click();
      byId('sidebar-backdrop').click();
      expect(byId('sidebar-backdrop').hidden).toBe(true);
      vi.stubGlobal('matchMedia', () => ({ matches: true }));
      key(document.body, 'k', { ctrlKey: true });
      expect(sidebar.classList.contains('is-open')).toBe(true);
      click('[data-nav="samples"]');
      expect(sidebar.classList.contains('is-open')).toBe(false);
      key(document.body, 'Escape');
    });
  });

  describe('card tools', () => {
    it('reads aloud, copies SMS, downloads JSON and prints', async () => {
      const speak = vi.fn();
      const cancel = vi.fn();
      vi.stubGlobal('speechSynthesis', { speak, cancel });
      vi.stubGlobal(
        'SpeechSynthesisUtterance',
        class extends EventTarget {
          lang = '';
          rate = 1;
          constructor(public text: string) {
            super();
          }
        },
      );
      const writeText = vi.fn(() => Promise.resolve());
      Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
      const createObjectURL = vi.fn(() => 'blob:card');
      const revokeObjectURL = vi.fn();
      Object.assign(URL, { createObjectURL, revokeObjectURL });
      const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);

      await boot(() => json(200, makeCard()));
      await createCard();
      const speakBtn = byId('speak-btn');
      expect(speakBtn.hidden).toBe(false);
      speakBtn.click();
      expect(speakBtn.getAttribute('aria-pressed')).toBe('true');
      expect(speakBtn.textContent.trim()).toBe('Read aloud');
      const utterance = speak.mock.calls[0]?.[0] as { text: string; lang: string } & EventTarget;
      expect(utterance.text).toContain('Severity: Critical');
      expect(utterance.lang).toBe('en');
      utterance.dispatchEvent(new Event('end'));
      expect(speakBtn.getAttribute('aria-pressed')).toBe('false');
      speakBtn.click();
      speakBtn.click();
      expect(speakBtn.getAttribute('aria-pressed')).toBe('false');

      byId('copy-btn').click();
      await vi.waitFor(() => {
        expect(byId('status').textContent).toContain('copied');
      });
      expect(writeText).toHaveBeenCalledWith(makeCard().smsText);
      writeText.mockRejectedValueOnce(new Error('blocked'));
      byId('copy-btn').click();
      await vi.waitFor(() => {
        expect(byId('error-text').textContent).toContain('Copy failed');
      });

      vi.useFakeTimers();
      byId('download-btn').click();
      expect(createObjectURL).toHaveBeenCalled();
      vi.advanceTimersByTime(1000);
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:card');
      vi.useRealTimers();

      byId('print-btn').click();
      byId('top-print').click();
      expect(print).toHaveBeenCalledTimes(2);
      window.dispatchEvent(new Event('beforeprint'));
      expect(Array.from(byId('card-doc').querySelectorAll('details')).every((d) => d.open)).toBe(true);
      byId('summary-slot').click();
      Reflect.deleteProperty(URL, 'createObjectURL');
      Reflect.deleteProperty(URL, 'revokeObjectURL');
    });
  });
});
