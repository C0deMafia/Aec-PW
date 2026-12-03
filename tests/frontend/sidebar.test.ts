// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { RECENT_LIMIT, filterRecent, filterSearchable, toQuery } from '../../public/js/app/sidebar.js';

function items(texts: string[], attribute?: 'data-search'): HTMLElement[] {
  return texts.map((text) => {
    const li = document.createElement('li');
    if (attribute) li.setAttribute(attribute, text);
    else li.textContent = text;
    return li;
  });
}
const shown = (list: HTMLElement[]) => list.filter((li) => !li.hidden).length;

describe('sidebar search', () => {
  it('normalizes the query', () => {
    expect(toQuery('  Chest PAIN ')).toBe('chest pain');
  });

  it('shows the first Recent items without a query, all of them on demand', () => {
    const recent = items(Array.from({ length: RECENT_LIMIT + 2 }, (_, n) => `Card ${n}`));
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
