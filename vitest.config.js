import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['shared/test/**/*.test.js', 'server/test/**/*.test.js', 'client/test/**/*.test.js'],
    environment: 'node',
    testTimeout: 30000,
  },
});
