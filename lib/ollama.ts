import type { StreamChatOptions } from "./openrouter/client";
import { OpenRouterError, type OpenRouterModel } from "./openrouter/types";

const base = "http://127.0.0.1:11434/api";
type Tag = {
  name: string;
  remote_host?: string;
  remote_model?: string;
  capabilities?: string[];
};

export async function ollamaModels(
  signal?: AbortSignal,
): Promise<OpenRouterModel[]> {
  const timeout = AbortSignal.timeout(3000);
  const response = await fetch(base + "/tags", {
    redirect: "error",
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!response.ok) throw new Error("Ollama unavailable");
  const { models }: { models: Tag[] } = await response.json();
  return models
    .filter(
      (m) =>
        !m.remote_host &&
        !m.remote_model &&
        !/(:|-|@)cloud$/i.test(m.name) &&
        (!m.capabilities || m.capabilities.includes("completion")),
    )
    .map(({ name }) => ({
      id: "ollama/" + name,
      name: "Ollama: " + name,
      context_length: null,
      pricing: { prompt: "0", completion: "0" },
    }));
}

export async function streamOllama({
  model,
  messages,
  temperature,
  maxTokens,
  signal,
  onDelta,
  onUsage,
}: Omit<StreamChatOptions, "apiKey">) {
  try {
    // Recheck saved runs before sending any conversation content.
    if (!(await ollamaModels(signal)).some((m) => m.id === model))
      throw new OpenRouterError(
        "unknown",
        "This model is not installed locally. Check ollama list and refresh the picker.",
      );
    const response = await fetch(base + "/chat", {
      method: "POST",
      signal,
      redirect: "error",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: model.slice("ollama/".length),
        stream: true,
        think: false,
        messages: messages.map(({ role, content }) => ({
          role,
          content:
            typeof content === "string"
              ? content
              : content
                  .filter((p) => p.type === "text")
                  .map((p) => p.text)
                  .join("\n"),
        })),
        options: { temperature, num_predict: maxTokens },
      }),
    });
    if (!response.ok || !response.body) {
      const details = await response.json().catch(() => null);
      throw new OpenRouterError(
        "unknown",
        details?.error || "Ollama returned HTTP " + response.status,
      );
    }
    const reader = response.body
      .pipeThrough(new TextDecoderStream())
      .getReader();
    let buffer = "";
    try {
      while (true) {
        const { done, value } = await reader.read();
        const lines = (buffer + (value ?? "")).split("\n");
        buffer = done ? "" : (lines.pop() ?? "");
        for (const line of lines) {
          if (!line.trim()) continue;
          const frame = JSON.parse(line);
          if (frame.error) throw new OpenRouterError("unknown", frame.error);
          if (frame.message?.content) onDelta(frame.message.content);
          if (frame.done) {
            onUsage?.({
              prompt_tokens: frame.prompt_eval_count ?? 0,
              completion_tokens: frame.eval_count ?? 0,
            });
            return;
          }
        }
        if (done)
          throw new OpenRouterError(
            "network",
            "Ollama closed the stream before finishing.",
          );
      }
    } finally {
      reader.cancel().catch(() => {});
    }
  } catch (error) {
    if (signal?.aborted) throw new OpenRouterError("aborted", "Cancelled.");
    if (error instanceof OpenRouterError) throw error;
    throw new OpenRouterError(
      "network",
      "Could not reach Ollama on port 11434. Start Ollama or run ollama serve.",
    );
  }
}
