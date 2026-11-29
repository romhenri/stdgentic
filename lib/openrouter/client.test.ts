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

describe("Claude Code bridge", () => {
  it("sends claude-code models to the local bridge without the OpenRouter key", async () => {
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
      model: "claude-code/sonnet",
      messages: [{ role: "user", content: "hi" }],
      onDelta: (delta) => (text += delta),
    });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${BRIDGE_BASE}/chat/completions`);
    expect(JSON.stringify(init?.headers)).not.toContain("sk-or-secret");
    expect(text).toBe("ok");
  });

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
