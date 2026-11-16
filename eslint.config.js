import js from '@eslint/js';
import eslintConfigPrettier from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import { defineConfig, globalIgnores } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default defineConfig(
  globalIgnores([
    '**/node_modules/**',
    '**/dist/**',
    '**/coverage/**',
    '.tools/**',
    'server/src/generated/**',
    'e2e/test-results/**',
    'e2e/playwright-report/**',
    'client/public/**',
  ]),

  js.configs.recommended,
  tseslint.configs.recommended,

  // Type-aware rules that catch forgotten awaits in request handlers and event callbacks.
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': 'error',
      '@typescript-eslint/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
    },
  },

  // Node.js code: server, shared package, end-to-end tests, tooling.
  {
    files: ['server/**', 'packages/**', 'e2e/**', 'load/**', '*.{js,ts}', 'client/vite.config.ts'],
    languageOptions: { globals: globals.node },
  },

  // Browser code.
  {
    files: ['client/src/**/*.{ts,tsx}'],
    extends: [reactHooks.configs.flat.recommended, reactRefresh.configs.vite],
    languageOptions: { globals: globals.browser },
  },
  {
    // shadcn/ui files export variants next to components by design.
    files: ['client/src/components/ui/**'],
    rules: { 'react-refresh/only-export-components': 'off' },
  },

  eslintConfigPrettier,
);
