import { defineConfig } from 'vitest/config';
import path from 'node:path';
const pkg = (p: string) => path.resolve(__dirname, p);
export default defineConfig({
  resolve: { alias: {
    '@vn/shared': pkg('packages/shared/src/index.ts'), '@vn/world': pkg('packages/world/src/index.ts'), '@vn/engine': pkg('packages/engine/src/index.ts'),
    '@vn/character': pkg('packages/character/src/index.ts'), '@vn/render': pkg('packages/render/src/index.ts'), '@vn/district-q4': pkg('packages/district-q4/src/index.ts'), '@vn/traffic': pkg('packages/traffic/src/index.ts'), '@vn/npc': pkg('packages/npc/src/index.ts'),
  } },
  test: { include: ['packages/*/test/**/*.test.ts', 'tools/**/*.test.ts'], environment: 'node', testTimeout: 30000 },
});
