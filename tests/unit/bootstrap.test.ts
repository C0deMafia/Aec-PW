import { describe, expect, it } from 'vitest';
import { appDepsFromConfig, createAnalyzer } from '../../src/bootstrap.js';
import { loadConfig } from '../../src/config.js';
import { createLogger, type LogFields } from '../../src/logger.js';

/** Logger that records warnings so tests can assert on them. */
function recordingLogger() {
  const lines: { severity: string; message: string; fields?: LogFields }[] = [];
  return {
    lines,
    logger: createLogger({
      minSeverity: 'DEBUG',
      sink: (line) => lines.push(JSON.parse(line) as { severity: string; message: string }),
    }),
  };
}

describe('createAnalyzer', () => {
  it('returns undefined without an API key', () => {
    expect(createAnalyzer(loadConfig({}))).toBeUndefined();
  });

  it('creates an analyzer for the configured primary model', () => {
    const analyzer = createAnalyzer(loadConfig({ GEMINI_API_KEY: 'test-key', GEMINI_MODEL: 'gemini-test' }));
    expect(analyzer?.model).toBe('gemini-test');
  });
});

describe('appDepsFromConfig', () => {
  it('maps configuration onto app dependencies', () => {
    const config = loadConfig({
      GEMINI_API_KEY: 'test-key',
      RATE_LIMIT_PER_MINUTE: '30',
      RATE_LIMIT_ANALYZE_PER_MINUTE: '4',
      CACHE_MAX_ENTRIES: '7',
      CACHE_TTL_SECONDS: '5',
      GEMINI_TIMEOUT_MS: '9000',
    });
    const { logger, lines } = recordingLogger();
    const deps = appDepsFromConfig(config, logger);
    expect(deps).toMatchObject({
      logger,
      rateLimitPerMinute: 30,
      analyzeRateLimitPerMinute: 4,
      cacheMaxEntries: 7,
      cacheTtlMs: 5000,
      geminiTimeoutMs: 9000,
    });
    expect(deps.analyzer).toBeDefined();
    expect(lines).toHaveLength(0);
  });

  it('warns once when the AI is not configured', () => {
    const { logger, lines } = recordingLogger();
    const deps = appDepsFromConfig(loadConfig({}), logger);
    expect(deps.analyzer).toBeUndefined();
    expect(lines).toEqual([
      expect.objectContaining({
        severity: 'WARNING',
        message: 'GEMINI_API_KEY is not set; /api/analyze will return AI_UNAVAILABLE',
      }),
    ]);
  });
});
