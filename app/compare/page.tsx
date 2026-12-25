"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Play, RotateCw, Sliders, Square } from "lucide-react";
import { ExportMenu } from "@/components/export-menu";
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
import { toJson, toMarkdown } from "@/lib/export";
import { useReopened, useRunHistory } from "@/lib/run-history";
import {
  columnsToSaved,
  savedColumns,
  savedVerbosity,
  str,
  strings,
} from "@/lib/saved-runs";
import { useModelCatalog } from "@/lib/openrouter/models";
import type { ChatMessage } from "@/lib/openrouter/types";
import { useModelRuns, type RunRequest } from "@/lib/use-model-runs";
import { PAGE_CONTAINER } from "@/lib/layout";
import { useAppStore, useDefaultModels } from "@/store/app-store";

export const MIN_MODELS = 1;
export const MAX_MODELS = 6;

export default function ComparePage() {
  return (
    <KeyGate>
      <Compare />
    </KeyGate>
  );
}

function Compare() {
  const apiKey = useAppStore((s) => s.apiKey ?? "");
  const defaultModels = useDefaultModels();
  // Read once at mount: a preset is initial state, not something to sync.
  const [preset] = useState(() => useAppStore.getState().comparePreset);
  const reopened = useReopened("compare");
  const saved = reopened?.inputs;
  const { byId } = useModelCatalog();
  const { runs, busy, start, add, rerun, cancel, cancelAll, remove } =
    useModelRuns(savedColumns(reopened));
  const history = useRunHistory({
    tool: "compare",
    reopened,
    results: runs,
    settled: runs.length > 0 && !busy,
    toSaved: columnsToSaved,
  });

  const [systemPrompt, setSystemPrompt] = useState(
    preset?.systemPrompt ?? str(saved?.systemPrompt),
  );
  const [verbosity, setVerbosity] = useState<VerbosityId | null>(() =>
    savedVerbosity(saved?.verbosity),
  );

  const [userPrompt, setUserPrompt] = useState(
    preset?.userPrompt ?? str(saved?.userPrompt),
  );
  const [models, setModels] = useState<string[]>(() =>
    reopened ? strings(reopened.models) : defaultModels.slice(0, 2),
  );
  const [temperature, setTemperature] = useState(str(saved?.temperature, "1"));
  const [maxTokens, setMaxTokens] = useState(str(saved?.maxTokens));
  const [showAdvanced, setShowAdvanced] = useState(false);
  const syncScroll = useSyncScroll();
  /**
   * The request the columns on screen were run with, captured when the run
   * started. A model added afterwards gets exactly that, so editing the
   * prompt mid-run cannot leave two columns answering different questions.
   */
  const scored = useRef<RunRequest | null>(null);

  // A reopened run goes on with the request its saved inputs describe.
  useEffect(() => {
    if (reopened) scored.current = buildRequest();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Consumed, so a later visit to /compare starts clean.
  useEffect(() => useAppStore.getState().setComparePreset(null), []);

  const parsedTemperature = Number(temperature);
  const parsedMaxTokens = maxTokens.trim() === "" ? null : Number(maxTokens);
  const temperatureValid =
    temperature.trim() !== "" &&
    Number.isFinite(parsedTemperature) &&
    parsedTemperature >= 0 &&
    parsedTemperature <= 2;
  const maxTokensValid =
    parsedMaxTokens === null ||
    (Number.isInteger(parsedMaxTokens) && parsedMaxTokens > 0);

  const canRun =
    userPrompt.trim() !== "" &&
    models.length >= MIN_MODELS &&
    models.length <= MAX_MODELS &&
    temperatureValid &&
    maxTokensValid;

  /** The exact same request every column gets, so the comparison is fair. */
  function buildRequest() {
    const messages: ChatMessage[] = [];
    if (systemPrompt.trim()) {
      messages.push({ role: "system", content: systemPrompt });
    }
    messages.push({ role: "user", content: userPrompt });
    return {
      apiKey,
      messages: withVerbosity(messages, verbosity),
      temperature: parsedTemperature,
      maxTokens: parsedMaxTokens ?? undefined,
    };
  }

  function run() {
    const request = canRun ? buildRequest() : null;
    if (!request) return;
    history.begin({
      systemPrompt,
      userPrompt,
      temperature,
      maxTokens,
      verbosity,
    });
    scored.current = request;
    start(models, request);
  }

  /** Picker changes after a run add or drop one column instead of restarting. */
  function changeModels(next: string[]) {
    setModels(next);
    const request = scored.current;
    if (runs.length === 0 || !request) return;
    for (const modelId of next) {
      if (!runs.some((columnRun) => columnRun.modelId === modelId)) {
        add(modelId, request);
      }
    }
    for (const columnRun of runs) {
      if (!next.includes(columnRun.modelId)) remove(columnRun.modelId);
    }
  }

  const exportData = useMemo(
    () => ({
      systemPrompt,
      userPrompt,
      temperature: parsedTemperature,
      maxTokens: parsedMaxTokens,
      runs,
      byId,
    }),
    [systemPrompt, userPrompt, parsedTemperature, parsedMaxTokens, runs, byId],
  );

  return (
    <main className={`flex flex-1 flex-col gap-8 py-8 ${PAGE_CONTAINER}`}>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_21rem] lg:gap-10">
        <div className="space-y-3">
          <SystemPromptField
            value={systemPrompt}
            onChange={setSystemPrompt}
            onSubmit={run}
          />

          <PromptTextarea
            label="User prompt"
            value={userPrompt}
            onChange={setUserPrompt}
            onSubmit={run}
            required
            rows={8}
            hint="⌘/Ctrl + Enter to run"
            placeholder="The prompt every model will answer."
          />
        </div>

        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label>
              Models{" "}
              <span className="text-muted-foreground font-normal">
                ({models.length} of {MIN_MODELS}–{MAX_MODELS})
              </span>
            </Label>
            <ModelPicker
              mode="multi"
              value={models}
              onChange={changeModels}
              max={MAX_MODELS}
              placeholder="Pick 1 to 6 models"
            />
            {models.length < MIN_MODELS && (
              <p className="text-muted-foreground text-xs">
                Pick at least {MIN_MODELS} model to run.
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowAdvanced((open) => !open)}
            className="text-muted-foreground hover:text-foreground flex items-center gap-1 text-xs"
            aria-expanded={showAdvanced}
          >
            <Sliders className="size-3.5" /> Advanced
          </button>
          {showAdvanced && (
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1.5">
                <Label htmlFor="temperature">Temperature</Label>
                <Input
                  id="temperature"
                  inputMode="decimal"
                  value={temperature}
                  onChange={(e) => setTemperature(e.target.value)}
                  aria-invalid={!temperatureValid}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="max-tokens">Max tokens</Label>
                <Input
                  id="max-tokens"
                  inputMode="numeric"
                  placeholder="provider default"
                  value={maxTokens}
                  onChange={(e) => setMaxTokens(e.target.value)}
                  aria-invalid={!maxTokensValid}
                />
              </div>
              <p className="text-muted-foreground col-span-2 text-xs">
                Applied identically to every model so the comparison is fair.
              </p>
            </div>
          )}

          <VerbosityPicker
            service="compare"
            value={verbosity}
            onChange={setVerbosity}
          />

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Button onClick={run} disabled={!canRun || busy}>
              <Play /> Run
            </Button>
            {busy ? (
              <Button variant="outline" onClick={cancelAll}>
                <Square /> Cancel all
              </Button>
            ) : (
              runs.length > 0 && (
                <Button variant="outline" onClick={run} disabled={!canRun}>
                  <RotateCw /> Rerun all
                </Button>
              )
            )}

            {runs.length > 0 && (
              <ExportMenu
                filename={() => "stdgentic"}
                toMarkdown={() => toMarkdown(exportData)}
                toJson={() => toJson(exportData)}
              />
            )}

            {runs.length > 1 && <SyncScrollToggle {...syncScroll.toggle} />}
          </div>
        </div>
      </div>

      {runs.length === 0 ? (
        <div className="text-muted-foreground rounded-xl border border-dashed p-10 text-center text-sm">
          Pick your models, write a prompt, and hit Run. Every model streams in
          its own column, straight from this app.
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-flow-col sm:auto-cols-[minmax(21rem,1fr)] sm:overflow-x-auto sm:pb-2">
          {runs.map((columnRun) => (
            <ResponseColumn
              key={columnRun.modelId}
              run={columnRun}
              model={byId.get(columnRun.modelId)}
              onRerun={() => {
                if (scored.current) rerun(columnRun.modelId, scored.current);
              }}
              onCancel={() => cancel(columnRun.modelId)}
              onRemove={() => {
                remove(columnRun.modelId);
                // Also drop it from the picker, so Rerun all does not bring
                // the column back.
                setModels((prev) =>
                  prev.filter((id) => id !== columnRun.modelId),
                );
              }}
              {...syncScroll.column}
            />
          ))}
        </div>
      )}
    </main>
  );
}
