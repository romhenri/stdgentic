"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Play, Square } from "lucide-react";
import { RunExportMenu } from "@/components/export-menu";
import { KeyGate } from "@/components/key-gate";
import { LanguageField } from "@/components/language-field";
import { ModelPicker } from "@/components/model-picker";
import { Markdown, MarkdownToggle } from "@/components/markdown";
import { VerbosityPicker } from "@/components/verbosity-picker";
import { PromptTextarea } from "@/components/prompt-textarea";
import { CopyButton } from "@/components/copy-button";
import { RunMetrics } from "@/components/run-metrics";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { measureCompletion, type CallMetrics } from "@/lib/call-metrics";
import type { HistoryEntry } from "@/lib/history";
import { saveRun, useReopened } from "@/lib/run-history";
import {
  savedCalls,
  savedLanguage,
  savedVerbosity,
  str,
} from "@/lib/saved-runs";
import { PAGE_CONTAINER } from "@/lib/layout";
import { useModelCatalog } from "@/lib/openrouter/models";
import { OpenRouterError } from "@/lib/openrouter/types";
import { inLanguage } from "@/lib/prompted";
import { withVerbosity, type VerbosityId } from "@/lib/verbosity";
import { defaultGeneratorModel, useAppStore } from "@/store/app-store";

interface Props {
  slug: string;
  title: string;
  description: string;
  systemPrompt: string;
  inputLabel: string;
  inputPlaceholder: string;
  translates?: boolean;
}

export function PromptedRunner(props: Props) {
  return (
    <KeyGate>
      <Runner {...props} />
    </KeyGate>
  );
}

function Runner({
  slug,
  title,
  description,
  systemPrompt,
  inputLabel,
  inputPlaceholder,
  translates = false,
}: Props) {
  const apiKey = useAppStore((s) => s.apiKey ?? "");
  const { byId } = useModelCatalog();
  const reopened = useReopened("prompted");
  const saved = reopened?.inputs;
  const [input, setInput] = useState(str(saved?.input));
  const [model, setModel] = useState<string | null>(
    str(saved?.model) || defaultGeneratorModel(),
  );
  const [output, setOutput] = useState(str(reopened?.outputs.text));
  const [verbosity, setVerbosity] = useState<VerbosityId | null>(() =>
    savedVerbosity(saved?.verbosity),
  );
  /** Empty means the language of the input, so a translation needs one. */
  const [language, setLanguage] = useState(() => savedLanguage(saved));
  const [rendered, setRendered] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(
    str(reopened?.outputs.error) || null,
  );

  const [calls, setCalls] = useState<CallMetrics[]>(() =>
    savedCalls(reopened?.metrics.calls),
  );
  /** The finished run on screen, as history saved it, for export. */
  const [ran, setRan] = useState<HistoryEntry | null>(reopened);
  const controller = useRef<AbortController | null>(null);
  const buffer = useRef("");
  const frame = useRef<number | null>(null);

  // Abort an in-flight run if the user navigates away mid-stream.
  useEffect(() => {
    return () => {
      controller.current?.abort();
      if (frame.current !== null) cancelAnimationFrame(frame.current);
    };
  }, []);

  const canRun =
    input.trim() !== "" &&
    model !== null &&
    (!translates || language.trim() !== "") &&
    !running;

  async function run() {
    if (!canRun || !model) return;

    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;

    setRunning(true);
    setError(null);
    setOutput("");
    setRan(null);
    setCalls([]);
    buffer.current = "";
    const createdAt = Date.now();
    let failure: string | null = null;
    const measured: CallMetrics[] = [];

    try {
      await measureCompletion(
        {
          apiKey,
          model,
          signal: abort.signal,
          messages: withVerbosity(
            [
              { role: "system", content: inLanguage(systemPrompt, language) },
              { role: "user", content: input },
            ],
            verbosity,
          ),
          onDelta: (text) => {
            buffer.current += text;
            frame.current ??= requestAnimationFrame(() => {
              frame.current = null;
              setOutput(buffer.current);
            });
          },
        },
        (call) => measured.push(call),
      );
      if (frame.current !== null) {
        cancelAnimationFrame(frame.current);
        frame.current = null;
      }
      setOutput(buffer.current);
    } catch (cause) {
      const openRouterError =
        cause instanceof OpenRouterError
          ? cause
          : new OpenRouterError("unknown", String(cause));
      if (openRouterError.kind !== "aborted") {
        failure = openRouterError.message;
        setError(failure);
      }
    } finally {
      setRunning(false);
      setCalls(measured);
      if (buffer.current || failure) {
        setRan(
          saveRun({
            id: crypto.randomUUID(),
            tool: "prompted",
            createdAt,
            inputs: { slug, input, model, language, verbosity },
            outputs: { text: buffer.current, error: failure },
            models: [model],
            metrics: { calls: measured },
          }),
        );
      }
    }
  }

  return (
    <main
      className={`grid flex-1 gap-8 py-8 lg:grid-cols-2 lg:gap-12 ${PAGE_CONTAINER}`}
    >
      <div className="space-y-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
          <p className="text-muted-foreground mt-1 text-sm">{description}</p>
        </div>

        <PromptTextarea
          label={inputLabel}
          value={input}
          onChange={setInput}
          onSubmit={run}
          required
          rows={12}
          hint="⌘/Ctrl + Enter to run"
          placeholder={inputPlaceholder}
        />

        <div className="space-y-1.5">
          <Label>Model</Label>
          <ModelPicker
            mode="single"
            value={model}
            onChange={setModel}
            placeholder="Pick a model"
          />
        </div>

        <LanguageField
          value={language}
          onChange={setLanguage}
          {...(translates && {
            label: "Translate to",
            placeholder: "Pick or type a language",
            required: true,
          })}
        />

        <VerbosityPicker
          service={translates ? "translate" : "prompted"}
          value={verbosity}
          onChange={setVerbosity}
        />

        <div className="flex flex-wrap gap-2">
          <Button onClick={run} disabled={!canRun}>
            <Play /> Run
          </Button>
          {running && (
            <Button
              variant="outline"
              onClick={() => controller.current?.abort()}
            >
              <Square /> Stop
            </Button>
          )}
        </div>
      </div>

      <section className="flex min-h-[24rem] flex-col overflow-hidden rounded-xl border lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)]">
        <header className="flex items-center gap-2 border-b px-4 py-2.5">
          <h2 className="flex-1 text-sm font-medium">Result</h2>
          {output && (
            <>
              <MarkdownToggle
                pressed={rendered}
                onToggle={() => setRendered((value) => !value)}
              />
              <CopyButton text={output} label="Copy result" />
              {ran && <RunExportMenu getRun={() => ran} compact />}
            </>
          )}
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {error ? (
            <p className="text-destructive flex items-start gap-1.5 text-sm">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <span>{error}</span>
            </p>
          ) : output && rendered ? (
            <Markdown>{output}</Markdown>
          ) : output ? (
            <pre className="font-mono text-[13px] leading-relaxed whitespace-pre-wrap">
              {output}
            </pre>
          ) : (
            <p className="text-muted-foreground text-sm">
              {running
                ? "Waiting for the first tokens…"
                : "The result streams in here."}
            </p>
          )}
        </div>
        <RunMetrics
          calls={calls}
          byId={byId}
          className="border-t px-4 py-2.5"
        />
      </section>
    </main>
  );
}
