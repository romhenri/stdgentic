"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, Play, RotateCw, Square } from "lucide-react";
import { CopyButton } from "@/components/copy-button";
import { RunExportMenu } from "@/components/export-menu";
import { KeyGate } from "@/components/key-gate";
import { ModelPicker } from "@/components/model-picker";
import { PromptTextarea } from "@/components/prompt-textarea";
import { RunMetrics } from "@/components/run-metrics";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { buildTranslatePrompt, planHops, type Hop } from "@/lib/backtranslate";
import { measureCompletion } from "@/lib/call-metrics";
import { useReopened, useRunHistory } from "@/lib/run-history";
import {
  chainsToSaved,
  num,
  savedChains,
  str,
  strings,
  type Chain,
} from "@/lib/saved-runs";
import { PAGE_CONTAINER } from "@/lib/layout";
import { useModelCatalog } from "@/lib/openrouter/models";
import { OpenRouterError } from "@/lib/openrouter/types";
import { useAppStore, useDefaultModels } from "@/store/app-store";

const MAX_MODELS = 6;
const MAX_ROUNDS = 5;
const LANGUAGES = [
  "English",
  "Spanish",
  "French",
  "German",
  "Italian",
  "Portuguese",
  "Dutch",
  "Russian",
  "Arabic",
  "Hindi",
  "Chinese",
  "Japanese",
  "Korean",
  "Turkish",
  "Swahili",
];

export default function BacktranslatePage() {
  return (
    <KeyGate>
      <Backtranslate />
    </KeyGate>
  );
}

function Backtranslate() {
  const apiKey = useAppStore((s) => s.apiKey ?? "");
  const defaultModels = useDefaultModels();
  const { byId } = useModelCatalog();

  const reopened = useReopened("backtranslate");
  const saved = reopened?.inputs;

  const [text, setText] = useState(str(saved?.text));
  const [langA, setLangA] = useState(str(saved?.langA, "English"));
  const [langB, setLangB] = useState(str(saved?.langB, "Japanese"));
  const [rounds, setRounds] = useState(num(saved?.rounds, 2));
  const [models, setModels] = useState<string[]>(() =>
    reopened ? strings(reopened.models) : defaultModels.slice(0, 2),
  );
  const [chains, setChains] = useState<Record<string, Chain>>(() =>
    savedChains(reopened),
  );
  const controller = useRef<AbortController | null>(null);

  // Leaving the page must not leave chains billing against the user's key.
  useEffect(() => () => controller.current?.abort(), []);

  const busy = Object.values(chains).some((chain) => chain.running);
  const history = useRunHistory({
    tool: "backtranslate",
    reopened,
    results: chains,
    settled: Object.keys(chains).length > 0 && !busy,
    toSaved: chainsToSaved,
  });
  const canRun =
    text.trim() !== "" &&
    langA.trim() !== "" &&
    langB.trim() !== "" &&
    models.length >= 1 &&
    models.length <= MAX_MODELS;

  function patch(modelId: string, change: (chain: Chain) => Partial<Chain>) {
    setChains((prev) => ({
      ...prev,
      [modelId]: { ...prev[modelId], ...change(prev[modelId]) },
    }));
  }

  /** One model's hops run in order, since each needs the last one's output. */
  async function runChain(
    modelId: string,
    source: string,
    hops: Hop[],
    key: string,
    signal: AbortSignal,
  ) {
    let current = source;
    try {
      for (let i = 0; i < hops.length; i++) {
        let out = "";
        await measureCompletion(
          {
            apiKey: key,
            model: modelId,
            messages: [
              { role: "user", content: buildTranslatePrompt(current, hops[i]) },
            ],
            temperature: 0,
            signal,
            onDelta: (delta) => {
              out += delta;
              const live = out;
              patch(modelId, (chain) => {
                const texts = [...chain.texts];
                texts[i] = live;
                return { texts };
              });
            },
          },
          (call) =>
            patch(modelId, (chain) => ({ calls: [...chain.calls, call] })),
        );
        current = out;
      }
      patch(modelId, () => ({ running: false }));
    } catch (error) {
      const aborted =
        error instanceof OpenRouterError && error.kind === "aborted";
      patch(modelId, () => ({
        running: false,
        error: aborted
          ? "Cancelled."
          : error instanceof Error
            ? error.message
            : String(error),
      }));
    }
  }

  function run() {
    if (!canRun) return;
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    const hops = planHops(langA.trim(), langB.trim(), rounds);
    history.begin({ text, langA, langB, rounds });
    setChains(
      Object.fromEntries(
        models.map((id) => [
          id,
          {
            source: text,
            hops,
            texts: [],
            calls: [],
            running: true,
            error: null,
          },
        ]),
      ),
    );
    for (const id of models) {
      void runChain(id, text, hops, apiKey, abort.signal);
    }
  }

  /** Repeats one model's chain from its original text, leaving the rest. */
  function rerun(modelId: string) {
    const chain = chains[modelId];
    if (chain.running) return;
    // Share the live controller so Cancel all covers this one too.
    if (!controller.current || controller.current.signal.aborted) {
      controller.current = new AbortController();
    }
    patch(modelId, () => ({
      texts: [],
      calls: [],
      running: true,
      error: null,
    }));
    void runChain(
      modelId,
      chain.source,
      chain.hops,
      apiKey,
      controller.current.signal,
    );
  }

  const ids = Object.keys(chains);

  return (
    <main className={`flex-1 space-y-4 py-6 ${PAGE_CONTAINER}`}>
      <div className="space-y-3 rounded-xl border p-4">
        <PromptTextarea
          label="Text"
          required
          value={text}
          onChange={setText}
          onSubmit={run}
          rows={6}
          placeholder="Text written in the first language."
        />

        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="lang-a">Language A</Label>
            <Input
              id="lang-a"
              list="languages"
              value={langA}
              onChange={(e) => setLangA(e.target.value)}
              className="w-40"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="lang-b">Language B</Label>
            <Input
              id="lang-b"
              list="languages"
              value={langB}
              onChange={(e) => setLangB(e.target.value)}
              className="w-40"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rounds">Round trips</Label>
            <Input
              id="rounds"
              type="number"
              min={1}
              max={MAX_ROUNDS}
              value={rounds}
              onChange={(e) =>
                setRounds(
                  Math.min(
                    MAX_ROUNDS,
                    Math.max(1, Number(e.target.value) || 1),
                  ),
                )
              }
              className="w-24"
            />
          </div>
          <datalist id="languages">
            {LANGUAGES.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
        </div>

        <ModelPicker
          mode="multi"
          value={models}
          onChange={setModels}
          max={MAX_MODELS}
          placeholder="Pick 1 to 6 translators"
        />

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button onClick={run} disabled={!canRun || busy}>
            <Play /> Translate
          </Button>
          {busy && (
            <Button
              variant="outline"
              onClick={() => controller.current?.abort()}
            >
              <Square /> Cancel all
            </Button>
          )}
          {ids.length > 0 && (
            <RunExportMenu getRun={history.current} disabled={busy} />
          )}
        </div>
      </div>

      {ids.length === 0 ? (
        <div className="text-muted-foreground rounded-xl border border-dashed p-10 text-center text-sm">
          Paste some text, pick a language and a few models, and watch what
          survives the round trip.
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-flow-col sm:auto-cols-[minmax(21rem,1fr)] sm:overflow-x-auto sm:pb-2">
          {ids.map((id) => {
            const chain = chains[id];
            const last =
              chain.texts.length === chain.hops.length && !chain.running
                ? chain.texts[chain.texts.length - 1]
                : null;
            return (
              <section key={id} className="space-y-3 rounded-xl border p-3">
                <div className="flex items-center gap-2">
                  <h2 className="min-w-0 flex-1 truncate font-mono text-xs">
                    {id}
                  </h2>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Rerun ${id}`}
                    title="Rerun this model"
                    disabled={chain.running}
                    onClick={() => rerun(id)}
                  >
                    <RotateCw />
                  </Button>
                </div>
                <Step
                  label={`Original (${chain.hops[0].from})`}
                  body={chain.source}
                />
                {chain.hops.map((hop, i) => (
                  <Step
                    key={i}
                    label={
                      <>
                        {hop.from} <ArrowRight className="inline size-3" />{" "}
                        {hop.to}
                      </>
                    }
                    body={chain.texts[i]}
                    pending={chain.running && chain.texts[i] === undefined}
                    copyLabel={`Copy ${hop.to} text`}
                  />
                ))}
                {chain.error && (
                  <p className="text-sm text-red-500">{chain.error}</p>
                )}
                {last !== null && (
                  <p className="text-muted-foreground text-xs">
                    {last.trim() === chain.source.trim()
                      ? "Came back identical to the original."
                      : "Came back different from the original."}
                  </p>
                )}
                <RunMetrics
                  calls={chain.calls}
                  byId={byId}
                  className="border-t pt-2.5"
                />
              </section>
            );
          })}
        </div>
      )}
    </main>
  );
}

function Step({
  label,
  body,
  pending,
  copyLabel,
}: {
  label: React.ReactNode;
  body?: string;
  pending?: boolean;
  /** Set on translations, which get a copy button with this label. */
  copyLabel?: string;
}) {
  return (
    <div>
      <div className="text-muted-foreground mb-1 flex items-center justify-between text-xs">
        <span>{label}</span>
        {copyLabel && <CopyButton text={body ?? ""} label={copyLabel} />}
      </div>
      <p className="bg-muted/40 rounded-md p-2 text-sm whitespace-pre-wrap">
        {body || (pending ? "…" : "")}
      </p>
    </div>
  );
}
