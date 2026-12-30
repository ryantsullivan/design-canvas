// The pages of exports, each built into one file: dist/copy/copy.html, and with the mode `review` the
// one for reviewers, dist/review/review.html. The engine writes a design into them, so they must not need
// anything beside themselves: styles, fonts and script are all inside.
import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const read = (name: string) => readFileSync(new URL(`./copy/${name}`, import.meta.url), 'utf8');

/** The type of the page's own few words. Without the rest, each export is a megabyte smaller. */
const KEPT = /font-family:\s*['"]?Inter Variable/;
// The build shortens U+0000-00FF.
const LATIN = /unicode-range:\s*U\+(\?\?|0-FF|0000-00FF)/i;
function fewerFonts(css: string): string {
  let kept = 0;
  const fewer = css.replace(/@font-face\s*\{[^}]*\}/g, (face) => {
    if (!KEPT.test(face) || !LATIN.test(face)) return '';
    kept += 1;
    return face;
  });
  if (kept !== 1) throw new Error(`The page would hold ${kept} fonts, and it needs one.`);
  return fewer;
}

function oneFile(fileName: string): Plugin {
  return {
    name: 'one-file',
    enforce: 'post',
    generateBundle(_, bundle) {
      let [script, css] = ['', ''];
      for (const [name, part] of Object.entries(bundle)) {
        if (part.type === 'chunk') script += part.code;
        else if (name.endsWith('.css')) css += String(part.source);
        else throw new Error(`${name} would be left out of the page.`);
        delete bundle[name];
      }
      const source = read('copy.html')
        .replace('%CSS%', () => fewerFonts(css).replace(/<\/(style)/gi, '<\\/$1'))
        // Nothing in the script may read as the end of its own tag, or as a place for the design.
        .replace('%SCRIPT%', () =>
          script.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--'),
        );
      this.emitFile({ type: 'asset', fileName, source });
    },
  };
}

export default defineConfig(({ mode }) => {
  const page = mode === 'review' ? 'review' : 'copy';
  return {
    plugins: [react(), oneFile(`${page}.html`)],
    define: { 'process.env.NODE_ENV': '"production"' },
    build: {
      outDir: `dist/${page}`,
      emptyOutDir: true,
      assetsInlineLimit: Infinity,
      cssCodeSplit: false,
      rollupOptions: {
        input: page === 'review' ? 'copy/review.tsx' : 'copy/main.tsx',
        output: { format: 'iife' },
      },
    },
  };
});
