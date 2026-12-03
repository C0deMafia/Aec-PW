import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    // `cloudflare:node` exists only inside the Workers runtime; tests use a recording stand-in.
    alias: { 'cloudflare:node': fileURLToPath(new URL('./tests/helpers/cloudflareNodeStub.ts', import.meta.url)) },
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    restoreMocks: true,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts', 'public/js/**/*.js'],
      // server.ts only opens a socket and installs signal handlers; type declarations have no runtime code.
      exclude: ['src/server.ts', 'src/types/**'],
      reporter: ['text', 'text-summary', 'lcov'],
      thresholds: { lines: 99, functions: 99, branches: 98, statements: 99 },
    },
  },
});
