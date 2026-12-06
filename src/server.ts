/**
 * Node.js entry point (Google Cloud Run container). Cloudflare Workers use `worker.ts`.
 */
import { createApp } from './app.js';
import { appDepsFromConfig } from './bootstrap.js';
import { loadConfig } from './config.js';
import { createLogger } from './logger.js';

/** Grace period for in-flight requests after SIGTERM before forcing exit. */
const SHUTDOWN_GRACE_MS = 10_000;

const config = loadConfig();
const logger = createLogger({ minSeverity: config.nodeEnv === 'development' ? 'DEBUG' : 'INFO' });
const app = createApp(appDepsFromConfig(config, logger));

const server = app.listen(config.port, () => {
  logger.info('LifeBridge listening', { port: config.port, model: config.geminiModel });
});

/** Cloud Run sends SIGTERM before stopping an instance; finish in-flight requests. */
function shutdown(signal: string): void {
  logger.info('shutting down', { signal });
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), SHUTDOWN_GRACE_MS).unref();
}

process.on('SIGTERM', () => {
  shutdown('SIGTERM');
});
process.on('SIGINT', () => {
  shutdown('SIGINT');
});
