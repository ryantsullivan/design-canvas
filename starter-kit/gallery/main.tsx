import { type ComponentType } from 'react';
import { createRoot } from 'react-dom/client';
import '../kit/dist/kit.css';
import './gallery.css';

// Every example in kit/examples. `?example=button` shows one alone, with `&theme=dark` and
// `&fidelity=wireframe`; without it, all of them are listed.
const modules = import.meta.glob<{ default: ComponentType }>('../kit/examples/*.tsx');
const examples = Object.keys(modules).map((file) => /([^/]+)\.tsx$/.exec(file)![1]!);

const query = new URLSearchParams(location.search);
const name = query.get('example');
const theme = query.get('theme');
const root = document.documentElement;
if (theme) root.dataset.theme = theme;
if (query.get('fidelity')) root.dataset.fidelity = query.get('fidelity')!;

const link = (example: string) => {
  const next = new URLSearchParams(query);
  next.set('example', example);
  return `?${next}`;
};

const part = query.get('case');
const app = createRoot(document.getElementById('root')!);
if (part) {
  const cases = (await import('./cases')) as Record<string, ComponentType>;
  const Case = cases[part]!;
  app.render(
    <div className="gallery-one" data-ready="">
      <Case />
    </div>,
  );
} else if (name) {
  const { default: Example } = await modules[`../kit/examples/${name}.tsx`]!();
  // The two whole screens bring their own edges and main area.
  const whole = name === 'screen' || name === 'screen-page';
  app.render(
    <div className={whole ? undefined : 'gallery-one'} data-ready="">
      <Example />
    </div>,
  );
} else {
  app.render(
    <main className="gallery-all">
      <h1>Starter kit</h1>
      {examples.map((example) => (
        <section key={example}>
          <h2>
            <a href={link(example)}>{example}</a>
          </h2>
          <iframe title={example} src={link(example)} loading="lazy" />
        </section>
      ))}
    </main>,
  );
}
