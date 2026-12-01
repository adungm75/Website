import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';
import { mediapipeWasm } from './build/mediapipe-wasm.ts';

const repoRoot = path.resolve(import.meta.dirname, '..');

export default defineConfig(({ mode }) => {
  // The single .env file lives at the repository root. Only the proxy target is read from it
  // here; nothing from that file is exposed to browser code.
  const env = loadEnv(mode, repoRoot, '');
  const apiTarget = env.API_URL || 'http://localhost:3000';

  return {
    plugins: [react(), tailwindcss(), mediapipeWasm()],
    // The camera worker (US-38) is loaded as a module worker.
    worker: { format: 'es' },
    resolve: {
      alias: { '@': path.resolve(import.meta.dirname, 'src') },
    },
    server: {
      port: 5173,
      strictPort: true,
      // The browser always talks to its own origin; Vite forwards API and socket traffic
      // (Caddy does the same in production), so cookies stay same-site and CORS is not needed.
      proxy: {
        '/api': { target: apiTarget },
        '/socket.io': { target: apiTarget, ws: true },
      },
    },
    test: {
      name: 'client',
      environment: 'jsdom',
      include: ['src/**/*.test.{ts,tsx}'],
      setupFiles: ['./src/test/setup.ts'],
      // Long form-filling tests run past 5 s when the whole suite shares a busy machine.
      testTimeout: 15_000,
    },
  };
});
