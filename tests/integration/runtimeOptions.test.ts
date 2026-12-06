import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { request as httpRequest, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { GeminiAnalyzer } from '../../src/services/gemini.js';
import { createTestApp, SAMPLE_TEXT } from '../helpers/fixtures.js';

/**
 * Platform options of `createApp()` (compression, static files, Cloudflare
 * client IPs) and the client-disconnect path of POST /api/analyze.
 */

describe('createApp platform options', () => {
  let publicDir: string;
  let emptyDir: string;

  beforeAll(async () => {
    publicDir = await mkdtemp(join(tmpdir(), 'lifebridge-opts-'));
    emptyDir = await mkdtemp(join(tmpdir(), 'lifebridge-empty-'));
    await writeFile(join(publicDir, 'favicon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
    await writeFile(join(publicDir, 'big.txt'), 'x'.repeat(10_000));
  });

  afterAll(async () => {
    await rm(publicDir, { recursive: true, force: true });
    await rm(emptyDir, { recursive: true, force: true });
  });

  it('caches icons for a day', async () => {
    const res = await request(createTestApp({ publicDir })).get('/favicon.svg');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('public, max-age=86400');
  });

  it('compresses responses by default and not when the edge compresses (compress: false)', async () => {
    const gzip = await request(createTestApp({ publicDir })).get('/big.txt').set('Accept-Encoding', 'gzip');
    expect(gzip.headers['content-encoding']).toBe('gzip');
    const plain = await request(createTestApp({ publicDir, compress: false }))
      .get('/big.txt')
      .set('Accept-Encoding', 'gzip');
    expect(plain.headers['content-encoding']).toBeUndefined();
  });

  it('answers /app/* with the 404 envelope when app.html is missing', async () => {
    const res = await request(createTestApp({ publicDir: emptyDir })).get('/app/cards');
    expect(res.status).toBe(404);
  });
});

describe('client IP used for rate limiting', () => {
  const send = (app: ReturnType<typeof createTestApp>, ip: string) =>
    request(app).get('/api/config').set('CF-Connecting-IP', ip);

  it('ignores CF-Connecting-IP unless running behind Cloudflare (it could be forged)', async () => {
    const app = createTestApp({ rateLimitPerMinute: 1 });
    expect((await send(app, '198.51.100.1')).status).toBe(200);
    // Same real client, different forged header: still limited.
    expect((await send(app, '198.51.100.2')).status).toBe(429);
  });

  it('keys on CF-Connecting-IP behind Cloudflare, where the edge sets it', async () => {
    const app = createTestApp({ rateLimitPerMinute: 1, behindCloudflare: true });
    expect((await send(app, '198.51.100.1')).status).toBe(200);
    expect((await send(app, '198.51.100.2')).status).toBe(200);
    expect((await send(app, '198.51.100.1')).status).toBe(429);
  });

  it('falls back to the socket address behind Cloudflare when the header is missing', async () => {
    const app = createTestApp({ rateLimitPerMinute: 1, behindCloudflare: true });
    expect((await request(app).get('/api/config')).status).toBe(200);
    expect((await request(app).get('/api/config')).status).toBe(429);
  });
});

describe('POST /api/analyze when the client disconnects', () => {
  it('aborts the in-flight Gemini call', async () => {
    let resolveSeen: (signal: AbortSignal) => void = () => undefined;
    const seen = new Promise<AbortSignal>((resolve) => {
      resolveSeen = resolve;
    });
    const analyzer: GeminiAnalyzer = {
      model: 'hanging-model',
      structure: (_parts, signal) => {
        resolveSeen(signal);
        return new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
          });
        });
      },
      liveCheck: () => Promise.reject(new Error('not used')),
    };
    const server: Server = createTestApp({ analyzer, geminiTimeoutMs: 60_000 }).listen(0);
    const { port } = server.address() as AddressInfo;

    const req = httpRequest({
      port,
      method: 'POST',
      path: '/api/analyze',
      headers: { 'Content-Type': 'application/json' },
    });
    req.on('error', () => undefined);
    req.end(JSON.stringify({ text: SAMPLE_TEXT }));

    const signal = await seen;
    expect(signal.aborted).toBe(false);
    req.destroy();
    await new Promise<void>((resolve) => {
      signal.addEventListener('abort', () => {
        resolve();
      });
    });
    expect(signal.aborted).toBe(true);
    await new Promise<void>((resolve) =>
      server.close(() => {
        resolve();
      }),
    );
  });
});
