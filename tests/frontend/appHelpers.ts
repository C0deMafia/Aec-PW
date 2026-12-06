import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, expect, vi } from 'vitest';
import { listCountries } from '../../src/domain/contacts.js';
import { ALLOWED_MIME_TYPES } from '../../src/domain/schema.js';
import { initWorkspace } from '../../public/js/app.js';
import { FakeMediaRecorder, cleanNavigator } from './fakes.js';

const APP_HTML = readFileSync(resolve(process.cwd(), 'public/app.html'), 'utf8');

export const CONFIG = {
  languages: [
    { code: 'en', name: 'English', nativeName: 'English' },
    { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी' },
  ],
  countries: listCountries().filter((c) => c.code === 'IN' || c.code === 'US'),
  aiAvailable: true,
  requestTimeoutMs: 70_000,
  limits: {
    maxTextChars: 10_000,
    maxFiles: 4,
    maxFileBytes: 5 * 1024 * 1024,
    allowedMimeTypes: [...ALLOWED_MIME_TYPES],
  },
};

export type Analyze = (body: Record<string, unknown>, init: RequestInit) => Response | Promise<Response>;

export const json = (status: number, body: unknown, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
export const apiError = (
  status: number,
  code: string,
  extra: Record<string, unknown> = {},
  headers?: Record<string, string>,
) => json(status, { error: { code, message: `${code} message`, requestId: 'req-9', ...extra } }, headers);

/** Looks an element up by id; the unused rest parameter lets `T` be inferred from a type argument only. */
export const byId = <T extends HTMLElement = HTMLElement>(id: string, ..._witness: T[]): T => {
  const el = document.getElementById(id);
  if (!el) {
    throw new Error(`#${id} missing`);
  }
  return el as T;
};
export const visibleH1 = () => Array.from(document.querySelectorAll('h1')).find((h) => !h.closest('[hidden]'));
export const key = (target: EventTarget, k: string, init: KeyboardEventInit = {}) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }));

/** The booted workspace, destroyed after every test so instances never overlap. */
let workspace: ReturnType<typeof initWorkspace> | null = null;

export async function boot(analyze: Analyze, config: unknown = CONFIG, path = '/app') {
  history.replaceState(null, '', path);
  document.body.innerHTML = new DOMParser().parseFromString(APP_HTML, 'text/html').body.innerHTML;
  const analyzeMock = vi.fn(analyze);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      if (url === '/api/config') {
        return config instanceof Response ? config : json(200, config);
      }
      return analyzeMock(JSON.parse(init.body as string) as Record<string, unknown>, init);
    }),
  );
  workspace = initWorkspace(document, window);
  await vi.waitFor(() => {
    expect(byId<HTMLSelectElement>('country-select').options.length === 2 || byId('status').textContent !== '').toBe(
      true,
    );
  });
  return analyzeMock;
}

export function typeText(value: string): void {
  const text = byId<HTMLTextAreaElement>('intake-text');
  text.value = value;
  text.dispatchEvent(new Event('input'));
}

export async function submitText(value: string): Promise<void> {
  typeText(value);
  byId<HTMLFormElement>('intake-form').requestSubmit();
  await vi.waitFor(() => {
    expect(byId('submit-btn').getAttribute('aria-disabled')).toBe('false');
  });
  await vi.waitFor(() => {
    expect(byId('card-region').getAttribute('aria-busy')).toBe('false');
  });
}

/** Submits and waits for the card page. */
export async function createCard(value = 'accident'): Promise<void> {
  await submitText(value);
  await vi.waitFor(() => {
    expect(location.pathname).toMatch(/^\/app\/cards\//);
  });
}

export const click = (selector: string) => document.querySelector<HTMLElement>(selector)?.click();

/** Registers the per-test setup and teardown shared by every workspace test file. */
export function useWorkspaceHooks(): void {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    window.scrollTo = vi.fn() as never;
    sessionStorage.clear();
    FakeMediaRecorder.reset();
  });
  afterEach(() => {
    workspace?.destroy();
    workspace = null;
    vi.unstubAllGlobals();
    cleanNavigator();
  });
}
