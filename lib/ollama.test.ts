// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { streamChatCompletion } from "./openrouter/client";

afterEach(() => vi.unstubAllGlobals());

const options = {
  apiKey: "",
  model: "ollama/test:4b",
  messages: [{ role: "user" as const, content: "hi" }],
  onDelta: vi.fn(),
};

it("runs local Ollama without a bridge or API key", async () => {
  const request = vi.fn<typeof fetch>(async (url, init) => {
    if (url === "http://127.0.0.1:11434/api/tags")
      return Response.json({ models: [{ name: "test:4b" }] });
    if (url !== "http://127.0.0.1:11434/api/chat")
      throw new TypeError("bridge offline");
    expect(JSON.parse(String(init?.body))).toMatchObject({
      model: "test:4b",
      messages: options.messages,
      options: { temperature: 0, num_predict: 20 },
    });
    return new Response(
      '{"message":{"content":"ok"}}\n{"done":true,"eval_count":1,"prompt_eval_count":3}',
    );
  });
  vi.stubGlobal("fetch", request);
  const onUsage = vi.fn();
  await streamChatCompletion({
    ...options,
    temperature: 0,
    maxTokens: 20,
    onUsage,
  });
  expect(options.onDelta).toHaveBeenCalledWith("ok");
  expect(onUsage).toHaveBeenCalledWith({
    prompt_tokens: 3,
    completion_tokens: 1,
  });
});

it("rejects cloud aliases before sending conversation data", async () => {
  const request = vi.fn(async () =>
    Response.json({
      models: [{ name: "test:4b", remote_host: "https://example.org" }],
    }),
  );
  vi.stubGlobal("fetch", request);
  await expect(
    streamChatCompletion({ ...options, apiKey: "sk-or-secret" }),
  ).rejects.toThrow(/not installed locally/);
  expect(request).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(request.mock.calls)).not.toContain("sk-or-secret");
});
