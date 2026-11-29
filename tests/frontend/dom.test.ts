// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { byId, closestOf, elementFactory, queryAll } from '../../public/js/dom.js';
import { errorName, isRecord, list, lookup, percent, str } from '../../public/js/safe.js';

describe('dom helpers', () => {
  it('byId returns typed elements and fails loudly on missing or mistyped ones', () => {
    document.body.innerHTML = '<button id="go">Go</button><p id="note"></p>';
    expect(byId('go', HTMLButtonElement).textContent).toBe('Go');
    expect(() => byId('missing', HTMLElement)).toThrow('#missing is missing');
    expect(() => byId('note', HTMLButtonElement)).toThrow('not a HTMLButtonElement');
  });

  it('closestOf finds the matching ancestor of an event target', () => {
    document.body.innerHTML = '<button data-sample="a"><span id="inner">Try</span></button>';
    const inner = document.getElementById('inner');
    expect(closestOf(inner, '[data-sample]', HTMLButtonElement)?.dataset.sample).toBe('a');
    expect(closestOf(inner, '[data-sample]', HTMLAnchorElement)).toBeNull();
    expect(closestOf(window, 'button', HTMLButtonElement)).toBeNull();
    expect(closestOf(null, 'button', HTMLButtonElement)).toBeNull();
  });

  it('queryAll returns HTML elements only', () => {
    document.body.innerHTML = '<p class="x"></p><svg class="x"></svg><span class="x"></span>';
    expect(queryAll(document, '.x').map((el) => el.tagName)).toEqual(['P', 'SPAN']);
  });

  it('elementFactory sets class, text and attributes and skips empty children', () => {
    const e = elementFactory(document);
    const el = e('a', { class: 'link', text: '<b>hi</b>', href: '/app', title: undefined }, null, false, 0, undefined);
    expect(el.outerHTML).toBe('<a class="link" href="/app">&lt;b&gt;hi&lt;/b&gt;</a>');
    expect(e('p', {}, 'a', e('span', { text: 'b' })).outerHTML).toBe('<p>a<span>b</span></p>');
  });
});

describe('safe readers', () => {
  it('look up own properties only and coerce junk safely', () => {
    expect(lookup({ a: 1 }, 'a')).toBe(1);
    expect(lookup({ a: 1 }, '__proto__')).toBeUndefined();
    expect(lookup({ a: 1 }, 7)).toBeUndefined();
    expect(list(null)).toEqual([]);
    expect(str(undefined)).toBe('');
    expect(str(0)).toBe('0');
    expect(percent(0.666)).toBe(67);
    expect(percent('junk')).toBe(0);
    expect(percent(7)).toBe(100);
    expect(isRecord({})).toBe(true);
    expect(isRecord([])).toBe(false);
    expect(isRecord(null)).toBe(false);
    expect(errorName(new DOMException('x', 'AbortError'))).toBe('AbortError');
    expect(errorName('boom')).toBeUndefined();
  });
});
