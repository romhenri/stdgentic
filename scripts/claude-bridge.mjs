// Local-only bridge: serves an OpenRouter-shaped /models and streaming
// /chat/completions on 127.0.0.1, answered by the local `claude` and `codex`
// CLIs so runs spend those plans instead of OpenRouter credits.
// Run with `pnpm claude-bridge` next to `pnpm dev` for browser development.
import { execFile, spawn } from "node:child_process";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";

// Fixed: the app hard-codes it as BRIDGE_BASE in lib/openrouter/client.ts.
// BRIDGE_PORT is for the tests, which may run next to a live bridge.
const PORT = Number(process.env.BRIDGE_PORT ?? 4141);
// Tauri holds the write end of this pipe for the lifetime of the app.
if (process.argv.includes("--desktop")) {
  process.stdin.on("end", () => process.exit(0));
  process.stdin.resume();
}
// The NotFrontier gateway (`nf_` keys) sends no CORS headers, so the browser
// reaches it through /gateway/* here.
const GATEWAY =
  process.env.NF_GATEWAY_URL ??
  "http://2tkjbcjg1tgbjsrhizekrzw0.188.245.52.55.sslip.io";
// Any page in the browser could hit a localhost port, so only the app's own
// origins get CORS; everything else is refused before a CLI is spawned.
const ORIGINS = new Set([
  "http://localhost:3000",
  "http://127.0.0.1:3000",
  // Where `next dev` lands when port 3000 is taken.
  "http://localhost:3001",
  "http://127.0.0.1:3001",
  "tauri://localhost",
  "http://tauri.localhost",
]);

const CLAUDE_MODELS = [
  ["haiku", "Haiku"],
  ["sonnet", "Sonnet"],
  ["opus", "Opus"],
].map(([alias, label]) => ({
  id: `claude-code/${alias}`,
  name: `Claude Code: ${label} (local plan)`,
  description: "Runs through the local Claude Code CLI on your plan.",
  context_length: 200000,
  pricing: { prompt: "0", completion: "0" },
}));

/**
 * What the installed Codex offers in its own picker, or nothing without Codex.
 * Asked on every call (it takes about 30ms), so a Codex update shows up.
 */
const codexCatalog = () =>
  new Promise((resolve) => {
    execFile(
      "codex",
      ["debug", "models"],
      // The catalog carries each model's instructions, close to 1 MB in all.
      { cwd: tmpdir(), maxBuffer: 32 * 1024 * 1024, timeout: 10_000 },
      (error, stdout) => {
        try {
          if (error) throw error;
          resolve(
            JSON.parse(stdout).models.filter((m) => m.visibility === "list"),
          );
        } catch (cause) {
          console.error(`codex models unavailable: ${cause.message}`);
          resolve([]);
        }
      },
    );
  });

const toCodexModel = (m) => ({
  id: `codex/${m.slug}`,
  name: `Codex: ${m.display_name} (local plan)`,
  description: "Runs through the local Codex CLI on your ChatGPT plan.",
  context_length: m.context_window,
  pricing: { prompt: "0", completion: "0" },
});

const text = (content) =>
  typeof content === "string"
    ? content
    : content
        .filter((part) => part.type === "text")
        .map((part) => part.text)
        .join("\n");

const systemOf = (messages) =>
  messages
    .filter((m) => m.role === "system")
    .map((m) => text(m.content))
    .join("\n\n") || "You are a helpful assistant.";

/** Both CLIs are given one prompt, so a multi-turn chat becomes a transcript. */
function toPrompt(messages) {
  const turns = messages.filter((m) => m.role !== "system");
  if (turns.length === 1) return text(turns[0].content);
  // ponytail: transcript-in-one-prompt, switch to the Agent SDK if real turns matter.
  return turns
    .map(
      (m) => `${m.role === "user" ? "User" : "Assistant"}: ${text(m.content)}`,
    )
    .join("\n\n");
}

const sse = (res, payload) =>
  res.write(
    `data: ${typeof payload === "string" ? payload : JSON.stringify(payload)}\n\n`,
  );

const startSse = (res) =>
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
  });

function claudeChat(body, res) {
  const args = [
    "-p",
    "--model",
    body.model.replace(/^claude-code\//, ""),
    "--output-format",
    "stream-json",
    "--include-partial-messages",
    "--verbose",
    "--tools",
    "",
    "--safe-mode",
    "--no-session-persistence",
    "--system-prompt",
    systemOf(body.messages),
  ];
  // Temperature and max_tokens have no CLI flag; they are dropped.
  const child = spawn("claude", args, {
    cwd: tmpdir(),
    stdio: ["pipe", "pipe", "pipe"],
  });
  let stderr = "";
  let failed = false;
  child.stderr.on("data", (chunk) => (stderr += chunk));
  child.stdin.end(toPrompt(body.messages));
  res.on("close", () => child.kill());

  startSse(res);

  createInterface({ input: child.stdout }).on("line", (line) => {
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      return;
    }
    const delta = msg.type === "stream_event" && msg.event?.delta;
    if (delta?.type === "text_delta") {
      sse(res, { choices: [{ delta: { content: delta.text } }] });
    } else if (msg.type === "result") {
      if (msg.is_error) {
        failed = true;
        sse(res, {
          error: { message: String(msg.result ?? "Claude Code failed.") },
        });
        return;
      }
      const u = msg.usage ?? {};
      const prompt =
        (u.input_tokens ?? 0) +
        (u.cache_creation_input_tokens ?? 0) +
        (u.cache_read_input_tokens ?? 0);
      // No `cost`: plan usage is not OpenRouter spend.
      sse(res, {
        usage: {
          prompt_tokens: prompt,
          completion_tokens: u.output_tokens ?? 0,
        },
      });
    }
  });

  child.on("error", (error) => {
    failed = true;
    sse(res, { error: { message: `Could not run claude: ${error.message}` } });
    res.end();
  });
  child.on("close", (code) => {
    if (res.writableEnded) return;
    if (code !== 0 && !failed) {
      sse(res, {
        error: { message: stderr.trim() || `claude exited with ${code}` },
      });
    }
    sse(res, "[DONE]");
    res.end();
  });
}

/**
 * One turn on `codex app-server`, which unlike `codex exec` streams text as it
 * is written and can start a thread that has no tools at all. Codex is a
 * coding agent, so that is what keeps a prompt from touching this Mac.
 */
async function codexChat(body, res) {
  const slug = body.model.replace(/^codex\//, "");
  const model = (await codexCatalog()).find((m) => m.slug === slug);
  if (res.destroyed) return; // Cancelled while the catalog loaded.
  startSse(res);
  const child = spawn("codex", ["app-server"], {
    cwd: tmpdir(),
    stdio: ["pipe", "pipe", "pipe"],
  });
  let stderr = "";
  let usage;
  const send = (message) => child.stdin.write(`${JSON.stringify(message)}\n`);
  const finish = (error) => {
    if (res.writableEnded) return;
    if (error) sse(res, { error: { message: error } });
    // No `cost`: plan usage is not OpenRouter spend.
    else if (usage) {
      sse(res, {
        usage: {
          prompt_tokens: usage.inputTokens,
          completion_tokens: usage.outputTokens,
        },
      });
    }
    sse(res, "[DONE]");
    res.end();
    child.kill();
  };
  child.stderr.on("data", (chunk) => (stderr += chunk));
  child.stdin.on("error", () => {}); // The exit handler below reports it.
  child.on("error", (error) => finish(`Could not run codex: ${error.message}`));
  child.on("close", (code) =>
    finish(stderr.trim() || `codex exited with ${code}`),
  );
  res.on("close", () => child.kill());

  createInterface({ input: child.stdout }).on("line", (line) => {
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      return;
    }
    const { id, method, params, result } = msg;
    if (method && id !== undefined) {
      // Codex asking for something, such as an approval. The answer is no.
      send({ id, error: { code: -32601, message: "Not available here." } });
    } else if (msg.error) {
      finish(msg.error.message);
    } else if (id === "init") {
      send({ method: "initialized" });
      send({
        id: "account",
        method: "account/read",
        params: { refreshToken: false },
      });
    } else if (id === "account") {
      if (result.account?.type !== "chatgpt") {
        return finish(
          "Run `codex login` and sign in with ChatGPT to use your subscription.",
        );
      }
      send({
        id: "thread",
        method: "thread/start",
        params: {
          model: slug,
          modelProvider: "openai",
          cwd: tmpdir(),
          ephemeral: true,
          // No built-in tools, MCP servers or AGENTS.md, and no environment.
          isolatedDynamicTools: true,
          dynamicTools: [],
          environments: [],
          sandbox: "read-only",
          approvalPolicy: "never",
          baseInstructions: "",
          developerInstructions: systemOf(body.messages),
          // Standard speed, whatever config.toml says: fast uses up more plan.
          serviceTier: "default",
        },
      });
    } else if (id === "thread") {
      // An older Codex ignores the flag and would hand the model a shell.
      if (result.isolatedDynamicTools !== true) {
        return finish(
          "This Codex version cannot run without its tools. Update it with `codex update`.",
        );
      }
      send({
        id: "turn",
        method: "turn/start",
        params: {
          threadId: result.thread.id,
          input: [
            { type: "text", text: toPrompt(body.messages), text_elements: [] },
          ],
          // Temperature and max_tokens have no counterpart; they are dropped.
          effort: model?.default_reasoning_level,
        },
      });
    } else if (method === "item/agentMessage/delta") {
      sse(res, { choices: [{ delta: { content: params.delta } }] });
    } else if (method === "thread/tokenUsage/updated") {
      usage = params.tokenUsage.total;
    } else if (method === "turn/completed") {
      const { status, error } = params.turn;
      finish(
        status === "completed" ? null : (error?.message ?? "Codex failed."),
      );
    }
  });

  send({
    id: "init",
    method: "initialize",
    params: {
      clientInfo: { name: "stdgentic", title: null, version: "0" },
      capabilities: { experimentalApi: true, requestAttestation: false },
    },
  });
}

/** Pipes /gateway/<path> to the gateway's /v1/<path>, stream and all. */
async function forward(req, res) {
  try {
    const upstream = await fetch(
      `${GATEWAY}/v1${req.url.slice("/gateway".length)}`,
      {
        method: req.method,
        headers: {
          Authorization: req.headers.authorization ?? "",
          "Content-Type": "application/json",
        },
        body: req.method === "POST" ? Readable.toWeb(req) : undefined,
        duplex: "half",
      },
    );
    res.writeHead(upstream.status, {
      "Content-Type":
        upstream.headers.get("content-type") ?? "application/json",
    });
    if (!upstream.body) return res.end();
    const body = Readable.fromWeb(upstream.body);
    res.on("close", () => body.destroy());
    body.pipe(res);
  } catch (error) {
    res.writeHead(502, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({ error: { message: `Gateway: ${error.message}` } }),
    );
  }
}

createServer((req, res) => {
  const origin = req.headers.origin;
  if (origin && !ORIGINS.has(origin)) {
    res.writeHead(403).end();
    return;
  }
  if (origin) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Headers", "*");
    res.setHeader("Vary", "Origin");
  }
  if (req.method === "OPTIONS") return res.writeHead(204).end();
  if (req.url.startsWith("/gateway/")) return forward(req, res);
  if (req.method === "GET" && req.url === "/models") {
    return codexCatalog().then((codex) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          data: [...CLAUDE_MODELS, ...codex.map(toCodexModel)],
        }),
      );
    });
  }
  if (req.method === "POST" && req.url === "/chat/completions") {
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", () => {
      try {
        const body = JSON.parse(raw);
        if (!body.model.startsWith("codex/")) return claudeChat(body, res);
        codexChat(body, res).catch((error) => {
          console.error(error);
          res.destroy();
        });
      } catch {
        res.writeHead(400).end();
      }
    });
    return;
  }
  res.writeHead(404).end();
}).listen(PORT, "127.0.0.1", () => {
  console.log(`local bridge on http://127.0.0.1:${PORT}`);
});
