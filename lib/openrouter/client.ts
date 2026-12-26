import { streamOllama } from "../ollama";
import { parseSseBuffer } from "./sse";
import {
  OpenRouterError,
  type ChatMessage,
  type OpenRouterKeyInfo,
  type OpenRouterModel,
  type Plugin,
  type TokenUsage,
} from "./types";

/** The OpenRouter API host. */
export const OPENROUTER_BASE = "https://openrouter.ai/api/v1";

/**
 * The local bridge (`pnpm claude-bridge`) that answers `claude-code/*` models
 * with the Claude Code CLI and `codex/*` models with the Codex CLI. It speaks
 * OpenRouter's wire format. The port and the prefixes must match
 * scripts/claude-bridge.mjs.
 */
export const BRIDGE_BASE = "http://127.0.0.1:4141";

/** The subscription a model runs on, or null when it bills per token. */
export function subscriptionOf(
  modelId: string,
): "Claude Code" | "Codex" | null {
  if (modelId.startsWith("claude-code/")) return "Claude Code";
  if (modelId.startsWith("codex/")) return "Codex";
  return null;
}

export const isOllamaModel = (id: string) => id.startsWith("ollama/");

export const isBridgeModel = (modelId: string) =>
  isOllamaModel(modelId) || subscriptionOf(modelId) !== null;

let costListener: ((usd: number) => void) | null = null;

/**
 * Registers the one listener told what OpenRouter charged for each
 * completion. Every chat call passes through this module, so the app shell
 * subscribes here to total the session's spend.
 */
export function onCharged(listener: ((usd: number) => void) | null): void {
  costListener = listener;
}

/**
 * The headers OpenRouter wants on every call. The catalog is public, so the
 * key is optional there, but attribution headers still go out.
 */
function headers(apiKey?: string): HeadersInit {
  return {
    ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
    // The desktop app's origin is tauri://localhost, which is not a URL
    // OpenRouter can attribute, so only real web origins are sent.
    ...(typeof window !== "undefined" &&
    window.location.protocol.startsWith("http")
      ? { "HTTP-Referer": window.location.origin }
      : {}),
    "X-Title": "stdgentic",
    "Content-Type": "application/json",
  };
}

/** Turns a failed response into an error the UI can phrase for a human. */
async function toError(response: Response): Promise<OpenRouterError> {
  let message = response.statusText || `HTTP ${response.status}`;
  try {
    const body = await response.json();
    if (body?.error?.message) message = body.error.message;
  } catch {
    // Non-JSON error body; the status line is all we have.
  }

  switch (response.status) {
    case 401:
    case 403:
      return new OpenRouterError(
        "unauthorized",
        `Your OpenRouter key was rejected. ${message}`,
        response.status,
      );
    case 402:
      return new OpenRouterError(
        "no_credits",
        `Not enough OpenRouter credits for this request. ${message}`,
        response.status,
      );
    case 429:
      return new OpenRouterError(
        "rate_limited",
        `Rate limited by OpenRouter. Wait a moment and retry. ${message}`,
        response.status,
      );
    default:
      return new OpenRouterError("unknown", message, response.status);
  }
}

function toNetworkError(error: unknown): OpenRouterError {
  if (error instanceof OpenRouterError) return error;
  if (error instanceof DOMException && error.name === "AbortError") {
    return new OpenRouterError("aborted", "Cancelled.");
  }
  return new OpenRouterError(
    "network",
    error instanceof Error ? error.message : "Could not reach openrouter.ai.",
  );
}

/** Validates a pasted key and returns its label and credit info. */
export async function fetchKeyInfo(
  apiKey: string,
  signal?: AbortSignal,
): Promise<OpenRouterKeyInfo> {
  let response: Response;
  try {
    response = await fetch(`${OPENROUTER_BASE}/key`, {
      headers: headers(apiKey),
      signal,
    });
  } catch (error) {
    throw toNetworkError(error);
  }
  if (!response.ok) throw await toError(response);
  const body = await response.json();
  return body.data as OpenRouterKeyInfo;
}

/** The catalog is public, so this works before the user has pasted a key. */
export async function fetchModels(
  signal?: AbortSignal,
  apiKey?: string,
): Promise<OpenRouterModel[]> {
  let response: Response;
  try {
    response = await fetch(`${OPENROUTER_BASE}/models`, {
      headers: headers(apiKey),
      signal,
    });
  } catch (error) {
    throw toNetworkError(error);
  }
  if (!response.ok) throw await toError(response);
  const body = await response.json();
  return (body.data ?? []) as OpenRouterModel[];
}

/**
 * The bridge's models, or none when it is not running: it is optional, so a
 * failure here must never break the catalog.
 */
export async function fetchBridgeModels(
  signal?: AbortSignal,
): Promise<OpenRouterModel[]> {
  try {
    const response = await fetch(`${BRIDGE_BASE}/models`, { signal });
    if (!response.ok) return [];
    const body = await response.json();
    return (body.data ?? []) as OpenRouterModel[];
  } catch {
    return [];
  }
}

export interface StreamChatOptions {
  apiKey: string;
  model: string;
  messages: ChatMessage[];
  temperature?: number;
  maxTokens?: number;
  plugins?: Plugin[];
  signal?: AbortSignal;
  onDelta: (text: string) => void;
  onUsage?: (usage: TokenUsage) => void;
}

interface StreamChunk {
  choices?: Array<{ delta?: { content?: string | null } }>;
  usage?: TokenUsage;
  error?: { message?: string; code?: number };
}

/**
 * Streams one chat completion straight from the browser, calling `onDelta`
 * for each token. Throws an OpenRouterError; `kind: "aborted"` when the
 * caller's AbortController fired.
 */
export async function streamChatCompletion({
  apiKey,
  model,
  messages,
  temperature,
  maxTokens,
  plugins,
  signal,
  onDelta,
  onUsage,
}: StreamChatOptions): Promise<void> {
  if (!apiKey && !isBridgeModel(model)) {
    throw new OpenRouterError(
      "unauthorized",
      "Choose Ollama, Claude Code or Codex or add an OpenRouter key in settings.",
    );
  }
  const bridge = isBridgeModel(model);
  // The bridge only passes text on, so a file would be dropped unnoticed.
  if (
    bridge &&
    messages.some(
      ({ content }) =>
        typeof content !== "string" &&
        content.some((part) => part.type === "file"),
    )
  ) {
    throw new OpenRouterError(
      "unknown",
      `${subscriptionOf(model) ?? "Ollama"} models cannot read PDFs here. Paste the text instead, or pick an OpenRouter model.`,
    );
  }
  if (isOllamaModel(model))
    return streamOllama({
      model,
      messages,
      temperature,
      maxTokens,
      signal,
      onDelta,
      onUsage,
    });
  let response: Response;
  try {
    // The OpenRouter key never goes to the bridge, which has no use for it.
    response = await fetch(
      `${bridge ? BRIDGE_BASE : OPENROUTER_BASE}/chat/completions`,
      {
        method: "POST",
        headers: headers(bridge ? undefined : apiKey),
        signal,
        body: JSON.stringify({
          model,
          messages,
          stream: true,
          stream_options: { include_usage: true },
          ...(temperature === undefined ? {} : { temperature }),
          ...(maxTokens === undefined ? {} : { max_tokens: maxTokens }),
          ...(plugins ? { plugins } : {}),
        }),
      },
    );
  } catch (error) {
    const failure = toNetworkError(error);
    if (bridge && failure.kind === "network") {
      throw new OpenRouterError(
        "network",
        "Could not reach the local bridge. In the browser, run `pnpm claude-bridge` and open the app on port 3000 or 3001. In the desktop app, check that Node.js is installed and reopen it.",
      );
    }
    throw failure;
  }

  if (!response.ok) throw await toError(response);
  if (!response.body) {
    throw new OpenRouterError(
      "network",
      "OpenRouter returned no response body.",
    );
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const { events, rest } = parseSseBuffer(buffer);
      buffer = rest;

      for (const event of events) {
        if (event === "[DONE]") return;
        let chunk: StreamChunk;
        try {
          chunk = JSON.parse(event);
        } catch {
          continue; // Not a frame we understand; the stream carries on.
        }
        if (chunk.error?.message) {
          throw new OpenRouterError("unknown", chunk.error.message);
        }
        const text = chunk.choices?.[0]?.delta?.content;
        if (text) onDelta(text);
        if (chunk.usage) {
          // ponytail: a run cancelled before its last frame bills on
          // OpenRouter but is not counted, since the cost arrives in that frame.
          if (typeof chunk.usage.cost === "number") {
            costListener?.(chunk.usage.cost);
          }
          onUsage?.(chunk.usage);
        }
      }
    }
  } catch (error) {
    throw toNetworkError(error);
  } finally {
    reader.cancel().catch(() => {});
  }
}
