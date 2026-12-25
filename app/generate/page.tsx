"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Columns3,
  Pencil,
  RotateCw,
  Sliders,
  Sparkles,
  Square,
} from "lucide-react";
import { toast } from "sonner";
import { RunExportMenu } from "@/components/export-menu";
import { KeyGate } from "@/components/key-gate";
import { ModelPicker } from "@/components/model-picker";
import { PromptTextarea } from "@/components/prompt-textarea";
import { CopyButton } from "@/components/copy-button";
import { RunMetrics } from "@/components/run-metrics";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { measureCompletion, type CallMetrics } from "@/lib/call-metrics";
import { recordEntry } from "@/lib/history";
import {
  buildGeneratorPrompt,
  extractFencedPrompt,
  mergeDetails,
} from "@/lib/meta-prompts/generator";
import type { ExportableRun } from "@/lib/run-export";
import { useModelCatalog } from "@/lib/openrouter/models";
import { PAGE_CONTAINER } from "@/lib/layout";
import { OpenRouterError } from "@/lib/openrouter/types";
import { cn } from "@/lib/utils";
import {
  defaultGeneratorModel,
  useAppStore,
  type PromptStyle,
} from "@/store/app-store";

const STYLES: { value: PromptStyle; label: string; hint: string }[] = [
  {
    value: "system prompt",
    label: "System prompt",
    hint: "Rules the model follows for the whole chat.",
  },
  {
    value: "user prompt",
    label: "User prompt",
    hint: "One complete message you send to the model.",
  },
  {
    value: "agent instructions",
    label: "Agent instructions",
    hint: "A guide for an agent that uses tools on its own.",
  },
];

export default function GeneratePage() {
  return (
    <KeyGate>
      <Generate />
    </KeyGate>
  );
}

function Generate() {
  const router = useRouter();
  const apiKey = useAppStore((s) => s.apiKey ?? "");
  const { byId } = useModelCatalog();
  const setComparePreset = useAppStore((s) => s.setComparePreset);
  // Read once at mount: a preset is initial state, not something to sync.
  const [preset] = useState(() => useAppStore.getState().generatePreset);

  const [task, setTask] = useState(preset?.task ?? "");
  // Runs saved before the form had one details box kept these apart.
  const [details, setDetails] = useState(() => mergeDetails(preset ?? {}));
  const [promptStyle, setPromptStyle] = useState<PromptStyle>(
    preset?.promptStyle ?? "system prompt",
  );
  const [targetModel, setTargetModel] = useState<string | null>(
    preset?.targetModel ?? null,
  );
  const [generatorModel, setGeneratorModel] = useState<string | null>(
    preset?.generatorModel ?? defaultGeneratorModel(),
  );

  // A reopened run that was tuned to a model should show that it was.
  const [showOptions, setShowOptions] = useState(Boolean(preset?.targetModel));

  const [raw, setRaw] = useState(preset?.result ?? "");
  const [edited, setEdited] = useState<string | null>(null);
  const [calls, setCalls] = useState<CallMetrics[]>(preset?.calls ?? []);
  /** What the prompt on screen was made from, so export ignores later edits. */
  const [ran, setRan] = useState<Omit<
    ExportableRun,
    "outputs" | "metrics"
  > | null>(() =>
    preset?.result && generatorModel ? describeRun(generatorModel) : null,
  );
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const controller = useRef<AbortController | null>(null);
  const buffer = useRef("");
  const frame = useRef<number | null>(null);

  useEffect(() => useAppStore.getState().setGeneratePreset(null), []);

  // Abort an in-flight generation if the user navigates away mid-stream.
  useEffect(() => {
    return () => {
      controller.current?.abort();
      if (frame.current !== null) cancelAnimationFrame(frame.current);
    };
  }, []);

  /** What the user acts on: their edit if they made one, else the model's. */
  const prompt = useMemo(
    () => (edited === null ? extractFencedPrompt(raw) : edited),
    [edited, raw],
  );

  const canRun = task.trim() !== "" && generatorModel !== null && !running;

  function describeRun(model: string) {
    return {
      tool: "generate" as const,
      inputs: {
        task,
        context: details,
        promptStyle,
        targetModel,
        generatorModel: model,
      },
      models: [model],
    };
  }

  async function generate() {
    if (!canRun || !generatorModel) return;

    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;

    const run = { ...describeRun(generatorModel), createdAt: Date.now() };
    setRan(run);
    setRunning(true);
    setError(null);
    setEdited(null);
    setRaw("");
    setCalls([]);
    buffer.current = "";

    const measured: CallMetrics[] = [];
    try {
      await measureCompletion(
        {
          apiKey,
          model: generatorModel,
          signal: abort.signal,
          messages: [
            {
              role: "user",
              content: buildGeneratorPrompt({
                task,
                details,
                promptStyle,
                targetModel,
              }),
            },
          ],
          onDelta: (text) => {
            // Coalesce onto frames so long streams stay smooth.
            buffer.current += text;
            frame.current ??= requestAnimationFrame(() => {
              frame.current = null;
              setRaw(buffer.current);
            });
          },
        },
        (call) => measured.push(call),
      );
      if (frame.current !== null) {
        cancelAnimationFrame(frame.current);
        frame.current = null;
      }
      setRaw(buffer.current);

      const generated = extractFencedPrompt(buffer.current);
      if (generated) {
        const { shouldWarn } = recordEntry({
          ...run,
          id: crypto.randomUUID(),
          outputs: { prompt: generated },
          metrics: { calls: measured },
        });
        if (shouldWarn) {
          toast.warning("History was trimmed to fit the local storage limit.");
        }
      }
    } catch (cause) {
      const openRouterError =
        cause instanceof OpenRouterError
          ? cause
          : new OpenRouterError("unknown", String(cause));
      if (openRouterError.kind !== "aborted") setError(openRouterError.message);
    } finally {
      setRunning(false);
      setCalls(measured);
    }
  }

  function sendToComparison() {
    if (!prompt) return;
    if (promptStyle === "user prompt") {
      setComparePreset({ userPrompt: prompt });
    } else {
      // A system prompt cannot be run on its own, so say what is still needed
      // rather than landing the user on a disabled Run button.
      setComparePreset({ systemPrompt: prompt, userPrompt: "" });
      toast.info("Added as the system prompt. Write a user prompt to run it.");
    }
    router.push("/compare");
  }

  return (
    <main
      className={`grid flex-1 gap-8 py-8 lg:grid-cols-2 lg:gap-12 ${PAGE_CONTAINER}`}
    >
      <div className="space-y-4">
        <div className="space-y-1">
          <h1 className="text-lg font-semibold">
            Get a prompt written for you
          </h1>
          <p className="text-muted-foreground text-sm">
            Say what you need an AI to do. You get back a prompt to use, not the
            answer itself.
          </p>
        </div>

        <PromptTextarea
          label="What should the prompt do?"
          value={task}
          onChange={setTask}
          onSubmit={generate}
          required
          rows={4}
          hint="⌘/Ctrl + Enter"
          placeholder="e.g. Sort customer emails by urgency"
        />

        <PromptTextarea
          label="Details"
          value={details}
          onChange={setDetails}
          onSubmit={generate}
          rows={4}
          hint="optional"
          placeholder="e.g. We sell software to clinics. Answer in JSON, with a short reason. Never invent facts."
        />

        <button
          type="button"
          onClick={() => setShowOptions((open) => !open)}
          className="text-muted-foreground hover:text-foreground flex items-center gap-1 text-xs"
          aria-expanded={showOptions}
        >
          <Sliders className="size-3.5 shrink-0" /> Options
          {!showOptions && (
            <span className="text-left">
              ({promptStyle}, written by{" "}
              {generatorModel?.split("/").pop() ?? "no model yet"})
            </span>
          )}
        </button>
        {showOptions && (
          <div className="space-y-4 rounded-xl border p-4">
            <div className="space-y-1.5">
              <Label htmlFor="prompt-style">Kind of prompt</Label>
              <Select
                value={promptStyle}
                onValueChange={(value) => setPromptStyle(value as PromptStyle)}
              >
                <SelectTrigger id="prompt-style" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STYLES.map((style) => (
                    <SelectItem key={style.value} value={style.value}>
                      {style.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-muted-foreground text-xs">
                {STYLES.find((style) => style.value === promptStyle)?.hint}
              </p>
            </div>

            <div className="space-y-1.5">
              <Label>Written by</Label>
              <ModelPicker
                mode="single"
                value={generatorModel}
                onChange={setGeneratorModel}
                placeholder="Pick the model that writes the prompt"
              />
            </div>

            <div className="space-y-1.5">
              <Label>Will be used with</Label>
              <ModelPicker
                mode="single"
                value={targetModel}
                onChange={setTargetModel}
                placeholder="Any model"
              />
              <p className="text-muted-foreground text-xs">
                Pick one only if you want the prompt tuned to that model.
              </p>
            </div>
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <Button onClick={generate} disabled={!canRun}>
            <Sparkles /> Generate prompt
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
          <h2 className="flex-1 text-sm font-medium">Your prompt</h2>
          {prompt && (
            <>
              <CopyButton text={prompt} label="Copy prompt" />
              {ran && (
                <RunExportMenu
                  getRun={() => ({
                    ...ran,
                    outputs: { prompt },
                    metrics: { calls },
                  })}
                  disabled={running}
                  compact
                />
              )}
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={edited === null ? "Edit prompt" : "Stop editing"}
                title={edited === null ? "Edit prompt" : "Stop editing"}
                onClick={() => setEdited(edited === null ? prompt : null)}
              >
                <Pencil className={cn(edited !== null && "text-sky-400")} />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Regenerate"
                title="Regenerate"
                onClick={generate}
                disabled={!canRun}
              >
                <RotateCw />
              </Button>
            </>
          )}
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {error ? (
            <div className="text-sm">
              <p className="text-destructive flex items-start gap-1.5">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                <span>{error}</span>
              </p>
              <Button
                variant="outline"
                size="sm"
                className="mt-3"
                onClick={generate}
                disabled={!canRun}
              >
                <RotateCw /> Try again
              </Button>
            </div>
          ) : edited !== null ? (
            <Textarea
              value={edited}
              onChange={(event) => setEdited(event.target.value)}
              className="h-full min-h-[20rem] resize-none font-mono text-[13px]"
              aria-label="Edit generated prompt"
            />
          ) : prompt ? (
            <pre className="font-mono text-[13px] leading-relaxed whitespace-pre-wrap">
              {prompt}
            </pre>
          ) : running ? (
            <div className="space-y-2">
              <Skeleton className="h-3 w-[90%]" />
              <Skeleton className="h-3 w-[75%]" />
              <Skeleton className="h-3 w-[85%]" />
              <Skeleton className="h-3 w-[60%]" />
            </div>
          ) : (
            <p className="text-muted-foreground text-sm">
              Your prompt appears here. Copy it, or test it on several models.
            </p>
          )}
        </div>

        <RunMetrics
          calls={calls}
          byId={byId}
          className="border-t px-4 py-2.5"
        />

        {prompt && !running && (
          <footer className="border-t p-4">
            <Button variant="outline" onClick={sendToComparison}>
              <Columns3 /> Test in compare models
            </Button>
          </footer>
        )}
      </section>
    </main>
  );
}
