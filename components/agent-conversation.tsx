"use client";

import { useEffect, useRef, useState } from "react";
import { Play, Plus, Square, X } from "lucide-react";
import { RunExportMenu } from "@/components/export-menu";
import { KeyGate } from "@/components/key-gate";
import { LanguageField } from "@/components/language-field";
import { RenderableText } from "@/components/markdown";
import { ModelPicker } from "@/components/model-picker";
import { VerbosityPicker } from "@/components/verbosity-picker";
import { withVerbosity, type VerbosityId } from "@/lib/verbosity";
import { PromptTextarea } from "@/components/prompt-textarea";
import { RunMetrics, StepMetrics } from "@/components/run-metrics";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  AGENT_MODES,
  buildTurnMessages,
  buildVerdictMessages,
  parseIdea,
  parseVerdict,
  speakerLabel,
  turnOrder,
  type AgentMode,
  type AgentModeId,
  type Participant,
  type Turn,
} from "@/lib/agents";
import { measureCompletion, type CallMetrics } from "@/lib/call-metrics";
import { isLocalApp } from "@/lib/default-models";
import type { HistoryEntry } from "@/lib/history";
import { withLanguage } from "@/lib/languages";
import { saveRun, useReopened } from "@/lib/run-history";
import {
  num,
  savedCalls,
  savedLanguage,
  savedPeople,
  savedTurns,
  savedVerbosity,
  str,
} from "@/lib/saved-runs";
import { PAGE_CONTAINER } from "@/lib/layout";
import { useModelCatalog } from "@/lib/openrouter/models";
import { OpenRouterError, type OpenRouterModel } from "@/lib/openrouter/types";
import { cn } from "@/lib/utils";
import { useAppStore, useDefaultModels } from "@/store/app-store";

const MAX_ROUNDS = 8;

export function AgentConversation({ mode }: { mode: AgentModeId }) {
  return (
    <KeyGate>
      <Conversation mode={AGENT_MODES[mode]} />
    </KeyGate>
  );
}

function Conversation({ mode }: { mode: AgentMode }) {
  const apiKey = useAppStore((s) => s.apiKey ?? "");
  const defaultModels = useDefaultModels();
  const { byId } = useModelCatalog();

  const reopened = useReopened(mode.id);
  const saved = reopened?.inputs;

  const [topic, setTopic] = useState(str(saved?.topic));
  const [verbosity, setVerbosity] = useState<VerbosityId | null>(() =>
    savedVerbosity(saved?.verbosity),
  );
  const [language, setLanguage] = useState(() => savedLanguage(saved));
  const [rounds, setRounds] = useState(num(saved?.rounds, 3));
  const [people, setPeople] = useState<Participant[]>(() =>
    reopened
      ? savedPeople(reopened)
      : mode.roles.map((role, i) => ({
          modelId: defaultModels[i] ?? null,
          role,
        })),
  );
  const [judgeModel, setJudgeModel] = useState<string | null>(
    reopened
      ? str(saved?.judgeModel) || null
      : (defaultModels[mode.roles.length] ?? defaultModels[0] ?? null),
  );
  const [turns, setTurns] = useState<Turn[]>(() => savedTurns(reopened));
  const [verdictRaw, setVerdictRaw] = useState<string | null>(
    str(reopened?.outputs.verdict) || null,
  );
  /** Every call of the talk, the verdict included, for the total. */
  const [calls, setCalls] = useState<CallMetrics[]>(() =>
    savedCalls(reopened?.metrics.calls),
  );
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(
    str(reopened?.outputs.error) || null,
  );
  /** The finished run on screen, as history saved it, for export. */
  const [ran, setRan] = useState<HistoryEntry | null>(reopened);
  const controller = useRef<AbortController | null>(null);
  /** Finished turns only, so "+1 round" never builds on a half-streamed one. */
  const spoken = useRef<Turn[]>(turns);
  /** The history entry of the talk on screen, which "+1 round" updates. */
  const entry = useRef<{ id: string; createdAt: number } | null>(reopened);

  // Leaving the page must not leave a conversation billing against the key.
  useEffect(() => () => controller.current?.abort(), []);

  const judged = mode.id === "debate" && judgeModel !== null;
  const canRun = topic.trim() !== "" && people.every((p) => p.modelId);

  function setPerson(index: number, change: Partial<Participant>) {
    setPeople((prev) =>
      prev.map((p, i) => (i === index ? { ...p, ...change } : p)),
    );
  }

  /** Starts fresh, or with `more` set, adds that many rounds to the last talk. */
  async function run(more?: number) {
    if (!canRun) return;
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    if (!more || !entry.current) {
      entry.current = { id: crypto.randomUUID(), createdAt: Date.now() };
    }
    const { id, createdAt } = entry.current;
    let verdict: string | null = null;
    let failure: string | null = null;
    const transcript: Turn[] = more ? [...spoken.current] : [];
    spoken.current = transcript;
    const spent: CallMetrics[] = more ? [...calls] : [];
    const record = (call: CallMetrics) => {
      spent.push(call);
      setCalls([...spent]);
    };
    setCalls(spent);
    setTurns(transcript);
    setRan(null);
    setVerdictRaw(null);
    setError(null);
    setRunning(true);

    try {
      for (const speaker of turnOrder(
        people.length,
        more ?? rounds,
        transcript.length,
      )) {
        const turn: Turn = { speaker, text: "" };
        setTurns([...transcript, turn]);
        await measureCompletion(
          {
            apiKey,
            model: people[speaker].modelId!,
            messages: withVerbosity(
              withLanguage(
                buildTurnMessages(
                  topic,
                  people,
                  transcript,
                  speaker,
                  mode.format,
                ),
                language,
              ),
              verbosity,
            ),
            signal: abort.signal,
            onDelta: (delta) => {
              turn.text += delta;
              setTurns([...transcript, { ...turn }]);
            },
          },
          (call) => {
            turn.calls = [call];
            record(call);
            setTurns([...transcript, { ...turn }]);
          },
        );
        transcript.push(turn);
      }
      if (judged) {
        let raw = "";
        setVerdictRaw(raw);
        await measureCompletion(
          {
            apiKey,
            model: judgeModel,
            messages: withLanguage(
              buildVerdictMessages(topic, people, transcript),
              language,
            ),
            signal: abort.signal,
            onDelta: (delta) => {
              raw += delta;
              setVerdictRaw(raw);
            },
          },
          record,
        );
        verdict = raw;
      }
    } catch (e) {
      if (!(e instanceof OpenRouterError && e.kind === "aborted")) {
        failure = e instanceof Error ? e.message : String(e);
        setError(failure);
      }
    } finally {
      setRunning(false);
      if (transcript.length > 0 || failure) {
        const cast = people.map((person) => person.modelId!);
        setRan(
          saveRun({
            id,
            tool: mode.id,
            createdAt,
            inputs: { topic, people, rounds, language, verbosity, judgeModel },
            outputs: { turns: transcript, verdict, error: failure },
            models: [...new Set(judged ? [...cast, judgeModel] : cast)],
            metrics: { calls: spent },
          }),
        );
      }
    }
  }

  const plannedCalls = people.length * rounds + (judged ? 1 : 0);
  const fixedCast = mode.minAgents === mode.maxAgents;

  return (
    <main className={`flex-1 space-y-4 py-6 ${PAGE_CONTAINER}`}>
      <div className="space-y-3 rounded-xl border p-4">
        <PromptTextarea
          label="Topic"
          required
          value={topic}
          onChange={setTopic}
          onSubmit={() => run()}
          rows={3}
          placeholder={mode.placeholder}
        />

        <ul className="space-y-2">
          {people.map((person, i) => (
            <li
              key={i}
              className="grid items-center gap-2 sm:grid-cols-[6rem_minmax(0,18rem)_1fr_auto]"
            >
              <span className="text-muted-foreground text-xs">
                Agent {i + 1}
              </span>
              <ModelPicker
                mode="single"
                value={person.modelId}
                onChange={(modelId) => setPerson(i, { modelId })}
                placeholder="Pick a model"
              />
              <Input
                value={person.role}
                onChange={(e) => setPerson(i, { role: e.target.value })}
                placeholder="Role, e.g. Argue against the topic."
                aria-label={`Role of agent ${i + 1}`}
              />
              {!fixedCast && (
                <Button
                  variant="ghost"
                  size="icon"
                  disabled={people.length <= mode.minAgents}
                  onClick={() =>
                    setPeople((prev) => prev.filter((_, j) => j !== i))
                  }
                  aria-label={`Remove agent ${i + 1}`}
                >
                  <X />
                </Button>
              )}
            </li>
          ))}
          {mode.id === "debate" && (
            <li className="grid items-center gap-2 sm:grid-cols-[6rem_minmax(0,18rem)_1fr_auto]">
              <span className="text-primary text-xs">Judge</span>
              <ModelPicker
                mode="single"
                value={judgeModel}
                onChange={setJudgeModel}
                placeholder="No judge"
              />
              <span className="text-muted-foreground text-xs">
                Scores every debater at the end and picks a winner.
              </span>
              {judgeModel && (
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setJudgeModel(null)}
                  aria-label="Remove the judge"
                >
                  <X />
                </Button>
              )}
            </li>
          )}
        </ul>

        <div className="flex flex-wrap items-end gap-3">
          {!fixedCast && (
            <Button
              variant="outline"
              size="sm"
              disabled={people.length >= mode.maxAgents}
              onClick={() =>
                setPeople((prev) => [
                  ...prev,
                  {
                    modelId: isLocalApp()
                      ? (defaultModels[prev.length] ?? defaultModels[0])
                      : null,
                    role: mode.roles.at(-1) ?? "",
                  },
                ])
              }
            >
              <Plus /> Add agent
            </Button>
          )}
          <LanguageField value={language} onChange={setLanguage} />
          <div className="space-y-1.5">
            <Label htmlFor="rounds">Rounds</Label>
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
          <p className="text-muted-foreground pb-2 text-xs">
            {plannedCalls} model calls, each with a longer transcript than the
            last.
          </p>
        </div>

        <VerbosityPicker
          service="agents"
          value={verbosity}
          onChange={setVerbosity}
        />

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button onClick={() => run()} disabled={!canRun || running}>
            <Play /> Start
          </Button>
          {!running && turns.length > 0 && (
            <Button
              variant="outline"
              onClick={() => run(1)}
              disabled={!canRun}
              title="Keep the same conversation going for one more round"
            >
              <Plus /> 1 round
            </Button>
          )}
          {running && (
            <Button
              variant="outline"
              onClick={() => controller.current?.abort()}
            >
              <Square /> Stop
            </Button>
          )}
          {ran && <RunExportMenu getRun={() => ran} />}
        </div>
        <RunMetrics calls={calls} byId={byId} className="border-t pt-3" />
      </div>

      {turns.length === 0 ? (
        <div className="text-muted-foreground rounded-xl border border-dashed p-10 text-center text-sm">
          Give them a topic and let them talk.
        </div>
      ) : mode.id === "brainstorm" ? (
        <IdeaBoard turns={turns} people={people} byId={byId} />
      ) : mode.id === "interview" ? (
        <InterviewLog turns={turns} people={people} byId={byId} />
      ) : (
        <Transcript
          turns={turns}
          people={people}
          byId={byId}
          hideRoles={mode.hideRoleLabels}
        />
      )}
      {verdictRaw !== null && (
        <VerdictPanel
          raw={verdictRaw}
          people={people}
          done={!running}
          judgeModel={judgeModel}
        />
      )}
      {error && <p className="text-sm text-red-500">{error}</p>}
    </main>
  );
}

interface ViewProps {
  turns: Turn[];
  people: Participant[];
  byId: Map<string, OpenRouterModel>;
}

function Transcript({
  turns,
  people,
  byId,
  hideRoles,
}: ViewProps & { hideRoles?: boolean }) {
  return (
    <ul className="space-y-3">
      {turns.map((turn, i) => (
        <li key={i} className="rounded-xl border p-3">
          <div className="text-muted-foreground mb-1 flex gap-2 text-xs">
            <span className="text-foreground font-medium">
              {hideRoles
                ? `Agent ${turn.speaker + 1}`
                : speakerLabel(people, turn.speaker)}
            </span>
            <span className="truncate font-mono">
              {people[turn.speaker]?.modelId}
            </span>
          </div>
          <RenderableText text={turn.text} placeholder="…" />
          <StepMetrics calls={turn.calls ?? []} byId={byId} className="mt-1" />
        </li>
      ))}
    </ul>
  );
}

/** Each turn is one idea, so they read as cards on a board. */
function IdeaBoard({ turns, people, byId }: ViewProps) {
  return (
    <ol className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {turns.map((turn, i) => {
        const idea = parseIdea(turn.text);
        return (
          <li key={i} className="flex flex-col border p-3">
            <div className="flex items-baseline gap-2">
              <span className="text-primary text-xs">
                #{String(i + 1).padStart(2, "0")}
              </span>
              <h3 className="text-sm font-semibold">{idea.title || "…"}</h3>
            </div>
            <div className="text-muted-foreground mt-2 flex-1 text-[13px]">
              <RenderableText text={idea.body} copyText={turn.text} />
            </div>
            <div className="text-muted-foreground/70 mt-3 truncate border-t pt-2 text-[11px]">
              {speakerLabel(people, turn.speaker)} ·{" "}
              {people[turn.speaker]?.modelId}
            </div>
            <StepMetrics
              calls={turn.calls ?? []}
              byId={byId}
              className="mt-1"
            />
          </li>
        );
      })}
    </ol>
  );
}

/** Questions as headings and answers under them, like a printed interview. */
function InterviewLog({ turns, people, byId }: ViewProps) {
  return (
    <ol className="space-y-4">
      {turns.map((turn, i) =>
        turn.speaker === 0 ? (
          <li key={i} className="flex gap-3 text-sm font-semibold">
            <span className="text-primary">Q</span>
            <div className="min-w-0">
              <RenderableText text={turn.text} placeholder="…" />
              <StepMetrics
                calls={turn.calls ?? []}
                byId={byId}
                className="mt-1 font-normal"
              />
            </div>
          </li>
        ) : (
          <li key={i} className="flex gap-3 border-l pl-3 text-sm">
            <span className="text-emerald-400">A</span>
            <div className="min-w-0">
              <RenderableText text={turn.text} placeholder="…" />
              <div className="text-muted-foreground/70 mt-1 text-[11px]">
                {people[turn.speaker]?.modelId}
              </div>
              <StepMetrics
                calls={turn.calls ?? []}
                byId={byId}
                className="mt-1"
              />
            </div>
          </li>
        ),
      )}
    </ol>
  );
}

function VerdictPanel({
  raw,
  people,
  done,
  judgeModel,
}: {
  raw: string;
  people: Participant[];
  done: boolean;
  judgeModel: string | null;
}) {
  const verdict = done ? parseVerdict(raw, people.length) : null;

  return (
    <section className="border-primary border p-4">
      <h2 className="text-primary text-[11px] tracking-widest uppercase">
        verdict
        <span className="text-muted-foreground ml-2 normal-case">
          {judgeModel}
        </span>
      </h2>
      {!done ? (
        <p className="text-muted-foreground mt-2 text-sm">
          judging<span className="cursor-blink">▊</span>
        </p>
      ) : !verdict ? (
        <div className="mt-2 text-sm">
          <p className="text-muted-foreground mb-2 text-xs">
            The judge did not return a readable score, so here is what it said.
          </p>
          <RenderableText text={raw} placeholder="…" />
        </div>
      ) : (
        <>
          <ul className="mt-3 space-y-2">
            {verdict.scores.map((entry, i) => (
              <li
                key={i}
                className="grid grid-cols-[minmax(0,14rem)_10ch_1fr] items-baseline gap-3 text-[13px]"
              >
                <span
                  className={cn(
                    "truncate",
                    i === verdict.winner && "text-primary font-semibold",
                  )}
                >
                  {i === verdict.winner ? "★ " : ""}
                  {speakerLabel(people, i)}
                </span>
                <span aria-label={`${entry.score} out of 10`}>
                  <span className="text-primary">
                    {"█".repeat(entry.score)}
                  </span>
                  <span className="text-muted-foreground/40">
                    {"░".repeat(10 - entry.score)}
                  </span>
                </span>
                <span className="text-muted-foreground">
                  <span className="text-foreground mr-2">{entry.score}/10</span>
                  {entry.reason}
                </span>
              </li>
            ))}
          </ul>
          {verdict.summary && (
            <p className="mt-3 border-t pt-3 text-sm">
              <span className="text-primary">winner:</span>{" "}
              {speakerLabel(people, verdict.winner)}. {verdict.summary}
            </p>
          )}
        </>
      )}
    </section>
  );
}
