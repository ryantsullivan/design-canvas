// Builds the libraries an artboard may import into dist/libs/, each as one module. `libraries.json`
// names them for the engine and the page alike, by the names they have in a product. React and the
// other libraries stay imports, so that there is only one of each in a frame.
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import libraries from './libraries.json' with { type: 'json' };

const out = fileURLToPath(new URL('../dist/libs/', import.meta.url));
const ENTRY = 'library-entry';
/** The folders of the packages that are in the files. */
const packages = new Set<string>();

rmSync(out, { recursive: true, force: true });
for (const [name, { file }] of Object.entries(libraries)) {
  const from = fileURLToPath(import.meta.resolve(name));
  await build({
    configFile: false,
    logLevel: 'warn',
    define: { 'process.env.NODE_ENV': '"production"' },
    plugins: [
      {
        name: 'one-library',
        // Its own file, since its name stands for the module that is there when an artboard runs.
        resolveId: (id) => (id === ENTRY ? `\0${ENTRY}` : null),
        load: (id) => (id === `\0${ENTRY}` ? `export * from ${JSON.stringify(from)};` : null),
        generateBundle(_, bundle) {
          for (const chunk of Object.values(bundle)) {
            if (chunk.type !== 'chunk') continue;
            for (const id of chunk.moduleIds) {
              const found = /^.*\/node_modules\/(?:@[^/]+\/)?[^/]+(?=\/)/.exec(
                id.replaceAll('\\', '/'),
              );
              if (found) packages.add(found[0]);
            }
          }
        },
      },
    ],
    build: {
      outDir: out,
      emptyOutDir: false,
      modulePreload: false,
      chunkSizeWarningLimit: 1000,
      rollupOptions: {
        input: ENTRY,
        preserveEntrySignatures: 'strict',
        external: ['react', 'react/jsx-runtime', 'react-dom', ...Object.keys(libraries)],
        output: { format: 'es', entryFileNames: file, codeSplitting: false },
        onLog(level, log, handle) {
          // It says where a server would stop, and there is none.
          if (log.code !== 'MODULE_LEVEL_DIRECTIVE') handle(level, log);
        },
      },
    },
  });
}

// The licences have to go along.
if (packages.size === 0) throw new Error('No package was found in the libraries.');
const texts = [...packages].sort().map((folder) => {
  const about = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')) as {
    name: string;
    version: string;
    license: string;
  };
  const file = ['LICENSE', 'LICENSE.md', 'LICENSE.txt']
    .map((name) => join(folder, name))
    .find((path) => existsSync(path));
  const text = file ? readFileSync(file, 'utf8').trim() : about.license;
  return `${about.name} ${about.version}\n\n${text}\n`;
});
writeFileSync(join(out, 'LICENSES.txt'), texts.join('\n---\n\n'));
