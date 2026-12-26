import { FALLBACK_MODELS } from "./openrouter/fallback-models";
import { describe, expect, it } from "vitest";
import type { OpenRouterModel } from "./openrouter/types";
import { resolveCuratedModels } from "./curated-models";

const model = (id: string): OpenRouterModel => ({
  id,
  name: id,
  context_length: 1,
  pricing: { prompt: "0", completion: "0" },
});

describe("resolveCuratedModels", () => {
  it("offers seven models from six providers even with the bundled catalog", () => {
    const ids = [...resolveCuratedModels(FALLBACK_MODELS).keys()];
    expect(ids).toHaveLength(7);
    expect(ids).toContain("anthropic/claude-haiku-5.5");
    expect(ids).toContain("openai/gpt-5-nano");
    expect(new Set(ids.map((id) => id.split("/")[0])).size).toBe(6);
  });

  it("prefers the standard route and falls back when unavailable", () => {
    const standard = model("openai/gpt-oss-20b");
    const free = model("openai/gpt-oss-20b:free");
    expect([...resolveCuratedModels([free, standard]).keys()]).toEqual([
      standard.id,
    ]);
    expect([...resolveCuratedModels([free]).keys()]).toEqual([free.id]);
  });

  it("excludes local subscriptions and unrelated models", () => {
    expect(
      resolveCuratedModels([model("codex/test"), model("other/thing")]).size,
    ).toBe(0);
  });
});
