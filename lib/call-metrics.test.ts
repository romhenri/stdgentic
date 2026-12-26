import { afterEach, describe, expect, it, vi } from "vitest";
import {
  costLabel,
  measureCompletion,
  timeLabel,
  tokensLabel,
  type CallMetrics,
} from "./call-metrics";
import type { OpenRouterModel } from "./openrouter/types";

const PRICED = {
  id: "a/b",
  name: "B",
  pricing: { prompt: "0.000001", completion: "0.000002" },
} as OpenRouterModel;
const byId = new Map([[PRICED.id, PRICED]]);

const call = (change: Partial<CallMetrics> = {}): CallMetrics => ({
  modelId: "a/b",
  ttftMs: 100,
  totalMs: 6000,
  usage: { prompt_tokens: 1000, completion_tokens: 500 },
  ...change,
});

describe("totals", () => {
  it("add up every call of a run", () => {
    const calls = [call(), call()];
    expect(timeLabel(calls)).toBe("12.0s");
    expect(tokensLabel(calls)).toBe("2000/1000");
    expect(costLabel(calls, byId)).toBe("$0.004");
  });

  it("say so when a cancelled call reported no usage", () => {
    const calls = [call(), call({ usage: null })];
    expect(tokensLabel(calls)).toBe("≥ 1000/500");
    expect(costLabel(calls, byId)).toBe("≥ $0.002");
  });

  it("never invent a cost", () => {
    expect(costLabel([call({ modelId: "x/unknown" })], byId)).toBe("n/a");
    expect(costLabel([], byId)).toBe("n/a");
    const bridge = call({ modelId: "claude-code/sonnet" });
    const local = call({ modelId: "ollama/test" });
    expect(costLabel([local], byId)).toBe("local");
    expect(costLabel([local, bridge], byId)).toBe("local + subscription");
    expect(costLabel([local, call()], byId)).toBe("$0.002");
    expect(costLabel([bridge], byId)).toBe("subscription");
    expect(costLabel([bridge, call()], byId)).toBe("$0.002");
  });
});

describe("measureCompletion", () => {
  afterEach(() => vi.unstubAllGlobals());

  const options = {
    apiKey: "k",
    model: "a/b",
    messages: [],
    onDelta: () => {},
  };

  it("reports the usage of a finished call", async () => {
    const usage = { prompt_tokens: 1, completion_tokens: 2 };
    const body = [
      { choices: [{ delta: { content: "hi" } }] },
      { choices: [], usage },
    ]
      .map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`)
      .join("");
    vi.stubGlobal("fetch", async () => new Response(body));
    const report = vi.fn();
    await measureCompletion(options, report);
    expect(report).toHaveBeenCalledExactlyOnceWith({
      modelId: "a/b",
      ttftMs: expect.any(Number),
      totalMs: expect.any(Number),
      usage,
    });
  });

  it("reports a failed call too, and still throws", async () => {
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 500 }));
    const report = vi.fn();
    await expect(measureCompletion(options, report)).rejects.toThrow();
    expect(report).toHaveBeenCalledWith(
      expect.objectContaining({ ttftMs: null, usage: null }),
    );
  });
});
