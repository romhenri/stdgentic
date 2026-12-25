"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { FileText, Play, RotateCw, Square, X } from "lucide-react";
import { RunExportMenu } from "@/components/export-menu";
import { KeyGate } from "@/components/key-gate";
import { LanguageField } from "@/components/language-field";
import { MissingFilesNote } from "@/components/missing-files-note";
import { ModelPicker } from "@/components/model-picker";
import { PromptTextarea } from "@/components/prompt-textarea";
import { ResponseColumn } from "@/components/response-column";
import { Button } from "@/components/ui/button";
import {
  PDF_PLUGINS,
  buildAtsMessages,
  consensus,
  parseVerdict,
  type ResumePdf,
} from "@/lib/ats";
import { withLanguage } from "@/lib/languages";
import { useReopened, useRunHistory } from "@/lib/run-history";
import {
  columnsToSaved,
  savedColumns,
  savedDoc,
  savedLanguage,
  str,
  strings,
} from "@/lib/saved-runs";
import { PAGE_CONTAINER } from "@/lib/layout";
import { useModelCatalog } from "@/lib/openrouter/models";
import { useModelRuns, type RunRequest } from "@/lib/use-model-runs";
import { useAppStore, useDefaultModels } from "@/store/app-store";
import { toast } from "sonner";

const MIN_MODELS = 2;
const MAX_MODELS = 6;
/** The PDF travels base64-encoded inside every request, once per model. */
const MAX_PDF_BYTES = 10 * 1024 * 1024;

export default function AtsPage() {
  return (
    <KeyGate>
      <Ats />
    </KeyGate>
  );
}

function Ats() {
  const apiKey = useAppStore((s) => s.apiKey ?? "");
  const defaultModels = useDefaultModels();
  const { byId } = useModelCatalog();
  const reopened = useReopened("ats");
  const saved = reopened?.inputs;
  const { runs, busy, start, add, rerun, cancel, cancelAll, remove } =
    useModelRuns(savedColumns(reopened));
  const history = useRunHistory({
    tool: "ats",
    reopened,
    results: runs,
    settled: runs.length > 0 && !busy,
    toSaved: columnsToSaved,
  });

  const [resume, setResume] = useState(str(saved?.resume));
  const [job, setJob] = useState(str(saved?.job));
  const [language, setLanguage] = useState(() => savedLanguage(saved));
  /** Files a reopened run used, until a new run replaces it. */
  const [missing, setMissing] = useState<string[]>(() =>
    strings([savedDoc(saved?.resumeFile).missing]),
  );
  const [pdf, setPdf] = useState<ResumePdf | null>(null);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [models, setModels] = useState<string[]>(() =>
    reopened ? strings(reopened.models) : defaultModels.slice(0, MIN_MODELS),
  );
  /**
   * The brief the columns on screen were graded against, captured when the
   * run started. A model added afterwards gets that same brief, so editing
   * the resume mid-run cannot leave two columns scoring different text.
   */
  const scored = useRef<RunRequest | null>(null);

  // A reopened run goes on with the brief its saved inputs describe. Without
  // its PDF there is no such brief, so it can only be read or run afresh.
  useEffect(() => {
    if (reopened && missing.length === 0) scored.current = buildRequest();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const canRun =
    (pdf !== null || resume.trim() !== "") &&
    models.length >= MIN_MODELS &&
    models.length <= MAX_MODELS;

  /** Every model is graded on the identical brief, or the scores mean nothing. */
  function buildRequest() {
    return {
      apiKey,
      messages: withLanguage(buildAtsMessages(resume, job, pdf), language),
      plugins: pdf ? PDF_PLUGINS : undefined,
      temperature: 0,
    };
  }

  function attachPdf(file: File | undefined) {
    setPdfError(null);
    if (!file) return;
    if (file.size > MAX_PDF_BYTES) {
      setPdfError("That PDF is over 10 MB. Export a smaller one.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () =>
      setPdf({ filename: file.name, dataUrl: String(reader.result) });
    reader.onerror = () => setPdfError("Could not read that file.");
    reader.readAsDataURL(file);
  }

  function run() {
    const request = canRun ? buildRequest() : null;
    if (!request) return;
    history.begin({
      resume: pdf ? "" : resume,
      job,
      language,
      resumeFile: pdf && { filename: pdf.filename },
    });
    setMissing([]);
    scored.current = request;
    start(models, request);
  }

  /** Picker changes after a run add or drop one column instead of restarting. */
  function changeModels(next: string[]) {
    setModels(next);
    const request = scored.current;
    if (runs.length === 0) return;
    for (const modelId of next) {
      if (request && !runs.some((run) => run.modelId === modelId)) {
        add(modelId, request);
      }
    }
    for (const run of runs) {
      if (!next.includes(run.modelId)) remove(run.modelId);
    }
  }

  const verdicts = useMemo(
    () => runs.map((run) => ({ run, verdict: parseVerdict(run.text) })),
    [runs],
  );
  const agreement = consensus(
    verdicts
      .filter(({ run }) => run.status === "done")
      .map(({ verdict }) => verdict?.score)
      .filter((score): score is number => score !== undefined),
  );

  return (
    <main className={`flex-1 space-y-4 py-6 ${PAGE_CONTAINER}`}>
      <div className="space-y-3 rounded-xl border p-4">
        {pdf ? (
          <div className="space-y-1.5">
            <span className="text-sm font-medium">Resume</span>
            <div className="flex items-center gap-2 rounded-md border px-3 py-2 text-sm">
              <FileText className="text-muted-foreground size-4 shrink-0" />
              <span className="min-w-0 flex-1 truncate">{pdf.filename}</span>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => setPdf(null)}
                aria-label="Remove PDF"
              >
                <X />
              </Button>
            </div>
            <p className="text-muted-foreground text-xs">
              OpenRouter extracts the text with its free file-parser plugin, so
              every model grades the same text.
            </p>
          </div>
        ) : (
          <PromptTextarea
            label="Resume"
            required
            value={resume}
            onChange={setResume}
            onSubmit={run}
            rows={12}
            placeholder="Paste the full resume text here, or attach a PDF below."
            hint="Sent straight from this app to each model. Strip anything you would not want a model to see."
          />
        )}
        {!pdf && (
          <label className="text-muted-foreground flex flex-wrap items-center gap-2 text-xs">
            Or attach a PDF
            <input
              type="file"
              accept="application/pdf"
              onChange={(e) => {
                attachPdf(e.target.files?.[0]);
                e.target.value = "";
              }}
              className="file:bg-muted file:text-foreground text-xs file:mr-2 file:rounded-md file:border-0 file:px-2 file:py-1"
            />
          </label>
        )}
        <MissingFilesNote files={missing} />
        {pdfError && <p className="text-sm text-red-500">{pdfError}</p>}
        <PromptTextarea
          label="Job description"
          value={job}
          onChange={setJob}
          onSubmit={run}
          rows={4}
          placeholder="Optional. Paste the posting to score against it."
        />
        <LanguageField value={language} onChange={setLanguage} />

        <div className="space-y-1.5">
          <ModelPicker
            mode="multi"
            value={models}
            onChange={changeModels}
            max={MAX_MODELS}
            placeholder="Pick 2 to 6 graders"
          />
          {models.length < MIN_MODELS && (
            <p className="text-muted-foreground text-xs">
              Pick at least {MIN_MODELS} models, so you can see whether they
              agree.
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button onClick={run} disabled={!canRun || busy}>
            <Play /> Score
          </Button>
          {busy ? (
            <Button variant="outline" onClick={cancelAll}>
              <Square /> Cancel all
            </Button>
          ) : (
            runs.length > 0 && (
              <Button variant="outline" onClick={run} disabled={!canRun}>
                <RotateCw /> Score again
              </Button>
            )
          )}
          {runs.length > 0 && (
            <RunExportMenu getRun={history.current} disabled={busy} />
          )}
        </div>
      </div>

      {agreement && (
        <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1 rounded-xl border p-4">
          <div>
            <span className="text-3xl font-semibold">{agreement.mean}</span>
            <span className="text-muted-foreground text-sm">/100 average</span>
          </div>
          <p className="text-muted-foreground text-sm">
            {agreement.count} models scored it {agreement.min} to{" "}
            {agreement.max}.{" "}
            {agreement.spread <= 10
              ? "They broadly agree."
              : `They disagree by ${agreement.spread} points, so read the reasons below.`}
          </p>
        </div>
      )}

      {runs.length === 0 ? (
        <div className="text-muted-foreground rounded-xl border border-dashed p-10 text-center text-sm">
          Paste a resume, pick a few models, and see whether they agree on how
          good it is.
        </div>
      ) : (
        <>
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {verdicts.map(({ run, verdict }) => (
              <li key={run.modelId} className="rounded-xl border p-3">
                <div className="flex items-baseline gap-2">
                  <span className="truncate font-mono text-xs">
                    {run.modelId}
                  </span>
                  <span className="ml-auto text-2xl font-semibold tabular-nums">
                    {verdict ? verdict.score : "—"}
                  </span>
                </div>
                <div
                  className="bg-muted mt-2 h-1.5 overflow-hidden rounded-full"
                  role="presentation"
                >
                  <div
                    className="bg-foreground h-full transition-[width]"
                    style={{ width: `${verdict?.score ?? 0}%` }}
                  />
                </div>
                <p className="text-muted-foreground mt-2 text-sm">
                  {verdict?.summary ||
                    (run.status === "error"
                      ? "Failed, see the column below."
                      : run.status === "done"
                        ? "No usable JSON verdict came back."
                        : "Scoring…")}
                </p>
                {verdict && verdict.strengths.length > 0 && (
                  <ul className="mt-2 space-y-0.5 text-xs">
                    {verdict.strengths.map((item) => (
                      <li key={item} className="text-emerald-600">
                        + {item}
                      </li>
                    ))}
                  </ul>
                )}
                {verdict && verdict.gaps.length > 0 && (
                  <ul className="mt-1 space-y-0.5 text-xs">
                    {verdict.gaps.map((item) => (
                      <li key={item} className="text-amber-600">
                        − {item}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>

          <div className="grid gap-3 sm:grid-flow-col sm:auto-cols-[minmax(21rem,1fr)] sm:overflow-x-auto sm:pb-2">
            {runs.map((columnRun) => (
              <ResponseColumn
                key={columnRun.modelId}
                run={columnRun}
                model={byId.get(columnRun.modelId)}
                onRerun={() => {
                  if (scored.current) {
                    rerun(columnRun.modelId, scored.current);
                  } else {
                    toast.info("Attach the PDF again and press Score.");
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
        </>
      )}
    </main>
  );
}
