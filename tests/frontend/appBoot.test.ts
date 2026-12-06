// @vitest-environment jsdom
/** app.js starts the workspace by itself when loaded as a module script (separate file: it cannot be torn down). */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it, vi } from 'vitest';

const APP_HTML = readFileSync(resolve(process.cwd(), 'public/app.html'), 'utf8');

it('auto-initialises on DOMContentLoaded only while the document is still loading', async () => {
  history.replaceState(null, '', '/app');
  document.body.innerHTML = new DOMParser().parseFromString(APP_HTML, 'text/html').body.innerHTML;
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(new Response('{}', { status: 503 }))),
  );
  const state = vi.spyOn(document, 'readyState', 'get').mockReturnValue('interactive');
  await import('../../public/js/app.js');
  state.mockRestore();
  const sampleButtons = () => document.querySelectorAll('#sample-list button').length;
  expect(sampleButtons()).toBe(0);
  document.dispatchEvent(new Event('DOMContentLoaded'));
  expect(sampleButtons()).toBe(3);
  await vi.waitFor(() => {
    expect(document.getElementById('status')?.textContent).toContain('Using defaults');
  });
  vi.unstubAllGlobals();
});
