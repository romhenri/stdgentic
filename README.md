# stdgentic

A harness lab for macOS with a full-terminal look, inspired by cmux. Compare
models, test prompt variants, sweep temperatures, generate prompts, judge,
backtranslate, score resumes and let models talk, all from one window with a
sidebar, a status bar and a `⌘K` palette.

![Home screen: the sidebar of tools, the tool list and the status bar](docs/screenshots/home.jpg)

![Command palette filtering tools](docs/screenshots/palette.jpg)

![The types reference page](docs/screenshots/types.jpg)

## How it is built

- **[Tauri 2](https://tauri.app)**, with a Rust core, makes it a native
  macOS `.app`. It owns the window, the overlay title bar and the native save
  dialog for exports.
- **Terminal UI**: one ANSI palette drives every component, monospace
  everywhere, no radius, no shadows. The tokens live in `app/globals.css`, so
  a new theme is one block of colors.
- `lib/nav.ts` is the single list of tools. The sidebar, the palette, the
  `⌘1`-`⌘9` shortcuts and the home screen all read it, so a new tool only
  needs an entry there.

## Claude Code subscription

The macOS release starts a local bridge on 127.0.0.1:4141. Install Node.js
and Claude Code, sign in with `claude auth login`, then select a model under
**Claude Code · subscription**. These requests use your Claude plan.
For browser or Tauri development, run `pnpm claude-bridge` separately. The
bridge accepts the app on ports 3000 and 3001.

When the app runs locally, in the browser or as the desktop app, every tool
starts on these models. A hosted copy starts on your starred models.

## OpenRouter

Other models require an OpenRouter key in settings. The app stores it locally
and leaves it out of requests to the Claude bridge.

## Shortcuts

| Keys | Action |
|---|---|
| `⌘K` | command palette |
| `⌘1`-`⌘9` | jump to a tool |
| `⌘↵` | run, inside a prompt field |
| `⌘,` | settings |

## Commands

Needs Rust (`rustup`) and the Xcode command line tools.

```bash
pnpm install
pnpm tauri dev            # the app, with hot reload
pnpm tauri build          # .app and .dmg in src-tauri/target/release/bundle/
pnpm lint && pnpm typecheck && pnpm test
```
