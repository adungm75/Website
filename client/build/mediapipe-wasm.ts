import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { Plugin } from 'vite';

/** The ES module build of MediaPipe's runtime, which the camera worker imports (US-38). */
const FILES = ['vision_wasm_module_internal.js', 'vision_wasm_module_internal.wasm'];
const URL_BASE = '/models/wasm';

/**
 * Serves MediaPipe's Wasm runtime from this site, at `/models/wasm/`, next to the model files in
 * `public/models/` (US-38 criterion 4: no CDN while the page runs). The 15 MB files are taken
 * from the installed package, so they stay in step with its version and out of the repository.
 */
export function mediapipeWasm(): Plugin {
  const require = createRequire(import.meta.url);
  const dir = path.dirname(require.resolve(`@mediapipe/tasks-vision/${FILES[0]}`));
  const typeOf = (name: string) =>
    name.endsWith('.wasm') ? 'application/wasm' : 'text/javascript';

  return {
    name: 'mediapipe-wasm',
    configureServer(server) {
      server.middlewares.use(URL_BASE, (req, res, next) => {
        const name = (req.url ?? '').split('?')[0]!.replace(/^\//, '');
        if (!FILES.includes(name)) return next();
        res.setHeader('Content-Type', typeOf(name));
        fs.createReadStream(path.join(dir, name)).pipe(res);
      });
    },
    generateBundle() {
      for (const name of FILES) {
        this.emitFile({
          type: 'asset',
          fileName: `${URL_BASE.slice(1)}/${name}`,
          source: fs.readFileSync(path.join(dir, name)),
        });
      }
    },
  };
}
