import type { AppDeps } from './app.js';
import type { AppConfig } from './config.js';
import type { Logger } from './logger.js';
import { createGeminiAnalyzer, type GeminiAnalyzer } from './services/gemini.js';

/**
 * Wiring shared by both runtime entry points (`server.ts` on Cloud Run,
 * `worker.ts` on Cloudflare Workers), so they differ only in platform options.
 */

/** Gemini analyzer for the configured models, or `undefined` when no API key is set. */
export function createAnalyzer(config: AppConfig, logger?: Logger): GeminiAnalyzer | undefined {
  if (config.geminiApiKey === undefined) {
    return undefined;
  }
  return createGeminiAnalyzer({
    apiKey: config.geminiApiKey,
    model: config.geminiModel,
    fallbackModels: config.geminiFallbackModels,
    liveCheckModel: config.geminiLiveCheckModel,
    logger,
  });
}

/** Application dependencies derived from validated configuration. */
export function appDepsFromConfig(config: AppConfig, logger: Logger): AppDeps {
  const analyzer = createAnalyzer(config, logger);
  if (analyzer === undefined) {
    logger.warn('GEMINI_API_KEY is not set; /api/analyze will return AI_UNAVAILABLE');
  }
  return {
    analyzer,
    logger,
    rateLimitPerMinute: config.rateLimitPerMinute,
    analyzeRateLimitPerMinute: config.analyzeRateLimitPerMinute,
    cacheMaxEntries: config.cacheMaxEntries,
    cacheTtlMs: config.cacheTtlMs,
    geminiTimeoutMs: config.geminiTimeoutMs,
  };
}
