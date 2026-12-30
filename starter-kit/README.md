# Starter kit

The neutral design kit that ships with design-canvas. `kit/` is the shared brand kit format
(`vendor/canvas-design/docs/KITS.md`) with the parts a design is drawn with, and is all that ships.

| In `kit/`                | What it is                                                                  |
| ------------------------ | --------------------------------------------------------------------------- |
| `kit.json`               | Name, version, and where everything else is                                 |
| `tokens/`                | DTCG tokens for light, dark and both. Roles left out keep the shared value  |
| `fonts/`                 | Geist, Geist Mono and Source Serif 4, each with its open licence            |
| `icons/`                 | One SVG per icon. Add a file here to add an icon                            |
| `components/`            | The React sources, `styles.css`, and `catalog.json`, written from the types |
| `examples/`              | Each component in use. Also the gallery and the tests                       |
| `rules.json`, `guide.md` | What the checker enforces, and the judgment around it                       |
| `dist/`                  | Built, not committed: `kit.js`, `kit.css` and `components.css`              |

## Loading it in a page

`dist/kit.js` is one ES module. Map `@kit`, `react`, `react-dom` and `react/jsx-runtime` in an import
map, load `dist/kit.css`, and set `data-kit="starter"` on the `html` element. `data-theme="dark"` picks
a theme, and `data-fidelity="wireframe"` turns everything into a wireframe. Some Radix parts add a
`style` element, so a content policy needs `style-src 'unsafe-inline'`.

A kit with only tokens can use these components: load its own stylesheet, then `dist/components.css`.

## Rules for a component

- It puts every prop it does not know, with `ref`, `style`, `className` and `data-dc-id`, on its one
  outermost element. For a part that opens over the page, that is the content that shows.
- Every colour, size and shape in `styles.css` is a token.
- `scripts/inserts.tsx` says what a person gets who inserts it by hand: whole, with words that fit any
  product, and with parts of the kit alone. The build copies that code into `catalog.json` as `insert`.
- It has a comment, documented props (`@default` and, for a prop that picks a token, `@token`), and a
  place in an example. The build fails without them.

## Working on it

```sh
pnpm -C starter-kit build      # after a change to kit/; also runs after pnpm install
pnpm -C starter-kit gallery    # http://127.0.0.1:4763/
pnpm -C starter-kit test
PW_CHROMIUM_PATH=/opt/pw-browsers/chromium pnpm -C starter-kit test:e2e
```

After a deliberate visual change, add `--update-snapshots`, look at every new image, and commit them. Then run
the CI workflow with `update-snapshots` on the branch, which commits CI's own set.
