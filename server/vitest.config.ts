import { defineProject } from 'vitest/config';

export default defineProject({
  test: {
    name: 'server',
    environment: 'node',
    include: ['src/**/*.test.ts'],
    // Applies the migrations to the dedicated *_test database before any test runs.
    globalSetup: ['./test/global-setup.ts'],
    // API tests share that one database, so test files run one after another.
    fileParallelism: false,
    env: { NODE_ENV: 'test' },
  },
});
