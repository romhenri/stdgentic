import { describe, expect, it } from "vitest";
import {
  buildEditalMessages,
  parseEditalVerdict,
  rankCriteria,
  type EditalVerdict,
} from "./edital";

describe("buildEditalMessages", () => {
  it("inlines pasted rules and a text proposal file", () => {
    const [message] = buildEditalMessages(
      "",
      { filename: "p.txt", kind: "text", text: "my proposal" },
      "C1 Inovação",
      null,
    );
    expect(typeof message.content).toBe("string");
    expect(message.content).toContain("my proposal");
    expect(message.content).toContain("C1 Inovação");
  });

  it("attaches PDFs as file parts, rules first", () => {
    const [message] = buildEditalMessages(
      "",
      { filename: "p.pdf", kind: "pdf", dataUrl: "data:p" },
      "",
      { filename: "r.pdf", kind: "pdf", dataUrl: "data:r" },
    );
    expect(Array.isArray(message.content)).toBe(true);
    const parts = message.content as {
      type: string;
      file?: { filename: string };
    }[];
    expect(parts.map((p) => p.file?.filename)).toEqual([
      undefined,
      "r.pdf",
      "p.pdf",
    ]);
  });
});

describe("parseEditalVerdict", () => {
  it("reads a fenced verdict and clamps scores", () => {
    const verdict = parseEditalVerdict(
      'Here:\n```json\n{"overall": 120, "summary": "ok", "criteria": [{"name": "Impacto", "score": -5, "comment": "c"}, {"name": 3}], "strengths": ["a"], "errors": ["b"], "suggestions": ["c"]}\n```',
    );
    expect(verdict).toEqual({
      overall: 100,
      summary: "ok",
      criteria: [{ name: "Impacto", score: 0, comment: "c" }],
      strengths: ["a"],
      errors: ["b"],
      suggestions: ["c"],
    });
  });

  it("returns null mid-stream", () => {
    expect(parseEditalVerdict('{"overall": 70, "crit')).toBeNull();
  });
});

describe("rankCriteria", () => {
  const verdict = (criteria: [string, number][]): EditalVerdict => ({
    overall: 0,
    summary: "",
    criteria: criteria.map(([name, score]) => ({ name, score, comment: "" })),
    strengths: [],
    errors: [],
    suggestions: [],
  });

  it("merges names across models and ranks criteria and models", () => {
    const ranked = rankCriteria([
      {
        modelId: "a",
        verdict: verdict([
          ["Inovação", 60],
          ["Viabilidade", 90],
        ]),
      },
      {
        modelId: "b",
        verdict: verdict([
          ["inovacao.", 80],
          ["Viabilidade", 70],
        ]),
      },
    ]);
    expect(ranked.map((r) => [r.name, r.mean, r.spread])).toEqual([
      ["Viabilidade", 80, 20],
      ["Inovação", 70, 20],
    ]);
    expect(ranked[1].scores.map((s) => s.modelId)).toEqual(["b", "a"]);
  });
});
