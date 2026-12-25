import type { ChatMessage } from "./openrouter/types";

/** Suggestions for a language field. The field also takes any other language. */
export const LANGUAGES: readonly string[] = [
  "English",
  "Portuguese",
  "Spanish",
  "French",
  "German",
  "Italian",
  "Chinese",
  "Japanese",
];

export const DEFAULT_LANGUAGE = "English";

/**
 * Tells the model which language to answer in, on top of whatever system
 * prompt is there. Returns the input as is when no language is chosen.
 */
export function withLanguage(
  messages: ChatMessage[],
  language: string,
): ChatMessage[] {
  const chosen = language.trim();
  if (!chosen) return messages;
  const rule = `Write in ${chosen}, even if the text you are given is in another language, unless it explicitly asks for a different one. Never translate JSON keys.`;

  const [first, ...rest] = messages;
  if (first?.role === "system" && typeof first.content === "string") {
    return [
      { role: "system", content: `${first.content}\n\n${rule}` },
      ...rest,
    ];
  }
  return [{ role: "system", content: rule }, ...messages];
}
