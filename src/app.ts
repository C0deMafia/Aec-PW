import compression from 'compression';
import express, { type Express } from 'express';
import { fileURLToPath } from 'node:url';
import type { ActionCard } from './domain/schema.js';
import type { Logger } from './logger.js';
import { errorHandler, notFound } from './middleware/errorHandler.js';
import { requestId } from './middleware/requestId.js';
import { apiRateLimiter, permissionsPolicy, securityHeaders } from './middleware/security.js';
import { analyzeRouter } from './routes/analyze.js';
import { configRouter } from './routes/meta.js';
import { LruCache } from './services/cache.js';
import type { GeminiAnalyzer } from './services/gemini.js';
import { staticSite } from './staticSite.js';

/** Dependencies injected into the app; tests pass fakes, `server.ts` passes real ones. */
export interface AppDeps {
  analyzer: GeminiAnalyzer | undefined;
  logger: Logger;
  rateLimitPerMinute: number;
  /** Stricter per-IP limit for POST /api/analyze (each call costs Gemini quota). */
  analyzeRateLimitPerMinute: number;
  cacheMaxEntries: number;
  cacheTtlMs: number;
  geminiTimeoutMs: number;
  /** Directory served as static files; `null` when the platform serves them (Cloudflare Static Assets). */
  publicDir?: string | null;
  /** gzip responses in-process; disable where the edge already compresses (Cloudflare). Default true. */
  compress?: boolean;
  /** True only on Cloudflare Workers, where `CF-Connecting-IP` is set by the edge. Default false. */
  behindCloudflare?: boolean;
}

/** Max JSON body: 4 files × 5 MB base64-encoded (~6.7 MB each) plus text. */
const JSON_BODY_LIMIT = '28mb';
const CLIENT_TIMEOUT_HEADROOM_MS = 10_000;

/** Client-side budget: structuring + live check calls plus network headroom. */
function requestTimeoutMs(geminiTimeoutMs: number): number {
  return geminiTimeoutMs * 2 + CLIENT_TIMEOUT_HEADROOM_MS;
}

/** `public/` next to `src/` (tsx) or `dist/` (compiled); resolved lazily so non-file runtimes never touch it. */
const defaultPublicDir = (): string => fileURLToPath(new URL('../public', import.meta.url));

function createApiRouter(deps: AppDeps, cache: LruCache<ActionCard>): express.Router {
  const api = express.Router();
  const behindCloudflare = deps.behindCloudflare ?? false;
  api.use(apiRateLimiter(deps.rateLimitPerMinute, { behindCloudflare }));
  api.post('/analyze', apiRateLimiter(deps.analyzeRateLimitPerMinute, { behindCloudflare }));
  api.use(express.json({ limit: JSON_BODY_LIMIT }));
  api.use(
    configRouter({
      aiAvailable: deps.analyzer !== undefined,
      requestTimeoutMs: requestTimeoutMs(deps.geminiTimeoutMs),
    }),
  );
  api.use(analyzeRouter({ analyzer: deps.analyzer, cache, logger: deps.logger, timeoutMs: deps.geminiTimeoutMs }));
  api.use(notFound);
  return api;
}

/** Express application factory. Pure wiring; no network listeners are opened here. */
export function createApp(deps: AppDeps): Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(requestId);
  app.use(securityHeaders());
  app.use(permissionsPolicy);
  if (deps.compress ?? true) {
    app.use(compression());
  }

  app.get('/healthz', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ status: 'ok' });
  });

  const cache = new LruCache<ActionCard>(deps.cacheMaxEntries, deps.cacheTtlMs);
  app.use('/api', createApiRouter(deps, cache));

  if (deps.publicDir !== null) {
    app.use(staticSite(deps.publicDir ?? defaultPublicDir()));
  }
  app.use(notFound);
  app.use(errorHandler(deps.logger));
  return app;
}
