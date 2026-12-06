// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { describeFailure, fetchConfig, postAnalyze } from '../../public/js/app/api.js';
import { DEFAULT_CONFIG, FALLBACK_COUNTRY, parseConfig } from '../../public/js/app/config.js';
import type { AnalyzeFailure } from '../../public/js/types.js';
import { listCountries } from '../../src/domain/contacts.js';
import { makeCard } from './fixtures.js';

const json = (status: number, body: unknown, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });

function stubFetch(respond: (url: string, init: RequestInit) => Response | Promise<Response>) {
  const fetchMock = vi.fn(async (url: string, init: RequestInit = {}) => respond(url, init));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => vi.unstubAllGlobals());

describe('describeFailure', () => {
  it('offers retry at once and the emergency number for transient AI failures', () => {
    for (const code of [
      'AI_TIMEOUT',
      'AI_BAD_OUTPUT',
      'AI_UPSTREAM_ERROR',
      'INTERNAL',
      'NETWORK',
      'TIMEOUT',
    ] as const) {
      const view = describeFailure({ code });
      expect(view.retryAfterMs, code).toBe(0);
      expect(view.showFallback, code).toBe(true);
    }
  });

  it('shows the emergency number without retry when the AI is not configured', () => {
    expect(describeFailure({ code: 'AI_UNAVAILABLE' })).toMatchObject({ retryAfterMs: null, showFallback: true });
  });

  it('waits for Retry-After on rate limits and never shows the fallback for them', () => {
    expect(describeFailure({ code: 'RATE_LIMITED', retryAfterMs: 5000 })).toMatchObject({
      retryAfterMs: 5000,
      showFallback: false,
    });
  });

  it('adds validation details (capped) and the reference id', () => {
    const view = describeFailure({
      code: 'VALIDATION_ERROR',
      details: ['text: too long', 'files.0: bad type'],
      requestId: 'req-1',
    });
    expect(view.message).toBe(
      'Some of the input could not be accepted. Check the text and files, then try again. (text: too long; files.0: bad type) Reference: req-1.',
    );
    expect(view).toMatchObject({ retryAfterMs: null, showFallback: false });
    expect(describeFailure({ code: 'VALIDATION_ERROR', message: 'x'.repeat(500) }).message).toContain(
      `(${'x'.repeat(200)})`,
    );
  });

  it('only shows details for validation errors and treats unknown codes as INTERNAL', () => {
    expect(describeFailure({ code: 'PAYLOAD_TOO_LARGE', message: 'secret' }).message).not.toContain('secret');
    expect(describeFailure({ code: 'constructor' } as unknown as AnalyzeFailure)).toEqual(
      describeFailure({ code: 'INTERNAL' }),
    );
  });
});

describe('postAnalyze', () => {
  const body = { files: [], language: 'en', country: 'IN', liveCheck: false };

  it('posts JSON and resolves with the card', async () => {
    const fetchMock = stubFetch(() => json(200, makeCard()));
    await expect(postAnalyze(body, 1000)).resolves.toEqual({ card: makeCard() });
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('/api/analyze');
    expect(init).toMatchObject({
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    });
    expect(JSON.parse(init?.body as string)).toEqual(body);
  });

  it('reads the error envelope and the Retry-After header (capped at a minute)', async () => {
    stubFetch(() =>
      json(
        429,
        { error: { code: 'RATE_LIMITED', message: 'slow down', details: [1], requestId: 'req-2' } },
        { 'Retry-After': '90' },
      ),
    );
    await expect(postAnalyze(body, 1000)).resolves.toEqual({
      code: 'RATE_LIMITED',
      message: 'slow down',
      details: ['1'],
      requestId: 'req-2',
      retryAfterMs: 60_000,
    });
  });

  it('maps bare HTTP errors by status and defaults the retry wait', async () => {
    stubFetch(() => new Response('<html>too big</html>', { status: 413 }));
    await expect(postAnalyze(body, 1000)).resolves.toMatchObject({ code: 'PAYLOAD_TOO_LARGE', retryAfterMs: 20_000 });
    stubFetch(() => new Response('oops', { status: 502 }));
    await expect(postAnalyze(body, 1000)).resolves.toMatchObject({ code: 'INTERNAL', details: [] });
  });

  it('treats a 200 with an error envelope as a failure', async () => {
    stubFetch(() => json(200, { error: { code: 'AI_BAD_OUTPUT' } }));
    await expect(postAnalyze(body, 1000)).resolves.toMatchObject({ code: 'AI_BAD_OUTPUT' });
  });

  it('reports network errors and timeouts without throwing', async () => {
    stubFetch(() => {
      throw new TypeError('Failed to fetch');
    });
    await expect(postAnalyze(body, 1000)).resolves.toEqual({ code: 'NETWORK' });
    stubFetch(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => {
            reject(new DOMException('aborted', 'AbortError'));
          });
        }),
    );
    await expect(postAnalyze(body, 10)).resolves.toEqual({ code: 'TIMEOUT' });
  });
});

describe('config', () => {
  it('fetches and normalizes GET /api/config', async () => {
    const countries = listCountries();
    stubFetch(() =>
      json(200, { languages: [], countries, aiAvailable: false, requestTimeoutMs: 1234, limits: { maxFiles: 2 } }),
    );
    const config = await fetchConfig();
    expect(config.countries).toEqual(countries);
    expect(config.aiAvailable).toBe(false);
    expect(config.requestTimeoutMs).toBe(1234);
    expect(config.limits).toEqual({ ...DEFAULT_CONFIG.limits, maxFiles: 2 });
  });

  it('rejects when the server answers with an error status', async () => {
    stubFetch(() => new Response('nope', { status: 500 }));
    await expect(fetchConfig()).rejects.toThrow('500');
  });

  it('falls back to safe defaults for missing or invalid fields', () => {
    expect(parseConfig(null)).toEqual(DEFAULT_CONFIG);
    const odd = parseConfig({
      countries: [],
      requestTimeoutMs: -1,
      limits: { maxTextChars: 'x', allowedMimeTypes: ['image/png'] },
    });
    expect(odd.countries).toEqual([FALLBACK_COUNTRY]);
    expect(odd.requestTimeoutMs).toBe(DEFAULT_CONFIG.requestTimeoutMs);
    expect(odd.limits).toEqual({ ...DEFAULT_CONFIG.limits, allowedMimeTypes: ['image/png'] });
  });

  it('keeps 112 as the only built-in number and accepts no file type before the server answers', () => {
    expect(FALLBACK_COUNTRY).toEqual({ code: 'IN', name: 'India', emergency: '112', contacts: [] });
    expect(DEFAULT_CONFIG.limits.allowedMimeTypes).toEqual([]);
  });
});
