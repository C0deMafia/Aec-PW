import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import axe from 'axe-core';
import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';

/** The static browser 404 page (served for unknown non-API routes and by Cloudflare's 404-page handling). */
const NOT_FOUND_HTML = readFileSync(resolve(process.cwd(), 'public/404.html'), 'utf8');

/** jsdom cannot compute colours; the 404 page's colour pairs are checked in contrast.test.ts. */
const AXE_OPTIONS: axe.RunOptions = {
  runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] },
  rules: { 'color-contrast': { enabled: false } },
  resultTypes: ['violations'],
};

const { document: doc } = new JSDOM(NOT_FOUND_HTML).window;

describe('404.html', () => {
  it('has zero axe violations', async () => {
    const dom = new JSDOM(NOT_FOUND_HTML, { runScripts: 'outside-only' });
    dom.window.eval(axe.source);
    const results = await (dom.window as unknown as { axe: typeof axe }).axe.run(dom.window.document, AXE_OPTIONS);
    expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
  });

  it('declares language, title, viewport, description and favicon', () => {
    expect(doc.documentElement.lang).toBe('en');
    expect(doc.title).toBe('Page not found — LifeBridge');
    expect(doc.querySelector('meta[name="viewport"]')?.getAttribute('content')).toContain('width=device-width');
    expect(doc.querySelector('meta[name="description"]')?.getAttribute('content')?.length).toBeGreaterThan(50);
    expect(doc.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex');
    expect(doc.querySelector('link[rel="icon"]')?.getAttribute('href')).toBe('/favicon.svg');
  });

  it('has a skip link to main, one h1 and landmarks around all content', () => {
    expect(doc.querySelector('a.skip-link')?.getAttribute('href')).toBe('#main');
    expect(doc.querySelectorAll('main#main')).toHaveLength(1);
    expect(Array.from(doc.querySelectorAll('h1')).map((h) => h.textContent)).toEqual(['Page not found']);
    for (const selector of ['header', 'footer']) {
      expect(doc.querySelector(selector), selector).not.toBeNull();
    }
  });

  it('links to the home page and the workspace with descriptive text', () => {
    const links = Array.from(doc.querySelectorAll('main a')).map((a) => [a.textContent.trim(), a.getAttribute('href')]);
    expect(links).toEqual([
      ['Go to the home page', '/'],
      ['Open the workspace', '/app'],
    ]);
    expect(doc.querySelector('header a')?.getAttribute('href')).toBe('/');
  });

  it('is compatible with a strict CSP and works from any path (no scripts, inline styles or relative URLs)', () => {
    expect(doc.querySelectorAll('script, style, [style]')).toHaveLength(0);
    const handlers = Array.from(doc.querySelectorAll('*')).filter((el) =>
      Array.from(el.attributes).some((attr) => attr.name.startsWith('on')),
    );
    expect(handlers).toHaveLength(0);
    const urls = Array.from(doc.querySelectorAll('link[href], a[href]')).map((el) => el.getAttribute('href') ?? '');
    expect(urls.filter((url) => !url.startsWith('/') && !url.startsWith('#'))).toEqual([]);
  });

  it('loads only the shared and 404 stylesheets, both of which exist', () => {
    const sheets = Array.from(doc.querySelectorAll('link[rel="stylesheet"]')).map((l) => l.getAttribute('href'));
    expect(sheets).toEqual(['/css/base.css', '/css/notFound.css']);
    for (const href of sheets) {
      expect(existsSync(resolve(process.cwd(), `public${String(href)}`))).toBe(true);
    }
  });
});
