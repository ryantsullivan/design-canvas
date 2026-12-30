import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // The page is at /k/design/, on a port that another canvas's engine may have.
  base: './',
  build: {
    outDir: 'dist',
    // Everything the page needs ships with the plugin.
    assetsInlineLimit: 0,
    sourcemap: true,
  },
  server: { host: '127.0.0.1' },
  test: { include: ['test/**/*.test.ts'] },
});
