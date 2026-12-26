// @vitest-environment node
import { spawn, type ChildProcess } from "node:child_process";
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";

/** Stands in for the Codex CLI: logs what it is sent and answers "Hello". */
const FAKE_CODEX = `#!/usr/bin/env node
const { appendFileSync } = require("node:fs");
if (process.argv[2] === "debug") {
  const m = (slug, visibility) => ({ slug, display_name: slug, visibility,
    context_window: 1000, default_reasoning_level: "low" });
  console.log(JSON.stringify({ models: [m("new", "list"), m("old", "list"), m("secret", "hide")] }));
  process.exit();
}
const send = (o) => console.log(JSON.stringify(o));
require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
  appendFileSync(__dirname + "/log", line + "\\n");
  const { id, method, params } = JSON.parse(line);
  if (method === "initialize") send({ id, result: {} });
  if (method === "account/read") {
    const type = require("node:fs").existsSync(__dirname + "/apikey") ? "apiKey" : "chatgpt";
    send({ id, result: { account: { type } } });
  }
  // "old" is a Codex that does not know the isolation flag.
  if (method === "thread/start") send({ id, result: { thread: { id: "t" },
    ...(params.model === "old" ? {} : { isolatedDynamicTools: true }) } });
  if (method === "turn/start") {
    send({ method: "item/agentMessage/delta", params: { delta: "Hello" } });
    send({ method: "thread/tokenUsage/updated", params: { tokenUsage: { total: { inputTokens: 7, outputTokens: 2 } } } });
    send({ method: "turn/completed", params: { turn: { status: "completed" } } });
  }
});
`;

const PORT = 4197;
const base = `http://127.0.0.1:${PORT}`;
const dir = mkdtempSync(join(tmpdir(), "codex-bridge-"));
let bridge: ChildProcess;

const sent = () =>
  readFileSync(join(dir, "log"), "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));

const chat = (model: string, origin = "http://localhost:3001") =>
  fetch(`${base}/chat/completions`, {
    method: "POST",
    headers: { Origin: origin },
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: "Be brief." },
        { role: "user", content: "hi" },
      ],
    }),
  });

beforeAll(async () => {
  writeFileSync(join(dir, "codex"), FAKE_CODEX);
  writeFileSync(join(dir, "log"), "");
  chmodSync(join(dir, "codex"), 0o755);
  bridge = spawn(process.execPath, ["scripts/claude-bridge.mjs"], {
    env: {
      ...process.env,
      PATH: `${dir}:${process.env.PATH}`,
      BRIDGE_PORT: String(PORT),
    },
    stdio: ["ignore", "pipe", "inherit"],
  });
  await new Promise((resolve) => bridge.stdout!.once("data", resolve));
});
afterAll(() => {
  bridge.kill();
  rmSync(dir, { recursive: true, force: true });
});

it("refuses other origins before Codex is started", async () => {
  expect((await chat("codex/new", "https://evil.example")).status).toBe(403);
  expect(readFileSync(join(dir, "log"), "utf8")).toBe("");
});

it("lists the models Codex shows, next to Claude's", async () => {
  const { data } = await (await fetch(`${base}/models`)).json();
  const ids = data.map((m: { id: string }) => m.id);
  expect(ids).toContain("claude-code/sonnet");
  expect(ids).toContain("codex/new");
  expect(ids).not.toContain("codex/secret");
});

it("streams a Codex answer from a thread without tools", async () => {
  const body = await (await chat("codex/new")).text();
  expect(body).toContain('"content":"Hello"');
  expect(body).toContain('"prompt_tokens":7,"completion_tokens":2');
  expect(body).toContain("[DONE]");
  const start = sent().find((m) => m.method === "thread/start");
  expect(start.params).toMatchObject({
    modelProvider: "openai",
    isolatedDynamicTools: true,
    dynamicTools: [],
    environments: [],
    sandbox: "read-only",
    approvalPolicy: "never",
    developerInstructions: "Be brief.",
  });
});

it("sends no prompt to a Codex that cannot drop its tools", async () => {
  const before = sent().length;
  const body = await (await chat("codex/old")).text();
  expect(body).toContain("codex update");
  const methods = sent()
    .slice(before)
    .map((m) => m.method);
  expect(methods).toContain("thread/start");
  expect(methods).not.toContain("turn/start");
});

it("rejects API key login before sending any conversation content", async () => {
  const before = sent().length;
  writeFileSync(join(dir, "apikey"), "");
  try {
    expect(await (await chat("codex/new")).text()).toContain("codex login");
    expect(
      sent()
        .slice(before)
        .map((m) => m.method),
    ).toEqual(["initialize", "initialized", "account/read"]);
  } finally {
    rmSync(join(dir, "apikey"));
  }
});
