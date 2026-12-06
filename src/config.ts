import { z } from 'zod';

/** Pinned model versions; aliases such as `gemini-flash-latest` can change behaviour or vanish. */
const DEFAULT_MODEL = 'gemini-3.1-flash-lite';
/** Tried in order when the primary model returns HTTP 429, 500 or 503. */
const DEFAULT_FALLBACK_MODELS: readonly string[] = ['gemini-3.5-flash-lite', 'gemini-2.5-flash'];

/** Google Search grounding is available on the free tier for this model. */
const DEFAULT_LIVE_CHECK_MODEL = 'gemini-2.5-flash';
const LIMITS = {
  port: { min: 1, max: 65_535, fallback: 8080 },
  rateLimit: { min: 1, max: 1000, general: 20, analyze: 6 },
  cacheTtlSeconds: { min: 0, max: 86_400, fallback: 600 },
  cacheEntries: { min: 0, max: 10_000, fallback: 100 },
  timeoutMs: { min: 1000, max: 120_000, fallback: 30_000 },
  millisecondsPerSecond: 1000,
} as const;

const EnvSchema = z.object({
  GEMINI_API_KEY: z.string().trim().optional(),
  GEMINI_MODEL: z.string().trim().min(1).default(DEFAULT_MODEL),
  GEMINI_FALLBACK_MODELS: z.string().trim().default(DEFAULT_FALLBACK_MODELS.join(',')),
  GEMINI_LIVE_CHECK_MODEL: z.string().trim().min(1).default(DEFAULT_LIVE_CHECK_MODEL),
  PORT: z.coerce.number().int().min(LIMITS.port.min).max(LIMITS.port.max).default(LIMITS.port.fallback),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('production'),
  RATE_LIMIT_PER_MINUTE: z.coerce
    .number()
    .int()
    .min(LIMITS.rateLimit.min)
    .max(LIMITS.rateLimit.max)
    .default(LIMITS.rateLimit.general),
  RATE_LIMIT_ANALYZE_PER_MINUTE: z.coerce
    .number()
    .int()
    .min(LIMITS.rateLimit.min)
    .max(LIMITS.rateLimit.max)
    .default(LIMITS.rateLimit.analyze),
  CACHE_TTL_SECONDS: z.coerce
    .number()
    .int()
    .min(LIMITS.cacheTtlSeconds.min)
    .max(LIMITS.cacheTtlSeconds.max)
    .default(LIMITS.cacheTtlSeconds.fallback),
  CACHE_MAX_ENTRIES: z.coerce
    .number()
    .int()
    .min(LIMITS.cacheEntries.min)
    .max(LIMITS.cacheEntries.max)
    .default(LIMITS.cacheEntries.fallback),
  GEMINI_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .min(LIMITS.timeoutMs.min)
    .max(LIMITS.timeoutMs.max)
    .default(LIMITS.timeoutMs.fallback),
});

/** Validated, immutable runtime configuration. */
export interface AppConfig {
  readonly geminiApiKey: string | undefined;
  readonly geminiModel: string;
  readonly geminiFallbackModels: readonly string[];
  readonly geminiLiveCheckModel: string;
  readonly port: number;
  readonly nodeEnv: 'development' | 'production' | 'test';
  readonly rateLimitPerMinute: number;
  readonly analyzeRateLimitPerMinute: number;
  readonly cacheTtlMs: number;
  readonly cacheMaxEntries: number;
  readonly geminiTimeoutMs: number;
}

/**
 * Parses and validates environment variables into an {@link AppConfig}.
 * Throws a descriptive error at startup instead of failing later at runtime.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid configuration: ${issues}`);
  }
  const e = parsed.data;
  return Object.freeze({
    geminiApiKey: e.GEMINI_API_KEY === undefined || e.GEMINI_API_KEY.length === 0 ? undefined : e.GEMINI_API_KEY,
    geminiModel: e.GEMINI_MODEL,
    geminiLiveCheckModel: e.GEMINI_LIVE_CHECK_MODEL,
    geminiFallbackModels: Object.freeze(
      e.GEMINI_FALLBACK_MODELS.split(',')
        .map((m) => m.trim())
        .filter((m) => m.length > 0),
    ),
    port: e.PORT,
    nodeEnv: e.NODE_ENV,
    rateLimitPerMinute: e.RATE_LIMIT_PER_MINUTE,
    analyzeRateLimitPerMinute: e.RATE_LIMIT_ANALYZE_PER_MINUTE,
    cacheTtlMs: e.CACHE_TTL_SECONDS * LIMITS.millisecondsPerSecond,
    cacheMaxEntries: e.CACHE_MAX_ENTRIES,
    geminiTimeoutMs: e.GEMINI_TIMEOUT_MS,
  });
}
