import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';

// Dev only: serve /data/<name>.json from public/data when the keeper has written it,
// otherwise from fixtures/sample-<name>.json. Fixtures never reach a production build.
function sampleData(): Plugin {
  return {
    name: 'dowser-sample-data',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const m = req.url?.match(/^\/data\/(state|rounds|proof)\.json/);
        if (!m) return next();
        const real = path.resolve(__dirname, 'public/data', `${m[1]}.json`);
        if (fs.existsSync(real)) return next();
        if (process.env.DOWSER_NO_SAMPLE === m[1] || process.env.DOWSER_NO_SAMPLE === 'all') {
          res.statusCode = 404;
          return res.end('');
        }
        const file = path.resolve(__dirname, 'fixtures', `sample-${m[1]}.json`);
        if (!fs.existsSync(file)) return next();
        let body = JSON.parse(fs.readFileSync(file, 'utf8'));
        // Keep sample times fresh so the dev view is not marked stale.
        if (m[1] === 'state') {
          const shift = Date.now() - 5 * 60e3 - body.generatedAt;
          body.generatedAt += shift;
          body.nextCheckAt += shift;
          for (const c of body.basket) c.enteredAt += shift;
        }
        if (m[1] === 'rounds' && Array.isArray(body) && body.length) {
          const shift = Date.now() - 50 * 60e3 - body[0].at;
          for (const r of body) r.at += shift;
        }
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('X-Dowser-Sample', '1');
        res.end(JSON.stringify(body));
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), sampleData()],
  build: { outDir: 'dist', assetsInlineLimit: 0, rollupOptions: { output: { manualChunks: { viem: ['viem'], react: ['react', 'react-dom'] } } } },
});
