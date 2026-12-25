"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { FileText, Play, RotateCw, Square, X } from "lucide-react";
import { RunExportMenu } from "@/components/export-menu";
import { KeyGate } from "@/components/key-gate";
import { MissingFilesNote } from "@/components/missing-files-note";
import { ModelPicker } from "@/components/model-picker";
import { PromptTextarea } from "@/components/prompt-textarea";
import { ResponseColumn } from "@/components/response-column";
import { Button } from "@/components/ui/button";
import { PDF_PLUGINS, consensus } from "@/lib/ats";
import {
  buildEditalMessages,
  parseEditalVerdict,
  rankCriteria,
  type EditalDoc,
  type EditalVerdict,
} from "@/lib/edital";
import { useReopened, useRunHistory } from "@/lib/run-history";
import {
  columnsToSaved,
  docToSaved,
  savedColumns,
  savedDoc,
  str,
  strings,
} from "@/lib/saved-runs";
import { PAGE_CONTAINER } from "@/lib/layout";
import { useModelCatalog } from "@/lib/openrouter/models";
import { useModelRuns, type RunRequest } from "@/lib/use-model-runs";
import { useAppStore, useDefaultModels } from "@/store/app-store";
import { toast } from "sonner";

/** PDFs travel base64-encoded inside every request, once per model. */
const MAX_FILE_BYTES = 10 * 1024 * 1024;

export default function EditalPage() {
  return (
    <KeyGate>
      <Edital />
    </KeyGate>
  );
}

function Edital() {
  const apiKey = useAppStore((s) => s.apiKey ?? "");
  const defaultModels = useDefaultModels();
  const { byId } = useModelCatalog();
  const reopened = useReopened("edital");
  const saved = reopened?.inputs;
  const { runs, busy, start, add, rerun, cancel, cancelAll, remove } =
    useModelRuns(savedColumns(reopened));
  const history = useRunHistory({
    tool: "edital",
    reopened,
    results: runs,
    settled: runs.length > 0 && !busy,
    toSaved: columnsToSaved,
  });

  const [proposal, setProposal] = useState(str(saved?.proposal));
  const [proposalDoc, setProposalDoc] = useState<EditalDoc | null>(
    () => savedDoc(saved?.proposalFile).doc,
  );
  const [rules, setRules] = useState(str(saved?.rules));
  const [rulesDoc, setRulesDoc] = useState<EditalDoc | null>(
    () => savedDoc(saved?.rulesFile).doc,
  );
  /** Files a reopened run used, until a new run replaces it. */
  const [missing, setMissing] = useState<string[]>(() =>
    strings([
      savedDoc(saved?.proposalFile).missing,
      savedDoc(saved?.rulesFile).missing,
    ]),
  );
  const [models, setModels] = useState<string[]>(() =>
    reopened ? strings(reopened.models) : defaultModels.slice(0, 2),
  );
  /** The brief on screen, so a model added later grades the same inputs. */
  const scored = useRef<RunRequest | null>(null);

  // A reopened run goes on with the brief its saved inputs describe. Without
  // its files there is no such brief, so it can only be read or run afresh.
  useEffect(() => {
    if (reopened && missing.length === 0) scored.current = buildRequest();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const canRun =
    (proposalDoc !== null || proposal.trim() !== "") &&
    (rulesDoc !== null || rules.trim() !== "") &&
    models.length >= 1;

  function buildRequest(): RunRequest | null {
    const hasPdf = proposalDoc?.kind === "pdf" || rulesDoc?.kind === "pdf";
    return {
      apiKey,
      messages: buildEditalMessages(proposal, proposalDoc, rules, rulesDoc),
      plugins: hasPdf ? PDF_PLUGINS : undefined,
      temperature: 0,
    };
  }

  function run() {
    const request = canRun ? buildRequest() : null;
    if (!request) return;
    history.begin({
      proposal: proposalDoc ? "" : proposal,
      proposalFile: docToSaved(proposalDoc),
      rules: rulesDoc ? "" : rules,
      rulesFile: docToSaved(rulesDoc),
    });
    setMissing([]);
    scored.current = request;
    start(models, request);
  }

  /** Picker changes after a run add or drop one model instead of restarting. */
  function changeModels(next: string[]) {
    setModels(next);
    const request = scored.current;
    if (runs.length === 0) return;
    for (const modelId of next) {
      if (request && !runs.some((r) => r.modelId === modelId)) {
        add(modelId, request);
      }
    }
    for (const r of runs) {
      if (!next.includes(r.modelId)) remove(r.modelId);
    }
  }

  const verdicts = useMemo(
    () => runs.map((r) => ({ run: r, verdict: parseEditalVerdict(r.text) })),
    [runs],
  );
  const finished = verdicts.flatMap(({ run: r, verdict }) =>
    r.status === "done" && verdict ? [{ modelId: r.modelId, verdict }] : [],
  );
  const agreement = consensus(finished.map(({ verdict }) => verdict.overall));
  const ranking = rankCriteria(finished);

  return (
    <main className={`flex-1 space-y-4 py-6 ${PAGE_CONTAINER}`}>
      <div className="space-y-3 rounded-xl border p-4">
        <DocInput
          label="Proposal"
          text={proposal}
          onText={setProposal}
          doc={proposalDoc}
          onDoc={setProposalDoc}
          onSubmit={run}
          rows={8}
          placeholder="Paste the proposal, or attach a PDF, .txt or .md file below."
        />
        <DocInput
          label="Rules (critérios)"
          text={rules}
          onText={setRules}
          doc={rulesDoc}
          onDoc={setRulesDoc}
          onSubmit={run}
          rows={5}
          placeholder="Paste the edital rules and evaluation criteria, or attach the file below."
        />
        <MissingFilesNote files={missing} />
        <ModelPicker
          mode="multi"
          value={models}
          onChange={changeModels}
          placeholder="Pick the evaluators"
        />
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button onClick={run} disabled={!canRun || busy}>
            <Play /> Evaluate
          </Button>
          {busy ? (
            <Button variant="outline" onClick={cancelAll}>
              <Square /> Cancel all
            </Button>
          ) : (
            runs.length > 0 && (
              <Button variant="outline" onClick={run} disabled={!canRun}>
                <RotateCw /> Evaluate again
              </Button>
            )
          )}
          {runs.length > 0 && (
            <RunExportMenu getRun={history.current} disabled={busy} />
          )}
          {runs.length > 0 && (
            <span className="text-muted-foreground text-xs">
              Add a model in the picker to grade the same inputs without
              rerunning the rest.
            </span>
          )}
        </div>
      </div>

      {runs.length === 0 ? (
        <div className="text-muted-foreground rounded-xl border border-dashed p-10 text-center text-sm">
          Give a proposal and the edital&apos;s criteria, pick models, and get
          scores per criterion, rankings and a pooled list of strengths, errors
          and suggestions.
        </div>
      ) : (
        <>
          <Section title="Overview">
            {agreement ? (
              <div className="space-y-2">
                <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
                  <div>
                    <span className="text-3xl font-semibold">
                      {agreement.mean}
                    </span>
                    <span className="text-muted-foreground text-sm">
                      /100 average
                    </span>
                  </div>
                  <p className="text-muted-foreground text-sm">
                    {agreement.count} model{agreement.count === 1 ? "" : "s"}{" "}
                    scored it {agreement.min} to {agreement.max}.{" "}
                    {agreement.count > 1 &&
                      (agreement.spread <= 10
                        ? "They broadly agree."
                        : `They disagree by ${agreement.spread} points.`)}
                  </p>
                </div>
                {ranking.length > 0 && (
                  <p className="text-sm">
                    Strongest criterion: <b>{ranking[0].name}</b> (
                    {ranking[0].mean}). Weakest:{" "}
                    <b>{ranking[ranking.length - 1].name}</b> (
                    {ranking[ranking.length - 1].mean}).
                    {ranking.some((c) => c.spread > 20) &&
                      ` Most contested: ${
                        [...ranking].sort((a, b) => b.spread - a.spread)[0].name
                      }.`}
                  </p>
                )}
                <p className="text-muted-foreground text-sm">
                  {finished.reduce((n, f) => n + f.verdict.errors.length, 0)}{" "}
                  errors and{" "}
                  {finished.reduce(
                    (n, f) => n + f.verdict.suggestions.length,
                    0,
                  )}{" "}
                  suggestions raised across models.
                </p>
              </div>
            ) : (
              <p className="text-muted-foreground text-sm">
                {busy ? "Evaluating…" : "No usable verdict came back yet."}
              </p>
            )}
          </Section>

          <Section title="Per model">
            <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {verdicts.map(({ run: r, verdict }) => (
                <li key={r.modelId} className="rounded-xl border p-3">
                  <div className="flex items-baseline gap-2">
                    <span className="truncate font-mono text-xs">
                      {r.modelId}
                    </span>
                    <span className="ml-auto text-2xl font-semibold tabular-nums">
                      {verdict ? verdict.overall : "-"}
                    </span>
                  </div>
                  <Bar value={verdict?.overall ?? 0} />
                  <p className="text-muted-foreground mt-2 text-sm">
                    {verdict?.summary ||
                      (r.status === "error"
                        ? "Failed, see the raw reply below."
                        : r.status === "done"
                          ? "No usable JSON verdict came back."
                          : "Evaluating…")}
                  </p>
                  {verdict && verdict.criteria.length > 0 && (
                    <ul className="mt-2 space-y-1 text-xs">
                      {verdict.criteria.map((c) => (
                        <li key={c.name} title={c.comment}>
                          <div className="flex gap-2">
                            <span className="min-w-0 flex-1 truncate">
                              {c.name}
                            </span>
                            <span className="tabular-nums">{c.score}</span>
                          </div>
                          <Bar value={c.score} thin />
                        </li>
                      ))}
                    </ul>
                  )}
                  {verdict && <Points verdict={verdict} />}
                </li>
              ))}
            </ul>
          </Section>

          {ranking.length > 0 && (
            <Section title="Rankings by criterion">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-muted-foreground text-left text-xs">
                    <tr>
                      <th className="py-1 pr-3 font-normal">#</th>
                      <th className="py-1 pr-3 font-normal">Criterion</th>
                      <th className="py-1 pr-3 font-normal">Avg</th>
                      <th className="py-1 pr-3 font-normal">Spread</th>
                      <th className="py-1 font-normal">Models, best first</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ranking.map((c, i) => (
                      <tr key={c.name} className="border-t align-top">
                        <td className="py-2 pr-3 tabular-nums">{i + 1}</td>
                        <td className="py-2 pr-3">{c.name}</td>
                        <td className="py-2 pr-3 font-semibold tabular-nums">
                          {c.mean}
                        </td>
                        <td
                          className={`py-2 pr-3 tabular-nums ${c.spread > 20 ? "text-amber-600" : ""}`}
                        >
                          {c.spread}
                        </td>
                        <td className="py-2">
                          <ol className="space-y-0.5 text-xs">
                            {c.scores.map((s) => (
                              <li key={s.modelId} title={s.comment}>
                                <span className="tabular-nums">{s.score}</span>{" "}
                                <span className="font-mono">{s.modelId}</span>
                                {s.comment && (
                                  <span className="text-muted-foreground">
                                    {" "}
                                    · {s.comment}
                                  </span>
                                )}
                              </li>
                            ))}
                          </ol>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Section>
          )}

          {finished.length > 0 && (
            <div className="grid gap-3 md:grid-cols-3">
              <PooledList
                title="Strengths"
                tone="text-emerald-600"
                items={finished.flatMap(({ modelId, verdict }) =>
                  verdict.strengths.map((text) => ({ modelId, text })),
                )}
              />
              <PooledList
                title="Errors"
                tone="text-red-600"
                items={finished.flatMap(({ modelId, verdict }) =>
                  verdict.errors.map((text) => ({ modelId, text })),
                )}
              />
              <PooledList
                title="Suggestions"
                tone="text-sky-600"
                items={finished.flatMap(({ modelId, verdict }) =>
                  verdict.suggestions.map((text) => ({ modelId, text })),
                )}
              />
            </div>
          )}

          <details className="rounded-xl border p-3">
            <summary className="cursor-pointer text-sm font-medium">
              Raw replies
            </summary>
            <div className="mt-3 grid gap-3 sm:grid-flow-col sm:auto-cols-[minmax(21rem,1fr)] sm:overflow-x-auto sm:pb-2">
              {runs.map((columnRun) => (
                <ResponseColumn
                  key={columnRun.modelId}
                  run={columnRun}
                  model={byId.get(columnRun.modelId)}
                  onRerun={() => {
                    if (scored.current) {
                      rerun(columnRun.modelId, scored.current);
                    } else {
                      toast.info("Attach the files again and press Evaluate.");
                    }
                  }}
                  onCancel={() => cancel(columnRun.modelId)}
                  onRemove={() => {
                    remove(columnRun.modelId);
                    setModels((prev) =>
                      prev.filter((id) => id !== columnRun.modelId),
                    );
                  }}
                />
              ))}
            </div>
          </details>
        </>
      )}
    </main>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-2 rounded-xl border p-4">
      <h2 className="text-muted-foreground text-xs tracking-wide uppercase">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Bar({ value, thin }: { value: number; thin?: boolean }) {
  return (
    <div
      className={`bg-muted overflow-hidden rounded-full ${thin ? "mt-0.5 h-1" : "mt-2 h-1.5"}`}
      role="presentation"
    >
      <div
        className="bg-foreground h-full transition-[width]"
        style={{ width: `${value}%` }}
      />
    </div>
  );
}

function Points({ verdict }: { verdict: EditalVerdict }) {
  const groups = [
    { items: verdict.strengths, mark: "+", tone: "text-emerald-600" },
    { items: verdict.errors, mark: "×", tone: "text-red-600" },
    { items: verdict.suggestions, mark: "→", tone: "text-sky-600" },
  ];
  return (
    <ul className="mt-2 space-y-0.5 text-xs">
      {groups.flatMap(({ items, mark, tone }) =>
        items.map((item) => (
          <li key={mark + item} className={tone}>
            {mark} {item}
          </li>
        )),
      )}
    </ul>
  );
}

function PooledList({
  title,
  tone,
  items,
}: {
  title: string;
  tone: string;
  items: { modelId: string; text: string }[];
}) {
  return (
    <section className="space-y-2 rounded-xl border p-4">
      <h2 className={`text-xs tracking-wide uppercase ${tone}`}>
        {title} ({items.length})
      </h2>
      <ul className="space-y-1.5 text-sm">
        {items.map((item, i) => (
          <li key={i}>
            {item.text}
            <span className="text-muted-foreground block font-mono text-[11px]">
              {item.modelId}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Paste text, or attach a PDF (parsed by OpenRouter) or a text file (inlined). */
function DocInput({
  label,
  text,
  onText,
  doc,
  onDoc,
  onSubmit,
  rows,
  placeholder,
}: {
  label: string;
  text: string;
  onText: (value: string) => void;
  doc: EditalDoc | null;
  onDoc: (doc: EditalDoc | null) => void;
  onSubmit: () => void;
  rows: number;
  placeholder: string;
}) {
  const [error, setError] = useState<string | null>(null);

  async function attach(file: File | undefined) {
    setError(null);
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) {
      setError("That file is over 10 MB. Export a smaller one.");
      return;
    }
    try {
      if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(file);
        });
        onDoc({ filename: file.name, kind: "pdf", dataUrl });
      } else {
        onDoc({ filename: file.name, kind: "text", text: await file.text() });
      }
    } catch {
      setError("Could not read that file.");
    }
  }

  return (
    <div className="space-y-1.5">
      {doc ? (
        <>
          <span className="text-sm font-medium">{label}</span>
          <div className="flex items-center gap-2 rounded-md border px-3 py-2 text-sm">
            <FileText className="text-muted-foreground size-4 shrink-0" />
            <span className="min-w-0 flex-1 truncate">{doc.filename}</span>
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => onDoc(null)}
              aria-label={`Remove ${label} file`}
            >
              <X />
            </Button>
          </div>
        </>
      ) : (
        <>
          <PromptTextarea
            label={label}
            required
            value={text}
            onChange={onText}
            onSubmit={onSubmit}
            rows={rows}
            placeholder={placeholder}
          />
          <label className="text-muted-foreground flex flex-wrap items-center gap-2 text-xs">
            Or attach a file
            <input
              type="file"
              accept="application/pdf,.pdf,.txt,.md,text/plain,text/markdown"
              onChange={(e) => {
                void attach(e.target.files?.[0]);
                e.target.value = "";
              }}
              className="file:bg-muted file:text-foreground text-xs file:mr-2 file:rounded-md file:border-0 file:px-2 file:py-1"
            />
          </label>
        </>
      )}
      {error && <p className="text-sm text-red-500">{error}</p>}
    </div>
  );
}
