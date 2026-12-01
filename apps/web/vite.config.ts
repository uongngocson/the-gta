import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { copyFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
// @ts-expect-error — module JS thuần của build
import { createAtlasHandler, createModelsHandler } from './build/atlasServer.mjs';

// @ts-expect-error — read-only Node map service
import { navigationAssets } from './build/navigationServer.mjs';

const REPO = path.resolve(__dirname, '../..');
/** model thật sự được game nạp — bản build chỉ chép các file này (không chép 1,1 GB thư viện) */
const SHIPPED_MODELS = ['humans-100/male-adult-10.glb', 'vehicles-200/sim-sim-models-pack1-id-honda-vario.glb'];

function worldAssets(env: Record<string, string>): Plugin {
  const atlasDir = env.ATLAS_DIR, mapDir = env.ATLAS_MAP_DIR, roadsDir = env.ATLAS_ROADS_DIR, modelsDir = path.resolve(REPO, env.MODELS_DIR ?? 'models');
  return {
    name: 'vn-world-assets',
    configureServer(server) {
      if (atlasDir && existsSync(atlasDir)) server.middlewares.use('/atlas', createAtlasHandler(atlasDir, mapDir, roadsDir));
      else server.config.logger.warn(`[atlas] ATLAS_DIR không tồn tại (${atlasDir ?? 'chưa đặt'}) — xem .env.example`);
      server.middlewares.use('/models', createModelsHandler(modelsDir));
    },
    configurePreviewServer(server) {
      if (atlasDir && existsSync(atlasDir)) server.middlewares.use('/atlas', createAtlasHandler(atlasDir, mapDir, roadsDir));
    },
    async writeBundle(options) {
      const out = options.dir ?? path.resolve(__dirname, 'dist');
      for (const m of SHIPPED_MODELS) {
        const dst = path.join(out, 'models', m);
        await mkdir(path.dirname(dst), { recursive: true });
        await copyFile(path.join(modelsDir, m), dst);
      }
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, REPO, '');
  return {
    envDir: REPO,
    plugins: [react(), worldAssets(env), navigationAssets(env.ATLAS_DIR)],
    worker: { format: 'es' },
    server: { host: '127.0.0.1', watch: { ignored: ['**/models/**', '**/qa-out/**'] } },
    build: {
      target: 'es2023', sourcemap: true, chunkSizeWarningLimit: 8000,
    },
  };
});
