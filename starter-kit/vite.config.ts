import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const here = (file: string) => path.resolve(import.meta.dirname, file);

/**
 * Compiles the examples the way the canvas does: every element, kit components included, gets a
 * `data-dc-id`. The tests then check that each one reaches the page.
 */
const elementIds: Plugin = {
  name: 'element-ids',
  enforce: 'pre',
  transform(code, id) {
    if (!id.startsWith(here('kit/examples'))) return undefined;
    return { code: `/** @jsxImportSource element-ids */ ${code}`, map: null };
  },
};

// The gallery shows the kit as it ships: the built module and stylesheet, not the sources.
// `pnpm -C starter-kit gallery`, then open http://127.0.0.1:4763/.
export default defineConfig({
  root: here('gallery'),
  plugins: [elementIds, react()],
  resolve: {
    dedupe: ['react', 'react-dom'],
    alias: {
      '@kit': here('kit/dist/kit.js'),
      'element-ids/jsx-runtime': here('gallery/element-ids.ts'),
      'element-ids/jsx-dev-runtime': here('gallery/element-ids.ts'),
    },
  },
  server: { host: '127.0.0.1', port: 4763, fs: { allow: [here('..')] } },
  optimizeDeps: {
    include: [
      'react',
      'react-dom',
      'react-dom/client',
      'react/jsx-runtime',
      'react/jsx-dev-runtime',
    ],
  },
});
