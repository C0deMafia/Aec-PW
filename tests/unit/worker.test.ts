import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RateLimitBinding } from '../../src/edgeRateLimit.js';
import { dispatched } from '../helpers/cloudflareNodeStub.js';

const listen = vi.fn();
vi.mock('../../src/app.js', () => ({ createApp: vi.fn(() => ({ listen })) }));

const { default: worker } = await import('../../src/worker.js');
const { createApp } = await import('../../src/app.js');

const BASE = 'https://lifebridge.example';

/** Minimal Worker environment: an assets fetcher and optional rate-limit bindings. */
function env(limits: { perClient?: boolean; global?: boolean } = {}) {
  const binding = (success: boolean | undefined): RateLimitBinding | undefined =>
    success === undefined ? undefined : { limit: () => Promise.resolve({ success }) };
  const assets = vi.fn((request: Request) => Promise.resolve(new Response(`asset:${new URL(request.url).pathname}`)));
  return {
    assets,
    value: {
      ASSETS: { fetch: assets },
      ANALYZE_PER_CLIENT: binding(limits.perClient),
      ANALYZE_GLOBAL: binding(limits.global),
    },
  };
}

beforeEach(() => {
  dispatched.length = 0;
});

describe('worker.fetch', () => {
  it('answers workspace sub pages with the app.html asset', async () => {
    const { assets, value } = env();
    const res = await worker.fetch(new Request(`${BASE}/app/cards/abc`), value, {});
    expect(await res.text()).toBe('asset:/app');
    expect(assets).toHaveBeenCalledTimes(1);
    expect(dispatched).toHaveLength(0);
  });

  it('short-circuits Action Card requests over the edge limit with a 429', async () => {
    const { value } = env({ perClient: false });
    const res = await worker.fetch(new Request(`${BASE}/api/analyze`, { method: 'POST', body: '{}' }), value, {});
    expect(res.status).toBe(429);
    expect(dispatched).toHaveLength(0);
  });

  it('passes everything else to the Express app, created once on first use', async () => {
    const { value } = env({ perClient: true, global: true });
    await worker.fetch(new Request(`${BASE}/api/config`), value, {});
    await worker.fetch(new Request(`${BASE}/api/analyze`, { method: 'POST', body: '{}' }), value, {});
    expect(dispatched.map((d) => new URL(d.url).pathname)).toEqual(['/api/config', '/api/analyze']);
    expect(createApp).toHaveBeenCalledTimes(1);
    expect(createApp).toHaveBeenCalledWith(
      expect.objectContaining({ publicDir: null, compress: false, behindCloudflare: true }),
    );
    expect(listen).toHaveBeenCalledWith(dispatched[0]?.port);
  });

  it('does not rewrite workspace URLs for non-GET methods', async () => {
    const { assets, value } = env();
    await worker.fetch(new Request(`${BASE}/app/cards`, { method: 'POST', body: '' }), value, {});
    expect(assets).not.toHaveBeenCalled();
    expect(dispatched).toHaveLength(1);
  });
});
