import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/e2e/**/*.e2e.test.ts'],
    testTimeout: 60_000,
    hookTimeout: 120_000,
    // En secuencia: las mediciones de tiempo no deben competir por CPU.
    fileParallelism: false,
  },
});
