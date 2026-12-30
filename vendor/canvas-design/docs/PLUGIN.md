# How a canvas plugin ships for Linux and Windows

One plugin installs on both systems and needs nothing else there: no WSL, no Git Bash and no runtime. This
page holds what the canvases found out, so that each does not find it out again. A canvas that finds a better
way changes it here.

## The shared parts

| Part                                                 | Where it is                                                    |
| ---------------------------------------------------- | -------------------------------------------------------------- |
| The file that the plugin starts                      | `plugin/engine.sh`, shipped as `scripts/<name>-engine`         |
| A check that Claude Code starts the assembled plugin | `node plugin/start-check.mjs <plugin folder> <claude program>` |
| The release and check scripts                        | `plugin/canvas.mjs`, below                                     |
| Starting an engine in a test or a script             | `Engine` in `plugin/engine-client.mjs`, below                  |
| Names that Windows refuses or takes for another      | `os::name_problem` and `os::spelled_otherwise` in the engine   |
| The Claude process that a hook belongs to            | `canvas_engine::process::Process`, on both systems             |
| Replacing a file that another program has open       | `docs::write_atomic` and `os::replace` in the engine           |
| Finding and starting ffmpeg and Chromium             | `canvas-motion`                                                |

## The release and check scripts

A canvas says what differs in one file, `scripts/plugin.mjs`, and runs all of these through it. They need Node and
no packages. The type `Canvas` in `plugin/canvas.mjs` says what the file can hold, and sheet-canvas's is an example.

| `node scripts/plugin.mjs …`             | What it does                                                                          |
| --------------------------------------- | ------------------------------------------------------------------------------------- |
| `assemble --out <folder>`               | Puts the installable plugin together, and says what is wrong with it                  |
| `check <folder>`                        | Installs it with Claude Code as a person does, uses, updates and removes it. No model |
| `notices [--check]`                     | Writes `THIRD-PARTY-NOTICES.txt`, with the parts of the compilers that are linked in  |
| `advisories`                            | Fails when a security notice is out for a crate or package that is built in           |
| `names [--stdin]`                       | Finds names that must stay out of the repository                                      |
| `windows-tests build <folder>`, `run …` | Builds the tests for Windows on Linux, and runs them there                            |
| `publish <folder> [--dry-run]`          | Makes it the next commit of the `release` branch. Only the release workflow runs it   |

- `advisories` belongs in the release workflow and not in the checks of every pull request, since a new notice can
  come on any day. A notice that does not matter goes into `accepted`, with the reason.
- `names` reads the list from the secret `FORBIDDEN_TERMS`, or hashes of the names from `scripts/names.sha256`, for
  names of eight words at most. It never prints a name that it found.
- `publish` refuses a version that is not newer than the published one.
- `scripts/design-sync.mjs` of a canvas calls `sync` in `plugin/design-sync.mjs`.

A canvas that moves over deletes its own copies, and keeps the tests of what is particular to it.

## An engine in a test

`Engine` in `plugin/engine-client.mjs` starts an engine on a project folder, as Claude Code does. Engines share a hub
only within one project, but their notes go to the person's own state folder unless `env` names another. It calls tools (`call`, `tools`, `ask`), and ends it as Claude Code does (`stop`) or
as a power cut does (`crash`).

## A save that stops halfway

`canvas_engine::testing::Saving` stops the save of one edit at each of its steps and looks at what is left. See
"Saving several files" in [ARCHITECTURE.md](../engine/ARCHITECTURE.md). Every canvas whose file is a folder, or that
keeps a second file beside it, has such a test.

## The engine

- `scripts/` holds three files: `<name>-engine`, a few lines of shell, `<name>-engine-linux` and
  `<name>-engine.exe`. A plugin's configuration cannot name a program for each system. It names
  `${CLAUDE_PLUGIN_ROOT}/scripts/<name>-engine` with no extension, and Claude Code on Windows starts the `.exe`.
- Hooks start the same file, with `args`: `"command": "${CLAUDE_PLUGIN_ROOT}/scripts/<name>-engine"` and
  `"args": ["hook", "session-start"]`. A hook with the command `sh` does not start on most Windows PCs, since
  Git for Windows leaves `sh` off the `PATH`.
- The program for Windows can be built on Linux, which costs less in CI than a Windows machine: install
  `gcc-mingw-w64-x86-64`, then build for `x86_64-pc-windows-gnu`. The tests can be built there too
  (`cargo test --no-run --message-format json` names them), so that the Windows machine only runs them. They
  then read `CARGO_MANIFEST_DIR` when they run, not with `env!`.

## The code

- A path that Claude, a page or a file sees is written with `/`. `strip_prefix` gives `\` on Windows, and the
  engine takes no such path.
- A tool that makes a new document asks for `os::name_problem` and `os::spelled_otherwise` before it writes.
- A program started with no window of its own, such as git, gets the flag `CREATE_NO_WINDOW`, or a console can
  open for a moment.
- Git for Windows turns line ends into CRLF unless a repository says otherwise, also in an installed plugin.
  Nothing that ships may break on it.

## Testing without a Windows machine

Wine runs the engine, most of its tests and Claude Code for Windows. In a sandboxed, ephemeral cloud dev
environment it may need to start with few variables: `env -i HOME="$HOME" PATH="$PATH" wine …`. Tests that wait for
a change on disk can hang there and need a real Windows machine.

## Who has what

Each canvas checks this list when it next vendors this repository: deck-canvas, design-canvas, doc-canvas,
motion-canvas and sheet-canvas.

- sheet-canvas pull request 88 brought the file that starts the engine, and what it says when none can run.
- motion-canvas pull request 5 brought the build on Linux, the tests that only run on Windows and the check
  that Claude Code starts the plugin.
- design-canvas has a check that goes further, `scripts/start-check.mjs`: a comment that comes while the
  session is idle wakes Claude Code, on both systems. Canvases with a hook that listens can take it over.
