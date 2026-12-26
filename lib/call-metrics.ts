/**
 * Time, tokens and cost for services that show something other than a
 * ResponseColumn: a chain, a loop or a talk makes several calls per run, so
 * these add up.
 */
import { estimateCost, formatUsd } from "./cost";
import {
  isBridgeModel,
  isOllamaModel,
  streamChatCompletion,
  type StreamChatOptions,
} from "./openrouter/client";
import type { OpenRouterModel, TokenUsage } from "./openrouter/types";

/** What one model call took. */
export interface CallMetrics {
  modelId: string;
  /** Time to first token, ms. Null when no token arrived. */
  ttftMs: number | null;
  /** Wall time from request to stream end, ms. */
  totalMs: number | null;
  /** Null when the call stopped before its last frame, which carries it. */
  usage: TokenUsage | null;
}

type Catalog = Map<string, OpenRouterModel>;

/** streamChatCompletion, reporting what the call took even when it fails. */
export async function measureCompletion(
  options: StreamChatOptions,
  report: (metrics: CallMetrics) => void,
): Promise<void> {
  const startedAt = performance.now();
  let ttftMs: number | null = null;
  let usage: TokenUsage | null = null;
  try {
    await streamChatCompletion({
      ...options,
      onDelta: (text) => {
        ttftMs ??= performance.now() - startedAt;
        options.onDelta(text);
      },
      onUsage: (next) => {
        usage = next;
        options.onUsage?.(next);
      },
    });
  } finally {
    report({
      modelId: options.model,
      ttftMs,
      totalMs: performance.now() - startedAt,
      usage,
    });
  }
}

const formatMs = (ms: number) =>
  ms < 10_000 ? `${Math.round(ms)}ms` : `${(ms / 1000).toFixed(1)}s`;

/** Calls run one after another, so their times add up. */
export function timeLabel(calls: CallMetrics[]): string {
  const times = calls.flatMap((call) => call.totalMs ?? []);
  return times.length > 0 ? formatMs(times.reduce((a, b) => a + b, 0)) : "–";
}

export function firstTokenLabel(call: CallMetrics): string {
  return call.ttftMs === null ? "–" : formatMs(call.ttftMs);
}

/** Prompt / completion. "≥" marks a sum that some call is missing from. */
export function tokensLabel(calls: CallMetrics[]): string {
  const usages = calls.flatMap((call) => call.usage ?? []);
  if (usages.length === 0) return "–";
  const prompt = usages.reduce((sum, u) => sum + u.prompt_tokens, 0);
  const completion = usages.reduce((sum, u) => sum + u.completion_tokens, 0);
  const least = usages.length < calls.length ? "≥ " : "";
  return `${least}${prompt}/${completion}`;
}

/**
 * Estimated cost of the calls that bill per token. "≥" marks a sum that some
 * call is missing from, because its usage or its price is unknown.
 */
export function costLabel(calls: CallMetrics[], byId: Catalog): string {
  const billed = calls.filter((call) => !isBridgeModel(call.modelId));
  if (calls.length > 0 && billed.length === 0) {
    const local = calls.filter((call) => isOllamaModel(call.modelId)).length;
    if (local === calls.length) return "local";
    return local ? "local + subscription" : "subscription";
  }
  const costs = billed.flatMap(
    (call) =>
      estimateCost(byId.get(call.modelId), call.usage ?? undefined) ?? [],
  );
  if (costs.length === 0) return formatUsd(null);
  const least = costs.length < billed.length ? "≥ " : "";
  return least + formatUsd(costs.reduce((a, b) => a + b, 0));
}

/** All three on one line, for a single step or an exported file. */
export function metricsSummary(calls: CallMetrics[], byId: Catalog): string {
  return [
    timeLabel(calls),
    `${tokensLabel(calls)} tokens`,
    costLabel(calls, byId),
  ].join(" · ");
}
