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

## Local Ollama models

Start Ollama on 127.0.0.1 port 11434 and check installed models with
`ollama list`. Refresh the picker and select **Ollama · local**. The app connects
directly to Ollama. No bridge, OpenRouter key or subscription is required.

Ollama runs text conversations locally with streaming, temperature and token
limits. Thinking is disabled. Cloud models and PDF attachments are excluded.

## Claude Code and Codex subscriptions

The macOS release starts a local bridge on 127.0.0.1:4141. Install Node.js
and the CLI for your chosen subscription. For Claude Code, sign in with `claude auth login`, then select a model under
**Claude Code · subscription**. These requests use your Claude plan.

For OpenAI models on a ChatGPT plan, install the Codex CLI and sign in with
`codex login`. API key logins are rejected. The models it offers appear under **Codex · subscription**.
They run without any Codex tools, so a prompt cannot read or change files or
run commands. They use each model's default reasoning effort and standard speed.

Both ignore temperature and max tokens, and neither reads PDFs here.

For browser or Tauri development, run `pnpm claude-bridge` separately. The
bridge accepts the app on ports 3000 and 3001.

When the app runs locally, in the browser or as the desktop app, every tool
defaults to Claude Code. Select Codex in the model picker to switch. A hosted copy starts on your starred models.

## OpenRouter

Other models require an OpenRouter key in settings. The app stores it locally
and leaves it out of requests to the local bridge.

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
