"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useAppStore } from "@/store/app-store";
import type { ServiceKey } from "./feature-matrix";
import { recordEntry, type HistoryEntry } from "./history";

/**
 * Saves one run, warning when older ones had to go to make room. Returns the
 * entry, so the page can keep it for export.
 */
export function saveRun(entry: HistoryEntry): HistoryEntry {
  if (recordEntry(entry).shouldWarn) {
    toast.warning("History was trimmed to fit the local storage limit.");
  }
  return entry;
}

/** The history entry this page was opened from, if any. Used up on arrival. */
export function useReopened(tool: ServiceKey): HistoryEntry | null {
  // Read once at mount: it is initial state, not something to sync.
  const [entry] = useState(() => {
    const { reopened } = useAppStore.getState();
    return reopened?.tool === tool ? reopened : null;
  });
  // Consumed, so a later visit to the page starts clean.
  useEffect(() => useAppStore.getState().setReopened(null), []);
  return entry;
}

type RunIdentity = Pick<HistoryEntry, "id" | "createdAt" | "inputs">;

/**
 * Saves a page's results each time they settle, so metrics are complete. One
 * run is one entry: a rerun or an added result updates it in place.
 */
export function useRunHistory<T>({
  tool,
  reopened,
  results,
  settled,
  toSaved,
}: {
  tool: ServiceKey;
  reopened: HistoryEntry | null;
  results: T;
  /** There are results and none of them is still running. */
  settled: boolean;
  /** Defined outside the component, so it stays the same between renders. */
  toSaved: (
    results: T,
    inputs: Record<string, unknown>,
  ) => Pick<HistoryEntry, "outputs" | "models" | "metrics">;
}) {
  const run = useRef<RunIdentity | null>(reopened);
  /** Results already on screen at mount came from history; do not resave them. */
  const [initial] = useState(results);

  useEffect(() => {
    if (!run.current || !settled || results === initial) return;
    const { id, createdAt, inputs } = run.current;
    saveRun({ id, tool, createdAt, inputs, ...toSaved(results, inputs) });
  }, [tool, results, settled, initial, toSaved]);

  return {
    /**
     * Call when a fresh run starts. The inputs are captured here, so a later
     * edit cannot rewrite what history says was run.
     */
    begin(inputs: Record<string, unknown>) {
      run.current = { id: crypto.randomUUID(), createdAt: Date.now(), inputs };
    },
    /** The run on screen, for export. Call only when there are results. */
    current(): HistoryEntry {
      const { id, createdAt, inputs } = run.current!;
      return { id, tool, createdAt, inputs, ...toSaved(results, inputs) };
    },
    /** Call when results are added to the run on screen. */
    extend(change: (inputs: Record<string, unknown>) => object) {
      if (!run.current) return;
      const { inputs } = run.current;
      run.current = {
        ...run.current,
        inputs: { ...inputs, ...change(inputs) },
      };
    },
  };
}
