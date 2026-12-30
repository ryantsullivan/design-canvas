// The page inside an artboard's sandboxed frame, built on its own into dist/frame/frame.html. The frame
// has no origin and may ask nothing of the network, so everything it needs is in this one file; the
// page sends it the kit and its artboard.
import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';

const read = (name: string) => readFileSync(new URL(`./frame/${name}`, import.meta.url), 'utf8');

function oneFile(): Plugin {
  return {
    name: 'one-file',
    generateBundle(_, bundle) {
      const [name, chunk] = Object.entries(bundle)[0]!;
      if (chunk.type !== 'chunk') throw new Error('The frame has no script.');
      delete bundle[name];
      // Nothing in the script may read as the end of its own tag.
      const script = chunk.code.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
      const source = read('frame.html')
        .replace('%LINKS%', () => read('links.css'))
        .replace('%CSS%', () => read('frame.css'))
        .replace('%SCRIPT%', () => script);
      this.emitFile({ type: 'asset', fileName: 'frame.html', source });
    },
  };
}

export default defineConfig({
  plugins: [oneFile()],
  define: { 'process.env.NODE_ENV': '"production"' },
  build: {
    outDir: 'dist/frame',
    emptyOutDir: true,
    rollupOptions: { input: 'frame/runtime.tsx', output: { format: 'iife' } },
  },
});
