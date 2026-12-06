import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createTestApp } from '../helpers/fixtures.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe('security headers', () => {
  it('sets a strict CSP and hardening headers on every response', async () => {
    const res = await request(createTestApp()).get('/healthz');
    const csp = String(res.headers['content-security-policy']);
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toContain('unsafe-inline');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(res.headers['strict-transport-security']).toContain('max-age=63072000');
    expect(res.headers['permissions-policy']).toBe(
      'camera=(), microphone=(self), geolocation=(self), payment=(), usb=()',
    );
  });

  it('applies the headers to API errors too', async () => {
    const res = await request(createTestApp()).get('/api/nope');
    expect(res.headers['content-security-policy']).toContain("default-src 'self'");
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('echoes a well-formed X-Request-Id', async () => {
    const res = await request(createTestApp()).get('/healthz').set('X-Request-Id', 'trace-abc-12345');
    expect(res.headers['x-request-id']).toBe('trace-abc-12345');
  });

  it('replaces a malformed X-Request-Id with a fresh UUID', async () => {
    const res = await request(createTestApp()).get('/healthz').set('X-Request-Id', 'bad id <script>');
    expect(res.headers['x-request-id']).toMatch(UUID_RE);
  });

  it('assigns a request id when none is sent', async () => {
    const res = await request(createTestApp()).get('/healthz');
    expect(res.headers['x-request-id']).toMatch(UUID_RE);
  });

  it('compresses large JSON responses', async () => {
    const res = await request(createTestApp()).get('/api/config').set('Accept-Encoding', 'gzip');
    expect(res.headers['content-encoding']).toBe('gzip');
  });
});
