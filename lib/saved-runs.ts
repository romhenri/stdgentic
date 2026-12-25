/**
 * Turns results into history payloads and back. localStorage is untrusted
 * input, so everything read back is checked field by field.
 */
import type { Participant, Turn } from "./agents";
import type { Hop } from "./backtranslate";
import type { CallMetrics } from "./call-metrics";
import type { EditalDoc } from "./edital";
import type { HistoryEntry } from "./history";
import type { Attempt } from "./judge";
import { DEFAULT_LANGUAGE } from "./languages";
import type { OpenRouterErrorKind, TokenUsage } from "./openrouter/types";
import type { ColumnRun, RunStatus } from "./use-model-runs";
import { VERBOSITY_STYLES, type VerbosityId } from "./verbosity";

type Saved = Pick<HistoryEntry, "outputs" | "models" | "metrics">;

export function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

export function num(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

export function records(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value)
    ? value.filter((item) => typeof item === "object" && item !== null)
    : [];
}

export function savedVerbosity(value: unknown): VerbosityId | null {
  return VERBOSITY_STYLES.find((style) => style.id === value)?.id ?? null;
}

/** A reopened run keeps its own language, even none; a new one has the default. */
export function savedLanguage(
  inputs: Record<string, unknown> | undefined,
): string {
  return inputs ? str(inputs.language) : DEFAULT_LANGUAGE;
}

/** Results shown in ResponseColumns: one per model, variant or temperature. */
export function columnsToSaved(runs: ColumnRun[]): Saved {
  return {
    outputs: {
      responses: runs.map((r) => ({
        modelId: r.modelId,
        text: r.text,
        status: r.status,
        error: r.error,
        errorKind: r.errorKind,
      })),
    },
    models: runs.map((r) => r.modelId),
    metrics: {
      perModel: runs.map((r) => ({
        modelId: r.modelId,
        ttftMs: r.ttftMs,
        totalMs: r.totalMs,
        usage: r.usage,
      })),
    },
  };
}

/** For services whose columns are not models but share the one in the inputs. */
export function oneModelToSaved(
  runs: ColumnRun[],
  inputs: Record<string, unknown>,
): Saved {
  return { ...columnsToSaved(runs), models: [str(inputs.model)] };
}

const SETTLED: readonly RunStatus[] = ["done", "error", "cancelled"];

function savedUsage(value: unknown): TokenUsage | null {
  const usage = value as TokenUsage | null | undefined;
  return typeof usage?.prompt_tokens === "number" &&
    typeof usage.completion_tokens === "number"
    ? usage
    : null;
}

/** What each call took. Runs saved before this was recorded have none. */
export function savedCalls(value: unknown): CallMetrics[] {
  return records(value).flatMap((call) => {
    const modelId = str(call.modelId);
    if (!modelId) return [];
    return [
      {
        modelId,
        ttftMs: typeof call.ttftMs === "number" ? call.ttftMs : null,
        totalMs: typeof call.totalMs === "number" ? call.totalMs : null,
        usage: savedUsage(call.usage),
      },
    ];
  });
}

export function savedColumns(entry: HistoryEntry | null): ColumnRun[] {
  if (!entry) return [];
  const metrics = records(entry.metrics.perModel);
  return records(entry.outputs.responses).flatMap((response) => {
    const modelId = str(response.modelId);
    if (!modelId) return [];
    const measured = metrics.find((m) => m.modelId === modelId);
    return [
      {
        modelId,
        status: SETTLED.find((s) => s === response.status) ?? "done",
        text: str(response.text),
        error: str(response.error) || null,
        errorKind: (str(response.errorKind) ||
          null) as OpenRouterErrorKind | null,
        ttftMs: typeof measured?.ttftMs === "number" ? measured.ttftMs : null,
        totalMs:
          typeof measured?.totalMs === "number" ? measured.totalMs : null,
        usage: savedUsage(measured?.usage),
      },
    ];
  });
}

/** One model's translation chain, as the backtranslate page shows it. */
export interface Chain {
  /** The text it started from, so later edits do not change the result. */
  source: string;
  hops: Hop[];
  /** texts[i] is the output of hop i; the last one may still be streaming. */
  texts: string[];
  /** What each hop took, in order. */
  calls: CallMetrics[];
  running: boolean;
  error: string | null;
}

export function chainsToSaved(chains: Record<string, Chain>): Saved {
  return {
    outputs: {
      chains: Object.entries(chains).map(([modelId, chain]) => ({
        modelId,
        source: chain.source,
        hops: chain.hops,
        texts: chain.texts,
        error: chain.error,
      })),
    },
    models: Object.keys(chains),
    metrics: {
      perModel: Object.entries(chains).map(([modelId, { calls }]) => ({
        modelId,
        calls,
      })),
    },
  };
}

export function savedChains(entry: HistoryEntry | null): Record<string, Chain> {
  const metrics = records(entry?.metrics.perModel);
  return Object.fromEntries(
    records(entry?.outputs.chains).flatMap((chain) => {
      const modelId = str(chain.modelId);
      const hops = records(chain.hops).map((hop) => ({
        from: str(hop.from),
        to: str(hop.to),
      }));
      if (!modelId || hops.length === 0) return [];
      return [
        [
          modelId,
          {
            source: str(chain.source),
            hops,
            texts: strings(chain.texts),
            calls: savedCalls(
              metrics.find((m) => m.modelId === modelId)?.calls,
            ),
            running: false,
            error: str(chain.error) || null,
          },
        ],
      ];
    }),
  );
}

export function savedAttempts(entry: HistoryEntry | null): Attempt[] {
  return records(entry?.outputs.attempts).map((attempt) => {
    const [judgment] = records([attempt.judgment]);
    return {
      text: str(attempt.text),
      judgment: judgment
        ? {
            score: num(judgment.score, 0),
            pass: judgment.pass === true,
            feedback: str(judgment.feedback),
          }
        : null,
      calls: savedCalls(attempt.calls),
    };
  });
}

export function savedTurns(entry: HistoryEntry | null): Turn[] {
  return records(entry?.outputs.turns).map((turn) => ({
    speaker: num(turn.speaker, 0),
    text: str(turn.text),
    calls: savedCalls(turn.calls),
  }));
}

export function savedPeople(entry: HistoryEntry | null): Participant[] {
  return records(entry?.inputs.people).map((person) => ({
    modelId: str(person.modelId) || null,
    role: str(person.role),
  }));
}

/** A text file longer than this would crowd other runs out of localStorage. */
const MAX_DOC_CHARS = 200_000;

/** PDFs do not fit in localStorage, so only their name is kept. */
export function docToSaved(doc: EditalDoc | null) {
  if (!doc) return null;
  return {
    filename: doc.filename,
    text:
      doc.kind === "text" && doc.text.length <= MAX_DOC_CHARS ? doc.text : null,
  };
}

/** `missing` names a file the run used that history could not keep. */
export function savedDoc(value: unknown): {
  doc: EditalDoc | null;
  missing: string | null;
} {
  const [saved] = records([value]);
  const filename = str(saved?.filename);
  if (!filename) return { doc: null, missing: null };
  return typeof saved.text === "string"
    ? { doc: { filename, kind: "text", text: saved.text }, missing: null }
    : { doc: null, missing: filename };
}
