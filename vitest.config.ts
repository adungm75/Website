import { defineConfig } from 'vitest/config';

// One Vitest run for the whole monorepo; each workspace keeps its own project config.
// `npx vitest run <path>` from the repository root picks the right project automatically.
export default defineConfig({
  test: {
    projects: ['packages/*', 'server', 'client'],
    coverage: {
      provider: 'v8',
      reporter: ['text-summary', 'html'],
      include: ['packages/*/src/**', 'server/src/**', 'client/src/**'],
      exclude: ['**/*.test.{ts,tsx}', 'server/src/generated/**', 'client/src/components/ui/**'],
    },
  },
});
