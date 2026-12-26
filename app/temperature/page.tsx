"use client";

import { useState } from "react";
import { Play, Plus, Square } from "lucide-react";
import { RunExportMenu } from "@/components/export-menu";
import { KeyGate } from "@/components/key-gate";
import { ModelPicker } from "@/components/model-picker";
import { VerbosityPicker } from "@/components/verbosity-picker";
import { withVerbosity, type VerbosityId } from "@/lib/verbosity";
import { PromptTextarea } from "@/components/prompt-textarea";
import { SystemPromptField } from "@/components/system-prompt-field";
import { ResponseColumn } from "@/components/response-column";
import { SyncScrollToggle, useSyncScroll } from "@/components/sync-scroll";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PAGE_CONTAINER } from "@/lib/layout";
import { useReopened, useRunHistory } from "@/lib/run-history";
import {
  oneModelToSaved,
  savedColumns,
  savedVerbosity,
  str,
} from "@/lib/saved-runs";
import { subscriptionOf } from "@/lib/openrouter/client";
import { useModelCatalog } from "@/lib/openrouter/models";
import type { ChatMessage } from "@/lib/openrouter/types";
import {
  MAX_TEMPERATURES,
  overlap,
  parseTemperatures,
} from "@/lib/temperature";
import { useModelRuns, type ColumnRun } from "@/lib/use-model-runs";
import { useAppStore, useDefaultModels } from "@/store/app-store";

interface SweepRequest {
  model: string;
  messages: ChatMessage[];
}

/** Column key per temperature; the hook keys runs by it. */
const key = (temperature: number) => String(temperature);

const isActive = (run: ColumnRun) =>
  run.status === "queued" || run.status === "streaming";

/** How close a result is to the first one, once both have finished. */
function overlapNote(run: ColumnRun, base: ColumnRun): string | undefined {
  if (run === base || isActive(run) || isActive(base)) return undefined;
  if (!run.text || !base.text) return undefined;
  const share = Math.round(overlap(base.text, run.text) * 100);
  return `${share}% word overlap with T = ${base.modelId}`;
}

export default function TemperaturePage() {
  return (
    <KeyGate>
      <Temperature />
    </KeyGate>
  );
}

function Temperature() {
  const apiKey = useAppStore((s) => s.apiKey ?? "");
  const defaultModels = useDefaultModels();
  const { byId } = useModelCatalog();
  const reopened = useReopened("temperature");
  const saved = reopened?.inputs;
  const { runs, busy, start, add, rerun, cancel, cancelAll, remove } =
    useModelRuns(savedColumns(reopened));
  const history = useRunHistory({
    tool: "temperature",
    reopened,
    results: runs,
    settled: runs.length > 0 && !busy,
    toSaved: oneModelToSaved,
  });

  const [systemPrompt, setSystemPrompt] = useState(str(saved?.systemPrompt));
  const [prompt, setPrompt] = useState(str(saved?.prompt));
  const [verbosity, setVerbosity] = useState<VerbosityId | null>(() =>
    savedVerbosity(saved?.verbosity),
  );

  const [model, setModel] = useState<string | null>(
    (str(saved?.model) || defaultModels[0]) ?? null,
  );
  const [raw, setRaw] = useState(() =>
    reopened ? runs.map((r) => r.modelId).join(", ") : "0, 0.7, 1.4",
  );
  /** What the results on screen ran with, so a rerun ignores later edits. */
  const [request, setRequest] = useState<SweepRequest | null>(() =>
    reopened && model ? buildRequest(model) : null,
  );

  const syncScroll = useSyncScroll();

  const temperatures = parseTemperatures(raw);
  const canRun =
    prompt.trim() !== "" && model !== null && temperatures.length > 0;
  /** Temperatures typed since the run, which have no result on screen yet. */
  const added = temperatures.filter(
    (t) => !runs.some((r) => r.modelId === key(t)),
  );
  const tooMany = runs.length + added.length > MAX_TEMPERATURES;

  function requestFor(temperature: string, shared: SweepRequest) {
    return { apiKey, ...shared, temperature: Number(temperature) };
  }

  function buildRequest(modelId: string): SweepRequest {
    const messages: ChatMessage[] = [];
    if (systemPrompt.trim()) {
      messages.push({ role: "system", content: systemPrompt });
    }
    messages.push({ role: "user", content: prompt });
    return { model: modelId, messages: withVerbosity(messages, verbosity) };
  }

  function run() {
    if (!canRun || model === null) return;
    const next = buildRequest(model);
    history.begin({ systemPrompt, prompt, model, verbosity });
    setRequest(next);
    start(temperatures.map(key), (k) => requestFor(k, next));
  }

  /** Runs only the new temperatures, on the request the others ran with. */
  function addRuns() {
    if (!request || added.length === 0 || tooMany) return;
    for (const t of added) add(key(t), requestFor(key(t), request));
  }

  return (
    <main className={`flex-1 space-y-4 py-6 ${PAGE_CONTAINER}`}>
      <div className="space-y-3 rounded-xl border p-4">
        <SystemPromptField
          value={systemPrompt}
          onChange={setSystemPrompt}
          onSubmit={run}
        />
        <PromptTextarea
          label="Prompt"
          required
          value={prompt}
          onChange={setPrompt}
          onSubmit={run}
          rows={6}
          placeholder="The prompt to run at every temperature."
        />

        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-64 flex-1 space-y-1.5">
            <Label>Model</Label>
            <ModelPicker
              mode="single"
              value={model}
              onChange={setModel}
              placeholder="Pick a model"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="temps">Temperatures (0 to 2, up to 6)</Label>
            <Input
              id="temps"
              value={raw}
              onChange={(e) => setRaw(e.target.value)}
              className="w-56"
            />
          </div>
        </div>

        {model && subscriptionOf(model) && (
          <p className="text-xs text-amber-400">
            {subscriptionOf(model)} models ignore temperature, so every result
            runs at the same setting. Pick an OpenRouter model for a real sweep.
          </p>
        )}

        <VerbosityPicker
          service="temperature"
          value={verbosity}
          onChange={setVerbosity}
        />

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button onClick={run} disabled={!canRun || busy}>
            <Play /> Sweep
          </Button>
          {runs.length > 0 && (
            <Button
              variant="outline"
              onClick={addRuns}
              disabled={added.length === 0 || tooMany}
            >
              <Plus /> Add new run
            </Button>
          )}
          {busy && (
            <Button variant="outline" onClick={cancelAll}>
              <Square /> Cancel all
            </Button>
          )}
          {runs.length > 0 && (
            <RunExportMenu getRun={history.current} disabled={busy} />
          )}
          {runs.length > 1 && <SyncScrollToggle {...syncScroll.toggle} />}
        </div>
        {runs.length > 0 && (
          <p className="text-muted-foreground text-xs">
            {tooMany
              ? `Up to ${MAX_TEMPERATURES} results fit on screen. Sweep again to start over.`
              : added.length > 0
                ? `Add new run will add T = ${added.join(", ")}, with the same model and prompts as the results below.`
                : "To add a run, type another temperature above."}
          </p>
        )}
      </div>

      {runs.length === 0 ? (
        <div className="text-muted-foreground rounded-xl border border-dashed p-10 text-center text-sm">
          Pick a model and a few temperatures, and see how far the answer drifts
          as randomness goes up.
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-flow-col sm:auto-cols-[minmax(21rem,1fr)] sm:overflow-x-auto sm:pb-2">
          {runs.map((columnRun) => (
            <ResponseColumn
              key={columnRun.modelId}
              run={columnRun}
              model={request ? byId.get(request.model) : undefined}
              label={`T = ${columnRun.modelId}`}
              note={overlapNote(columnRun, runs[0])}
              onRerun={() => {
                if (!request || isActive(columnRun)) return;
                rerun(
                  columnRun.modelId,
                  requestFor(columnRun.modelId, request),
                );
              }}
              onCancel={() => cancel(columnRun.modelId)}
              onRemove={() => remove(columnRun.modelId)}
              {...syncScroll.column}
            />
          ))}
        </div>
      )}
    </main>
  );
}
