import { MATRIX_SERVICES, serviceKey, type ServiceKey } from "./feature-matrix";
import type { NavItem } from "./nav";
import { STORAGE_KEYS, isQuotaError, readJson, writeJson } from "./storage";

export const HISTORY_LIMIT = 50;

export interface HistoryEntry {
  id: string;
  tool: ServiceKey;
  createdAt: number;
  /** Tool-shaped payloads; localStorage is untrusted, so read them defensively. */
  inputs: Record<string, unknown>;
  outputs: Record<string, unknown>;
  models: string[];
  metrics: Record<string, unknown>;
}

/** Newest first, de-duplicated by id, capped at HISTORY_LIMIT. */
export function addEntry(
  entries: HistoryEntry[],
  entry: HistoryEntry,
): HistoryEntry[] {
  const existing = entries.findIndex((e) => e.id === entry.id);
  if (existing !== -1) {
    const next = entries.slice();
    next[existing] = entry;
    return next;
  }
  return [entry, ...entries].slice(0, HISTORY_LIMIT);
}

/**
 * Persist a newest-first list, shedding the oldest entries one at a time
 * until it fits. Returns what actually got written.
 */
export function writeWithQuotaRetry<T>(
  items: T[],
  write: (items: T[]) => void,
): T[] {
  let candidate = items;
  for (;;) {
    try {
      write(candidate);
      return candidate;
    } catch (error) {
      if (!isQuotaError(error)) throw error;
      if (candidate.length === 0) return candidate;
      candidate = candidate.slice(0, -1);
    }
  }
}

export function loadHistory(): HistoryEntry[] {
  const entries = readJson<HistoryEntry[]>(STORAGE_KEYS.history, []);
  return Array.isArray(entries) ? entries.filter(isEntry) : [];
}

function isEntry(value: Partial<HistoryEntry> | null): value is HistoryEntry {
  return (
    typeof value?.id === "string" &&
    typeof value.inputs === "object" &&
    value.inputs !== null &&
    typeof value.outputs === "object" &&
    value.outputs !== null &&
    typeof value.metrics === "object" &&
    value.metrics !== null &&
    Array.isArray(value.models)
  );
}

/** The service an entry reopens in, or undefined if it no longer exists. */
export function entryService(entry: HistoryEntry): NavItem | undefined {
  const items = MATRIX_SERVICES.flatMap((group) => group.items);
  return entry.tool === "prompted"
    ? items.find((item) => item.href === `/prompted/${entry.inputs.slug}`)
    : items.find((item) => serviceKey(item.href) === entry.tool);
}

/** Inputs that say what a run was about; each service has one of them. */
const PREVIEW_INPUTS = [
  "task",
  "userPrompt",
  "prompt",
  "text",
  "topic",
  "input",
  "resume",
  "proposal",
];

/** One line that tells this run apart from the others in the list. */
export function entryPreview(entry: HistoryEntry): string {
  const { inputs } = entry;
  // An attached file replaces the pasted text.
  const file = inputs.resumeFile ?? inputs.proposalFile;
  const variant = Array.isArray(inputs.variants) ? inputs.variants[0] : null;
  const candidates: unknown[] = [
    (file as { filename?: unknown } | null | undefined)?.filename,
    (variant as { text?: unknown } | null | undefined)?.text,
    ...PREVIEW_INPUTS.map((key) => inputs[key]),
  ];
  for (const value of candidates) {
    if (typeof value !== "string") continue;
    const line = value.replace(/\s+/g, " ").trim();
    if (line) return line.length > 140 ? `${line.slice(0, 139)}…` : line;
  }
  return "(empty)";
}

export function saveHistory(entries: HistoryEntry[]): {
  entries: HistoryEntry[];
  dropped: boolean;
} {
  const written = writeWithQuotaRetry(entries, (items) =>
    writeJson(STORAGE_KEYS.history, items),
  );
  return { entries: written, dropped: written.length < entries.length };
}

/** Warn about a full localStorage once per session, not on every save. */
let warnedAboutQuota = false;

/**
 * Appends one entry to the stored history. Returns true the first time
 * entries had to be shed to make room, so the caller warns exactly once.
 */
export function recordEntry(entry: HistoryEntry): { shouldWarn: boolean } {
  const before = loadHistory();
  const { entries, dropped } = saveHistory(addEntry(before, entry));
  // One run too big to store at all must not wipe the ones already saved.
  if (entries.length === 0) saveHistory(before);
  if (!dropped || warnedAboutQuota) return { shouldWarn: false };
  warnedAboutQuota = true;
  return { shouldWarn: true };
}
