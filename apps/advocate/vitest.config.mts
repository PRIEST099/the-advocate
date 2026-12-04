import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    // Live-site tests need an Atlassian login and are never part of `npm test`.
    exclude: ['node_modules/**', 'test/integration/**'],
    environment: 'node',
    coverage: {
      provider: 'v8',
      include: ['src/core/**/*.ts'],
      // Type-only modules and the barrel carry no executable logic.
      exclude: ['src/core/types.ts', 'src/core/ports.ts', 'src/core/index.ts'],
      reporter: ['text', 'html'],
      thresholds: { lines: 95, statements: 95, functions: 95, branches: 90 },
    },
  },
});
