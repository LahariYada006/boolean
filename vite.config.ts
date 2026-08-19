import { defineConfig } from 'vitest/config';
import { loadEnv, type PluginOption } from 'vite';
import react from '@vitejs/plugin-react';
import { translateToConditions } from './api/_gemini';

/**
 * `vite dev` does not run Vercel functions, so /api/translate would 404 locally.
 * This serves the same handler during development, reading GEMINI_API_KEY from
 * .env, so the Translate button behaves identically on your laptop and in prod.
 */
function devTranslateApi(key: string, model: string): PluginOption {
  return {
    name: 'dev-translate-api',
    configureServer(server) {
      server.middlewares.use('/api/translate', (req, res) => {
        const chunks: Buffer[] = [];
        req.on('data', (c: Buffer) => chunks.push(c));
        req.on('end', () => {
          void (async () => {
            let text = '';
            try {
              const raw = Buffer.concat(chunks).toString() || '{}';
              text = (JSON.parse(raw) as { text?: string }).text ?? '';
            } catch { /* fall through to the empty-text error */ }
            const out = await translateToConditions(text, key, model || undefined);
            res.setHeader('Content-Type', 'application/json');
            res.statusCode = out.ok ? 200 : out.status;
            res.end(JSON.stringify(out.ok ? { conditions: out.conditions } : { error: out.error }));
          })();
        });
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
    plugins: [react(), devTranslateApi(env['GEMINI_API_KEY'] ?? '', env['GEMINI_MODEL'] ?? '')],
    test: { environment: 'node', include: ['src/**/*.test.ts'] },
  };
});
