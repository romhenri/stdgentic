import { describe, expect, it } from "vitest";
import {
  buildGeneratorPrompt,
  extractFencedPrompt,
  mergeDetails,
} from "./generator";

describe("buildGeneratorPrompt", () => {
  it("names the target model so the output is tuned to it", () => {
    const prompt = buildGeneratorPrompt({
      task: "summarise support tickets",
      promptStyle: "system prompt",
      targetModel: "anthropic/claude-haiku-4.5",
    });
    expect(prompt).toContain("anthropic/claude-haiku-4.5");
  });

  it("omits the details when they were left blank", () => {
    const prompt = buildGeneratorPrompt({
      task: "summarise support tickets",
      promptStyle: "user prompt",
      details: "   ",
    });
    expect(prompt).not.toContain("Details to respect");
  });

  it("includes the details that were filled in", () => {
    const prompt = buildGeneratorPrompt({
      task: "summarise support tickets",
      promptStyle: "user prompt",
      details: "B2B SaaS helpdesk, under 200 words",
    });
    expect(prompt).toContain("B2B SaaS helpdesk, under 200 words");
  });
});

describe("mergeDetails", () => {
  it("keeps every field of a run saved with separate fields", () => {
    expect(
      mergeDetails({
        context: "B2B helpdesk",
        outputFormat: "JSON",
        constraints: "be brief",
      }),
    ).toBe("B2B helpdesk\n\nOutput format: JSON\n\nConstraints: be brief");
  });

  it("returns details saved by the current form unchanged", () => {
    expect(
      mergeDetails({ context: "B2B, JSON", outputFormat: "", constraints: "" }),
    ).toBe("B2B, JSON");
  });
});

describe("extractFencedPrompt", () => {
  it("returns just the contents of a closed fence", () => {
    expect(
      extractFencedPrompt("blah\n```text\nthe prompt\n```\ntrailing"),
    ).toBe("the prompt");
  });

  it("returns what has arrived so far while the fence is still open", () => {
    expect(extractFencedPrompt("```text\nhalf of the pro")).toBe(
      "half of the pro",
    );
  });

  it("falls back to the raw text when the model ignored the fence", () => {
    expect(extractFencedPrompt("  no fence here  ")).toBe("no fence here");
  });

  it("handles a fence with no language tag", () => {
    expect(extractFencedPrompt("```\nthe prompt\n```")).toBe("the prompt");
  });
});
