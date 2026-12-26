import { afterEach, describe, expect, it, vi } from "vitest";
import {
  BRIDGE_BASE,
  fetchBridgeModels,
  onCharged,
  streamChatCompletion,
} from "./client";

function sseResponse(frames: string[]): Response {
  const body = frames.map((frame) => `data: ${frame}\n\n`).join("");
  return new Response(new TextEncoder().encode(body), { status: 200 });
}

afterEach(() => {
  onCharged(null);
  vi.unstubAllGlobals();
});

describe("onCharged", () => {
  it("reports the cost OpenRouter puts in the final usage frame", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        sseResponse([
          JSON.stringify({ choices: [{ delta: { content: "hi" } }] }),
          JSON.stringify({
            usage: { prompt_tokens: 3, completion_tokens: 1, cost: 0.0004 },
          }),
          "[DONE]",
        ]),
      ),
    );
    const charged: number[] = [];
    onCharged((usd) => charged.push(usd));

    await streamChatCompletion({
      apiKey: "test",
      model: "test/model",
      messages: [{ role: "user", content: "hi" }],
      onDelta: () => {},
    });

    expect(charged).toEqual([0.0004]);
  });
});

describe("Local bridge", () => {
  it.each(["claude-code/sonnet", "codex/test"])(
    "sends %s to the local bridge without the OpenRouter key",
    async (model) => {
      const fetchMock = vi.fn<typeof fetch>(async () =>
        sseResponse([
          JSON.stringify({ choices: [{ delta: { content: "ok" } }] }),
          "[DONE]",
        ]),
      );
      vi.stubGlobal("fetch", fetchMock);
      let text = "";

      await streamChatCompletion({
        apiKey: "sk-or-secret",
        model,
        messages: [{ role: "user", content: "hi" }],
        onDelta: (delta) => (text += delta),
      });

      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe(`${BRIDGE_BASE}/chat/completions`);
      expect(JSON.stringify(init?.headers)).not.toContain("sk-or-secret");
      expect(text).toBe("ok");
    },
  );

  it("lists the bridge's models", async () => {
    const model = {
      id: "claude-code/opus",
      name: "Opus",
      context_length: 1,
      pricing: { prompt: "0", completion: "0" },
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ data: [model] })),
    );
    expect(await fetchBridgeModels()).toEqual([model]);
  });

  it("lists nothing when the bridge is not running", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }),
    );
    expect(await fetchBridgeModels()).toEqual([]);
  });
});

it("allows only subscription completions without an OpenRouter key", async () => {
  const request = vi.fn(async () => sseResponse(["[DONE]"]));
  vi.stubGlobal("fetch", request);
  const options = {
    apiKey: "",
    messages: [{ role: "user" as const, content: "hi" }],
    onDelta: vi.fn(),
  };
  await streamChatCompletion({ ...options, model: "claude-code/haiku" });
  await streamChatCompletion({ ...options, model: "codex/gpt" });
  await expect(
    streamChatCompletion({ ...options, model: "anthropic/claude" }),
  ).rejects.toMatchObject({ kind: "unauthorized" });
  expect(request).toHaveBeenCalledTimes(2);
  expect(request).toHaveBeenCalledWith(
    `${BRIDGE_BASE}/chat/completions`,
    expect.anything(),
  );
});

describe("Claude Code runs that cannot work", () => {
  const options = {
    apiKey: "",
    model: "claude-code/sonnet",
    messages: [{ role: "user" as const, content: "hi" }],
    onDelta: () => {},
  };

  it("says how to start the bridge when it is unreachable", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }),
    );
    await expect(streamChatCompletion(options)).rejects.toMatchObject({
      kind: "network",
      message: expect.stringContaining("pnpm claude-bridge"),
    });
  });

  it("refuses a PDF instead of dropping it", async () => {
    const request = vi.fn();
    vi.stubGlobal("fetch", request);
    await expect(
      streamChatCompletion({
        ...options,
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: "grade" },
              { type: "file", file: { filename: "a.pdf", file_data: "x" } },
            ],
          },
        ],
      }),
    ).rejects.toThrow("cannot read PDFs");
    expect(request).not.toHaveBeenCalled();
  });
});
