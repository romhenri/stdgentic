import type { OpenRouterModel } from "./openrouter/types";

/** Each row offers one comparison point. Prefer the first available route. */
export const CURATED = [
  {
    label: "Long context · coding and document analysis",
    candidates: [
      "deepseek/deepseek-v4.1-flash-1214",
      "deepseek/deepseek-v4-flash-0731",
    ],
  },
  {
    label: "30B mixture of experts · 3B active",
    candidates: ["nvidia/nemotron-3.5-lightning"],
  },
  {
    label: "Mixture of experts · 3.6B active · reasoning",
    candidates: ["openai/gpt-oss-20b", "openai/gpt-oss-20b:free"],
  },
  {
    label: "Claude · 1M context",
    candidates: ["anthropic/claude-haiku-5.5"],
  },
  {
    label: "Low-cost GPT · classification and summaries",
    candidates: ["openai/gpt-5-nano"],
  },
  {
    label: "31B dense · multimodal",
    candidates: ["google/gemma-4-31b-it"],
  },
  {
    label: "9B hybrid · Gated DeltaNet and attention",
    candidates: ["qwen/qwen3.5-9b"],
  },
];

export function resolveCuratedModels(models: readonly OpenRouterModel[]) {
  const available = new Set(models.map((model) => model.id));
  const picks = new Map<string, string>();
  for (const { candidates, label } of CURATED) {
    const id = candidates.find((candidate) => available.has(candidate));
    if (id) picks.set(id, label);
  }
  return picks;
}
