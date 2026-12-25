import { describe, expect, it } from "vitest";
import type { HistoryEntry } from "./history";
import {
  chainsToSaved,
  columnsToSaved,
  docToSaved,
  savedAttempts,
  savedCalls,
  savedChains,
  savedColumns,
  savedDoc,
  savedPeople,
  savedTurns,
  savedVerbosity,
  type Chain,
} from "./saved-runs";
import type { ColumnRun } from "./use-model-runs";

/** What a payload looks like once it has been through localStorage. */
function stored(change: Partial<HistoryEntry>): HistoryEntry {
  const entry: HistoryEntry = {
    id: "a",
    tool: "compare",
    createdAt: 1,
    inputs: {},
    outputs: {},
    models: [],
    metrics: {},
    ...change,
  };
  return JSON.parse(JSON.stringify(entry));
}

const RUN: ColumnRun = {
  modelId: "a/b",
  status: "error",
  text: "partial",
  error: "Slow down",
  errorKind: "rate_limited",
  ttftMs: 12,
  totalMs: 34,
  usage: { prompt_tokens: 1, completion_tokens: 2 } as ColumnRun["usage"],
};

describe("columns", () => {
  it("come back as they were", () => {
    expect(savedColumns(stored(columnsToSaved([RUN])))).toEqual([RUN]);
  });

  it("open from entries saved before every service had history", () => {
    const old = stored({
      outputs: {
        responses: [
          { modelId: "a/b", text: "hi", status: "done", error: null },
        ],
      },
    });
    expect(savedColumns(old)).toEqual([
      {
        modelId: "a/b",
        status: "done",
        text: "hi",
        error: null,
        errorKind: null,
        ttftMs: null,
        totalMs: null,
        usage: null,
      },
    ]);
  });
});

describe("chains", () => {
  it("come back as they were", () => {
    const chain: Chain = {
      source: "hi",
      hops: [{ from: "English", to: "Japanese" }],
      texts: ["yo"],
      calls: [
        {
          modelId: "a/b",
          ttftMs: 1,
          totalMs: 2,
          usage: { prompt_tokens: 3, completion_tokens: 4 },
        },
      ],
      running: false,
      error: null,
    };
    expect(savedChains(stored(chainsToSaved({ "a/b": chain })))).toEqual({
      "a/b": chain,
    });
  });
});

describe("files", () => {
  it("keeps the text of a text file", () => {
    const doc = { filename: "a.md", kind: "text", text: "hi" } as const;
    expect(savedDoc(docToSaved(doc))).toEqual({ doc, missing: null });
  });

  it("keeps only the name of a PDF or a very long text", () => {
    const pdf = docToSaved({
      filename: "a.pdf",
      kind: "pdf",
      dataUrl: "data:",
    });
    expect(JSON.stringify(pdf)).not.toContain("data:");
    expect(savedDoc(pdf)).toEqual({ doc: null, missing: "a.pdf" });
    const long = "x".repeat(300_000);
    expect(
      savedDoc(docToSaved({ filename: "a.txt", kind: "text", text: long })),
    ).toEqual({ doc: null, missing: "a.txt" });
  });
});

describe("corrupt entries", () => {
  it("read as empty instead of crashing the page", () => {
    const bad = stored({
      inputs: { people: "x" },
      metrics: { calls: [null, { modelId: 1 }] },
      outputs: { responses: 1, chains: [null], attempts: {}, turns: "x" },
    });
    expect(savedColumns(bad)).toEqual([]);
    expect(savedChains(bad)).toEqual({});
    expect(savedCalls(bad.metrics.calls)).toEqual([]);
    expect(savedAttempts(bad)).toEqual([]);
    expect(savedTurns(bad)).toEqual([]);
    expect(savedPeople(bad)).toEqual([]);
    expect(savedVerbosity("nope")).toBe(null);
  });
});
