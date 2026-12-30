import { defineConfig } from '@playwright/test';
import { galleryConfig } from '@canvas/design/testing';

const config = galleryConfig({
  port: Number(process.env.STARTER_KIT_PORT ?? 4764),
  command: 'node scripts/build.mjs && vite',
});

export default defineConfig(config);
