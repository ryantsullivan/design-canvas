// The libraries an artboard may import besides React and its kit. They are large, so a frame is given
// only the ones its artboard uses, as files that the frame makes modules of.
import libraries from '../libs/libraries.json' with { type: 'json' };

type Library = keyof typeof libraries;

/** Library code by the name it is imported with. */
export type Libraries = Record<string, Blob>;

const fetched = new Map<string, Promise<Blob>>();

async function library(name: Library): Promise<Blob> {
  // The names of these files stay the same from one release to the next, so an old copy is no good.
  const file = new URL(`libs/${libraries[name].file}`, document.baseURI);
  const response = await fetch(file, { cache: 'no-cache' });
  if (!response.ok) throw new Error(`The library ${name} is not there.`);
  return response.blob();
}

/** The code of the libraries by these names, and of the ones they need themselves. */
export async function librariesFor(names: string[]): Promise<Libraries> {
  const known = names.filter((name): name is Library => Object.hasOwn(libraries, name));
  const all = new Set<Library>(known);
  for (const name of all) for (const other of libraries[name].needs) all.add(other as Library);
  return Object.fromEntries(
    await Promise.all(
      [...all].map(async (name) => {
        const coming = fetched.get(name) ?? library(name);
        fetched.set(name, coming);
        // One that did not come is asked for again next time.
        coming.catch(() => fetched.delete(name));
        return [name, await coming] as const;
      }),
    ),
  );
}
