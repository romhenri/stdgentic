import { describe, expect, it } from "vitest";
import {
  runFilename,
  runToJson,
  runToMarkdown,
  type ExportableRun,
} from "./run-export";

const NO_CATALOG = new Map();

function run(
  tool: ExportableRun["tool"],
  inputs: Record<string, unknown>,
  outputs: Record<string, unknown>,
): ExportableRun {
  return { tool, createdAt: 0, inputs, outputs, models: ["a/b"], metrics: {} };
}

const markdown = (value: ExportableRun) => runToMarkdown(value, NO_CATALOG);
const json = (value: ExportableRun) => JSON.parse(runToJson(value, NO_CATALOG));

const response = (modelId: string, text: string) => ({
  modelId,
  text,
  status: "done",
  error: null,
});

describe("run export", () => {
  it("puts each variant's own prompt beside its answer", () => {
    const value = run(
      "experiment",
      {
        model: "a/b",
        temperature: "0",
        verbosity: "tldr",
        variants: [
          { id: 1, text: "first prompt" },
          { id: 3, text: "third prompt" },
        ],
      },
      {
        responses: [
          response("variant-1", "one"),
          response("variant-3", "three"),
        ],
      },
    );
    const text = markdown(value);
    expect(text).toContain("- Writing style: TL;DR");
    expect(text).toMatch(/## Variant 3[^#]*third prompt[^#]*three/);
    expect(json(value).results[1]).toMatchObject({
      label: "Variant 3",
      modelId: "a/b",
      prompt: "third prompt",
      output: "three",
    });
  });

  it("names temperature columns by temperature and keeps the model", () => {
    const value = run(
      "temperature",
      { model: "a/b", prompt: "hi" },
      { responses: [response("0.7", "hello")] },
    );
    expect(markdown(value)).toContain("## T = 0.7\n\n`a/b` · done");
    expect(json(value).results[0]).toMatchObject({
      temperature: 0.7,
      modelId: "a/b",
    });
  });

  it("spells out resume scores and falls back to the raw reply", () => {
    const verdict = '{"score":80,"summary":"Good","strengths":["x"],"gaps":[]}';
    const value = run(
      "ats",
      { resume: "", resumeFile: { filename: "cv.pdf" }, job: "dev" },
      { responses: [response("a/b", verdict), response("c/d", "no json")] },
    );
    const text = markdown(value);
    expect(text).toContain("File: cv.pdf");
    expect(text).toContain("**80/100 average**");
    expect(text).toContain("**80/100** Good");
    expect(text).toContain("no json");
    expect(json(value).results[0].verdict.score).toBe(80);
    expect(json(value).results[1]).not.toHaveProperty("verdict");
  });

  it("spells out edital scores per criterion", () => {
    const verdict =
      '{"overall":70,"summary":"Ok","criteria":[{"name":"Mérito","score":60,"comment":"Vago"}],"strengths":[],"errors":["No budget"],"suggestions":[]}';
    const text = markdown(
      run(
        "edital",
        {
          proposal: "p",
          rulesFile: { filename: "rules.md", text: "the rules" },
        },
        { responses: [response("a/b", verdict)] },
      ),
    );
    expect(text).toContain("the rules");
    expect(text).toContain("- Mérito: 60/100, spread 0");
    expect(text).toContain("- Mérito: 60/100. Vago");
    expect(text).toContain("- No budget");
  });

  it("lists each translation step, and why a chain stopped", () => {
    const text = markdown(
      run(
        "backtranslate",
        { text: "hi", langA: "English", langB: "French", rounds: 1 },
        {
          chains: [
            {
              modelId: "a/b",
              source: "hi",
              hops: [
                { from: "English", to: "French" },
                { from: "French", to: "English" },
              ],
              texts: ["salut"],
              error: "Cancelled.",
            },
          ],
        },
      ),
    );
    expect(text).toContain("### 1. English to French\n\nsalut");
    expect(text).not.toContain("### 2.");
    expect(text).toContain("> Error: Cancelled.");
  });

  it("lets the min score decide a pass, as the page does", () => {
    const value = run(
      "judge",
      { task: "t", requirement: "r", minScore: "90" },
      {
        attempts: [
          { text: "try", judgment: { score: 85, pass: true, feedback: "f" } },
        ],
      },
    );
    expect(markdown(value)).toContain("**85/100 fail**");
    expect(json(value).attempts[0].judgment.pass).toBe(false);
  });

  it("writes a debate with its verdict, and no judge for other talks", () => {
    const inputs = {
      topic: "cats",
      rounds: 1,
      judgeModel: "j/k",
      people: [
        { modelId: "a/b", role: "Pro. Argue." },
        { modelId: "c/d", role: "Con. Argue." },
      ],
    };
    const turns = [
      { speaker: 0, text: "yes" },
      { speaker: 1, text: "no" },
    ];
    const verdict =
      '{"scores":[{"agent":1,"score":8,"reason":"clear"},{"agent":2,"score":5,"reason":"weak"}],"winner":1,"summary":"Better."}';
    const debate = markdown(run("debate", inputs, { turns, verdict }));
    expect(debate).toContain("## 2. Agent 2 (Con)\n\nno");
    expect(debate).toContain("- Judge: j/k");
    expect(debate).toContain("**Winner: Agent 1 (Pro).** Better.");

    const chat = markdown(run("conversation", inputs, { turns }));
    expect(chat).toContain("## 2. Agent 2\n\nno");
    expect(chat).not.toContain("Judge");
  });

  it("covers prompted services and generated prompts", () => {
    const value = run(
      "prompted",
      { slug: "fun-fact", input: "bees", language: "Portuguese" },
      { text: "Abelhas dançam.", error: null },
    );
    const text = markdown(value);
    expect(text).toMatch(/^# Fun fact/i);
    expect(text).toContain("- Output language: Portuguese");
    expect(text).toContain("## Result\n\nAbelhas dançam.");
    expect(runFilename(value)).toBe("stdgentic-fun-fact");
    expect(
      markdown(run("generate", { task: "t" }, { prompt: "You are" })),
    ).toContain("## Result\n\nYou are");
  });

  it("says what each step and the whole run took", () => {
    const call = (totalMs: number) => ({
      modelId: "a/b",
      ttftMs: 1,
      totalMs,
      usage: { prompt_tokens: 10, completion_tokens: 5 },
    });
    const value: ExportableRun = {
      ...run(
        "conversation",
        { topic: "cats", people: [{ modelId: "a/b", role: "" }] },
        { turns: [{ speaker: 0, text: "yes", calls: [call(100)] }] },
      ),
      metrics: { calls: [call(100), call(200)] },
    };
    const text = markdown(value);
    expect(text).toContain("_100ms · 10/5 tokens · n/a_\n\nyes");
    expect(text).toContain("## Total\n\n_300ms · 20/10 tokens · n/a_");
    expect(json(value).metrics.calls).toHaveLength(2);
  });

  it("keeps a code block in the input from ending its fence", () => {
    const text = markdown(
      run("prompted", { input: "```js\n1\n```" }, { text: "ok" }),
    );
    expect(text).toContain("````text\n```js\n1\n```\n````");
  });
});
