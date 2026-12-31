# design-canvas

A live design editor packaged as a Claude Code plugin. One local process, the shared canvas engine
(Rust, from canvas-design) linked with the design module, is both the stdio MCP server and the web
canvas on 127.0.0.1. Every artboard is a TSX file in the repo.

## Layout

- `crates/design-model`: `canvas.json`, `board.jsonl` and their checks. Pure Rust with no I/O.
- `crates/board-layout`: arranges the items of a board. Pure Rust with no I/O.
- `crates/app-code`: finds components of the app that a design is for and brings each together with its
  imports, styles and pictures. Reads the project, and runs nothing.
- `crates/board-draw`: draws a board as HTML for the renderer, with the page's arrows and colours. No I/O.
- `crates/board-convert`: a board as a doc, as slides or as wireframes. No I/O.
- `crates/design-check`: holds a design to its kit (colours, sizes, components, contrast, states). No I/O.
- `crates/design-canvas`: the design module for the engine (store, MCP tools, routes, hooks) and the
  plugin's binary.
- `canvas/`: the canvas page (`@design-canvas/canvas`).
- `starter-kit/`: the neutral kit; the plugin ships `starter-kit/kit/`.
- Plugin files at the root: `.claude-plugin/`, `.mcp.json`, `skills/`, `agents/`, `hooks/`, `evals/`,
  and `assets/` with the plugin's icon, which comes from `plugin-icons/` in canvas-design.
  `node scripts/plugin.mjs assemble` puts the installable tree together.
- `site/site.json`: the short lines and picture crops of the documentation site. The rest of the site comes from
  `README.md`, so a feature that is added, renamed or dropped there changes here too. `docs/PLUGIN.md` in
  canvas-design explains it.
- `schemas/` and `examples/`: the schemas of the files, and made-up designs and boards that follow them.
- `vendor/canvas-design`: the shared design system and engine, vendored with
  `node scripts/design-sync.mjs <tag-or-commit>`. Never edit it here; change canvas-design and sync
  again. Engine code, the TSX compiler included, lives only there.
- `README.md` is for the people who use the plugin. It keeps the sections
  and headings of `docs/README-TEMPLATE.md` in canvas-design, which all the canvas plugins share. Its
  pictures are in `assets/readme/`, taken by `canvas/readme/pictures.ts` on the made-up project beside it.
  What only developers need goes between its `source-only` marks, which the plugin leaves out.
- `docs/FORMAT.md` is the contract for the files and the live document, `docs/ARCHITECTURE.md`
  explains how the parts fit, `docs/PARITY.md` is the definition of done, and `docs/DECISIONS.md` logs
  defaults chosen without asking.

## Rules

- A release is started by hand: the Release workflow on `main` builds and checks the plugin on both systems, and
  publishes it to the `release` branch only with "publish" ticked. Nothing else writes to that branch.
  It stops when the plugin changed after the README was last held against it: `node scripts/plugin.mjs readme` says
  what to do. Do that last, just before a release.
- Linux and Windows, on 64-bit x86. The plugin holds an engine for each in `scripts/`, never in a top-level
  `bin/` and never through Git LFS. Nothing is fetched at run time. A path that Claude, the page or a file
  gets is made with `app_code::shown`, so it has `/` on Windows too, and git is started with `crate::git`.
- To try a change on Windows, cross-build with `--target x86_64-pc-windows-gnu`. The Windows job in CI costs
  the most, so push when the rest is done.
- Pure Rust dependencies for the engine; pure JavaScript or WebAssembly for the page. Pin exact
  versions of JavaScript packages.
- Run `cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test` and
  `pnpm check` before pushing. Never run `playwright install` locally.
- A change to the files or the live document changes `docs/FORMAT.md`, the schema and an example in
  the same pull request.
- Direct edits change an artboard through its syntax tree, never with a regex.
- A change to what a person sees or does updates `README.md` in the same pull request: its words, and its
  pictures with `pnpm pictures` (on a build of the engine from the same code). Look at every picture
  that changed. A new feature gets a line, and a picture when it has a look of its own. Describe only
  what works on `main`.
- After a change to what the engine, the page or the starter kit depends on, run
  `node scripts/plugin.mjs notices` and commit `THIRD-PARTY-NOTICES.txt`.
- When a pull request completes a line of `docs/PARITY.md`, tick it in the same pull request.
- A push to a pull request runs only the quick ones. When the work is done and has passed
  here, merge main into the branch once, push, and put the label `ready to merge` on: that runs the rest, but for what
  passed before on the same files. Merge only when `Everything passed` has. After another push, take the label off
  and put it on again.
- Keep pull requests small. Squash-merge your own once CI is green and a `/code-review` pass has no
  open findings.
- What people read says "AI", never "Claude": "Ask AI", `@ai`. "Claude Code" is the app. In the files and the
  code it stays `claude`, and older files that say "Claude" show as AI (`calledIn` in `canvas/src/threads.ts`).
- Write user-facing copy in plain, calm sentences, in sentence case, with no exclamation marks.
- Keep the repo generic: no company, client, brand or work-environment names anywhere (code,
  comments, docs, tests, fixtures, evals, commit messages, branch names, pull request text). Say "a
  sandboxed, ephemeral cloud dev environment" or "your organization", use a made-up company in
  examples, and `*.example` hosts in tests. CI's `names` job enforces this.
