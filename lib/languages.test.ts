import { describe, expect, it } from "vitest";
import { withLanguage } from "./languages";
import type { ChatMessage } from "./openrouter/types";

const user: ChatMessage = { role: "user", content: "Oi" };

describe("withLanguage", () => {
  it("adds the language to the system prompt that is there", () => {
    const [system, ...rest] = withLanguage(
      [{ role: "system", content: "You are a judge." }, user],
      " French ",
    );
    expect(system.content).toMatch(/^You are a judge\.\n\nWrite in French,/);
    expect(rest).toEqual([user]);
  });

  it("adds a system prompt when there is none", () => {
    const messages = withLanguage([user], "French");
    expect(messages.map((m) => m.role)).toEqual(["system", "user"]);
  });

  it("changes nothing when no language is chosen", () => {
    expect(withLanguage([user], "  ")).toEqual([user]);
  });
});
