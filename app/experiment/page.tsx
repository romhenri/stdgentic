"use client";

import { useState } from "react";
import { Play, Plus, RotateCw, Square, X } from "lucide-react";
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
  num,
  oneModelToSaved,
  records,
  savedColumns,
  savedVerbosity,
  str,
} from "@/lib/saved-runs";
import { useModelCatalog } from "@/lib/openrouter/models";
import type { ChatMessage } from "@/lib/openrouter/types";
import { useModelRuns, type RunRequest } from "@/lib/use-model-runs";
import { useAppStore, useDefaultModels } from "@/store/app-store";

const MIN_VARIANTS = 1;
const MAX_VARIANTS = 5;

interface Variant {
  /** Its number on screen, shared by the field and its result column. */
  id: number;
  text: string;
}

/** What every variant of a run shares. */
interface Settings {
  apiKey: string;
  model: string;
  systemPrompt: string;
  verbosity: VerbosityId | null;
  temperature: number;
}

/** Column key per variant; the hook keys runs by it. */
const key = (id: number) => `variant-${id}`;

const renumber = (variants: Variant[]) =>
  variants.map((variant, i) => ({ ...variant, id: i + 1 }));

function buildRequest(text: string, settings: Settings): RunRequest {
  const messages: ChatMessage[] = [];
  if (settings.systemPrompt.trim()) {
    messages.push({ role: "system", content: settings.systemPrompt });
  }
  messages.push({ role: "user", content: text });
  return {
    apiKey: settings.apiKey,
    model: settings.model,
    messages: withVerbosity(messages, settings.verbosity),
    temperature: settings.temperature,
  };
}

const buildRequests = (variants: Variant[], settings: Settings) =>
  Object.fromEntries(
    variants.map((v) => [key(v.id), buildRequest(v.text, settings)]),
  );

function savedVariants(value: unknown): Variant[] {
  return records(value).map((v, i) => ({
    id: num(v.id, i + 1),
    text: str(v.text),
  }));
}

export default function ExperimentPage() {
  return (
    <KeyGate>
      <Experiment />
    </KeyGate>
  );
}

function Experiment() {
  const apiKey = useAppStore((s) => s.apiKey ?? "");
  const defaultModels = useDefaultModels();
  const { byId } = useModelCatalog();
  const reopened = useReopened("experiment");
  const saved = reopened?.inputs;
  const { runs, busy, start, add, rerun, cancel, cancelAll, remove } =
    useModelRuns(savedColumns(reopened));
  const history = useRunHistory({
    tool: "experiment",
    reopened,
    results: runs,
    settled: runs.length > 0 && !busy,
    toSaved: oneModelToSaved,
  });

  const [model, setModel] = useState<string | null>(
    (str(saved?.model) || defaultModels[0]) ?? null,
  );
  const [systemPrompt, setSystemPrompt] = useState(str(saved?.systemPrompt));
  const [verbosity, setVerbosity] = useState<VerbosityId | null>(() =>
    savedVerbosity(saved?.verbosity),
  );

  const [variants, setVariants] = useState<Variant[]>(() => {
    const ran = savedVariants(saved?.variants);
    if (ran.length > 0) return ran;
    return [
      { id: 1, text: "" },
      { id: 2, text: "" },
    ];
  });
  const [temperature, setTemperature] = useState(str(saved?.temperature, "1"));
  /** Settings the columns on screen ran with, which a run added later reuses. */
  const [settings, setSettings] = useState<Settings | null>(() =>
    reopened && model
      ? {
          apiKey,
          model,
          systemPrompt,
          verbosity,
          temperature: Number(temperature),
        }
      : null,
  );
  /** Requests those columns ran with, so a rerun ignores later edits. */
  const [requests, setRequests] = useState<Record<string, RunRequest>>(() =>
    settings ? buildRequests(variants, settings) : {},
  );

  const syncScroll = useSyncScroll();

  const parsedTemperature = Number(temperature);
  const temperatureValid =
    temperature.trim() !== "" &&
    Number.isFinite(parsedTemperature) &&
    parsedTemperature >= 0 &&
    parsedTemperature <= 2;
  const canRun =
    model !== null &&
    temperatureValid &&
    variants.every((variant) => variant.text.trim() !== "");
  const hasRuns = runs.length > 0;
  /** Variants written since the run. A removed column does not count as new. */
  const added = hasRuns ? variants.filter((v) => !(key(v.id) in requests)) : [];
  const tooMany = runs.length + added.length > MAX_VARIANTS;
  const canAdd =
    added.length > 0 && !tooMany && added.every((v) => v.text.trim() !== "");

  function setVariant(id: number, text: string) {
    setVariants((prev) => prev.map((v) => (v.id === id ? { id, text } : v)));
  }

  function addVariant() {
    // Skip the number of any column that ran, even if its field is gone.
    let id = Math.max(...variants.map((v) => v.id)) + 1;
    while (hasRuns && key(id) in requests) id++;
    setVariants([...variants, { id, text: variants.at(-1)?.text ?? "" }]);
  }

  function removeVariant(id: number) {
    const rest = variants.filter((v) => v.id !== id);
    // With results on screen, the numbers must keep matching the columns.
    setVariants(hasRuns ? rest : renumber(rest));
  }

  function run() {
    if (!canRun) return;
    const shared: Settings = {
      apiKey,
      model,
      systemPrompt,
      verbosity,
      temperature: parsedTemperature,
    };
    const numbered = renumber(variants);
    const next = buildRequests(numbered, shared);
    history.begin({
      model,
      systemPrompt,
      verbosity,
      temperature,
      variants: numbered,
    });
    setVariants(numbered);
    setSettings(shared);
    setRequests(next);
    start(Object.keys(next), (k) => next[k]);
  }

  /** Runs only the new variants, on the settings the others ran with. */
  function addRuns() {
    if (!canAdd || !settings) return;
    const next = buildRequests(added, settings);
    history.extend((inputs) => ({
      variants: [...savedVariants(inputs.variants), ...added],
    }));
    setRequests((prev) => ({ ...prev, ...next }));
    for (const [k, request] of Object.entries(next)) add(k, request);
  }

  return (
    <main className={`flex flex-1 flex-col gap-8 py-8 ${PAGE_CONTAINER}`}>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_21rem] lg:gap-10">
        <div className="space-y-3">
          <SystemPromptField
            value={systemPrompt}
            onChange={setSystemPrompt}
            onSubmit={run}
          />

          {variants.map((variant, i) => (
            <div key={variant.id} className="flex items-start gap-2">
              <div className="flex-1">
                <PromptTextarea
                  label={`Variant ${variant.id}`}
                  required
                  value={variant.text}
                  onChange={(text) => setVariant(variant.id, text)}
                  onSubmit={run}
                  rows={4}
                  placeholder={
                    i === 0
                      ? "The baseline prompt."
                      : "The same prompt with one thing changed."
                  }
                />
              </div>
              <Button
                variant="ghost"
                size="icon"
                className="mt-6"
                disabled={variants.length <= MIN_VARIANTS}
                onClick={() => removeVariant(variant.id)}
                aria-label={`Remove variant ${variant.id}`}
              >
                <X />
              </Button>
            </div>
          ))}
          <Button
            variant="outline"
            size="sm"
            disabled={variants.length >= MAX_VARIANTS}
            onClick={addVariant}
          >
            <Plus /> Add variant
          </Button>
        </div>

        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label>Model</Label>
            <ModelPicker
              mode="single"
              value={model}
              onChange={setModel}
              placeholder="Pick a model"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="temperature">Temperature</Label>
            <Input
              id="temperature"
              inputMode="decimal"
              value={temperature}
              onChange={(e) => setTemperature(e.target.value)}
              aria-invalid={!temperatureValid}
              className="w-24"
            />
            <p className="text-muted-foreground text-xs">
              Same model and settings for every variant, so only the prompt
              changes. Use 0 to cut out sampling noise.
            </p>
          </div>

          <VerbosityPicker
            service="experiment"
            value={verbosity}
            onChange={setVerbosity}
          />

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Button onClick={run} disabled={!canRun || busy}>
              <Play /> Run
            </Button>
            {hasRuns && (
              <Button variant="outline" onClick={addRuns} disabled={!canAdd}>
                <Plus /> Add new run
              </Button>
            )}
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
            {hasRuns && (
              <RunExportMenu getRun={history.current} disabled={busy} />
            )}
            {runs.length > 1 && <SyncScrollToggle {...syncScroll.toggle} />}
          </div>
          {hasRuns && (
            <p className="text-muted-foreground text-xs">
              {tooMany
                ? `Up to ${MAX_VARIANTS} results fit on screen. Remove a column first.`
                : added.length > 0
                  ? `Add new run will add variant ${added.map((v) => v.id).join(", ")}, with the same model and settings as the results below.`
                  : "To add a run, add a variant first."}
            </p>
          )}
        </div>
      </div>

      {runs.length === 0 ? (
        <div className="text-muted-foreground rounded-xl border border-dashed p-10 text-center text-sm">
          Write 1 to 5 versions of a prompt, pick one model, and see what each
          change does to the answer.
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-flow-col sm:auto-cols-[minmax(21rem,1fr)] sm:overflow-x-auto sm:pb-2">
          {runs.map((columnRun) => {
            const request = requests[columnRun.modelId];
            return (
              <ResponseColumn
                key={columnRun.modelId}
                run={columnRun}
                model={request?.model ? byId.get(request.model) : undefined}
                label={columnRun.modelId.replace("variant-", "Variant ")}
                onRerun={() => request && rerun(columnRun.modelId, request)}
                onCancel={() => cancel(columnRun.modelId)}
                onRemove={() => remove(columnRun.modelId)}
                {...syncScroll.column}
              />
            );
          })}
        </div>
      )}
    </main>
  );
}
