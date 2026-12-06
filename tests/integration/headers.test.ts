import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createTestApp } from '../helpers/fixtures.js';

/**
 * The same security headers are served two ways: by helmet (API responses and
 * static files on Cloud Run) and by `public/_headers` (static files on
 * Cloudflare Workers). These tests keep the two copies from drifting apart.
 */

const HEADERS_FILE = fileURLToPath(new URL('../../public/_headers', import.meta.url));

/** Parses the `/*` block of a Cloudflare `_headers` file into lower-cased header → value. */
function staticHeaders(): Map<string, string> {
  const lines = readFileSync(HEADERS_FILE, 'utf8').split(/\r?\n/);
  const start = lines.indexOf('/*');
  const headers = new Map<string, string>();
  for (const line of lines.slice(start + 1)) {
    if (!line.startsWith('  ')) {
      break;
    }
    const [name, ...value] = line.trim().split(':');
    if (name !== undefined) {
      headers.set(name.toLowerCase(), value.join(':').trim());
    }
  }
  return headers;
}

/** CSP directives as a sorted, whitespace-normalised list, so formatting differences do not matter. */
const directives = (csp: string | undefined): string[] =>
  (csp ?? '')
    .split(';')
    .map((d) => d.trim().replace(/\s+/g, ' '))
    .filter((d) => d.length > 0)
    .sort();

describe('security headers stay in sync between helmet and public/_headers', () => {
  it('declares the same Content-Security-Policy', async () => {
    const res = await request(createTestApp()).get('/healthz');
    expect(directives(staticHeaders().get('content-security-policy'))).toEqual(
      directives(res.headers['content-security-policy']),
    );
  });

  it('declares the same Permissions-Policy', async () => {
    const res = await request(createTestApp()).get('/healthz');
    expect(staticHeaders().get('permissions-policy')).toBe(res.headers['permissions-policy']);
  });

  it.each(['strict-transport-security', 'x-content-type-options', 'referrer-policy'])('declares %s', async (name) => {
    const res = await request(createTestApp()).get('/healthz');
    expect(staticHeaders().get(name)).toBe(res.headers[name]);
  });
});
