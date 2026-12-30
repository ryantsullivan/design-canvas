import base from '../playwright.config';

/** Takes the pictures of the README. See `pictures.ts`. */
export default {
  ...base,
  testDir: '.',
  testMatch: 'pictures.ts',
  timeout: 60_000,
  retries: 0,
  use: {
    ...base.use,
    launchOptions: {
      ...base.use?.launchOptions,
      // With a pretended sharp display, Chromium lays out a frame in a process of its own at half its
      // size. A real sharp display does not have this.
      args: ['--disable-site-isolation-trials'],
    },
    deviceScaleFactor: 2,
    reducedMotion: 'reduce' as const,
  },
};
