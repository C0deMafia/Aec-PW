import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cacheControlFor, isWorkspacePath } from '../../src/staticSite.js';
import { bodyOf, createTestApp, type ErrorEnvelope } from '../helpers/fixtures.js';

describe('cacheControlFor', () => {
  it.each([
    ['/fonts/Inter-normal.woff2', 'public, max-age=31536000, immutable'],
    ['/favicon.svg', 'public, max-age=86400'],
    ['/js/app.js', 'no-cache'],
    ['/css/base.css', 'no-cache'],
    ['/index.html', 'no-cache'],
  ])('%s → %s', (file, expected) => {
    expect(cacheControlFor(file)).toBe(expected);
  });
});

describe('isWorkspacePath', () => {
  it.each([
    ['GET', '/app/cards', true],
    ['HEAD', '/app/samples', true],
    ['POST', '/app/cards', false],
    ['GET', '/app', false],
    ['GET', '/apple', false],
  ])('%s %s → %s', (method, path, expected) => {
    expect(isWorkspacePath(method, path)).toBe(expected);
  });
});

describe('static website', () => {
  let site: string;
  let bare: string;

  beforeAll(async () => {
    site = await mkdtemp(join(tmpdir(), 'lifebridge-site-'));
    bare = await mkdtemp(join(tmpdir(), 'lifebridge-bare-'));
    await mkdir(join(site, 'fonts'));
    await writeFile(join(site, 'fonts', 'Inter-normal.woff2'), 'font');
    await writeFile(join(site, '404.html'), '<!doctype html><title>Not found</title><h1>Page not found</h1>');
  });

  afterAll(async () => {
    await rm(site, { recursive: true, force: true });
    await rm(bare, { recursive: true, force: true });
  });

  it('serves fonts with a one-year immutable cache', async () => {
    const res = await request(createTestApp({ publicDir: site })).get('/fonts/Inter-normal.woff2');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('public, max-age=31536000, immutable');
  });

  it('shows people a readable 404 page for unknown URLs', async () => {
    const res = await request(createTestApp({ publicDir: site }))
      .get('/nope')
      .set('Accept', 'text/html');
    expect(res.status).toBe(404);
    expect(res.headers['content-type']).toMatch(/text\/html/);
    expect(res.text).toContain('<h1>Page not found</h1>');
  });

  it('keeps the JSON envelope for API clients and non-HTML requests', async () => {
    const app = createTestApp({ publicDir: site });
    const api = await request(app).get('/api/nope').set('Accept', 'text/html');
    expect(api.status).toBe(404);
    expect(bodyOf<ErrorEnvelope>(api).error.code).toBe('NOT_FOUND');
    const json = await request(app).get('/nope').set('Accept', 'application/json');
    expect(json.status).toBe(404);
    expect(bodyOf<ErrorEnvelope>(json).error.code).toBe('NOT_FOUND');
  });

  it('falls back to the JSON 404 when the site has no 404 page', async () => {
    const res = await request(createTestApp({ publicDir: bare }))
      .get('/nope')
      .set('Accept', 'text/html');
    expect(res.status).toBe(404);
    expect(bodyOf<ErrorEnvelope>(res).error.code).toBe('NOT_FOUND');
  });
});
