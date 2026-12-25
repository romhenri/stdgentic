/**
 * Turns a run of any service into a Markdown or JSON file. It reads the same
 * payload history saves, so the file says what was run, not what the form
 * says now.
 */
import { AGENT_MODES, parseVerdict, speakerLabel } from "./agents";
import { metricsSummary, type CallMetrics } from "./call-metrics";
import { consensus, parseVerdict as parseAtsVerdict } from "./ats";
import { parseEditalVerdict, rankCriteria } from "./edital";
import { metricsLine, resultToJson } from "./export";
import { entryService, type HistoryEntry } from "./history";
import { passed } from "./judge";
import type { OpenRouterModel } from "./openrouter/types";
import {
  num,
  records,
  savedAttempts,
  savedCalls,
  savedChains,
  savedColumns,
  savedPeople,
  savedTurns,
  str,
} from "./saved-runs";
import type { ColumnRun } from "./use-model-runs";
import { VERBOSITY_STYLES } from "./verbosity";

/** A history entry, or a run on screen that history has no entry for. */
export type ExportableRun = Omit<HistoryEntry, "id" | "createdAt"> & {
  createdAt?: number;
};

type Catalog = Map<string, OpenRouterModel>;

/** Inputs that can be long, so each gets a section of its own. */
const TEXT_INPUTS: Record<string, string> = {
  systemPrompt: "System prompt",
  prompt: "Prompt",
  text: "Original text",
  task: "Task",
  requirement: "Requirement",
  context: "Details",
  outputFormat: "Output format",
  constraints: "Constraints",
  topic: "Topic",
  input: "Input",
  resume: "Resume",
  job: "Job description",
  proposal: "Proposal",
  rules: "Rules",
};

const FILE_INPUTS: Record<string, string> = {
  resumeFile: "Resume",
  proposalFile: "Proposal",
  rulesFile: "Rules",
};

const SETTINGS: Record<string, string> = {
  model: "Model",
  temperature: "Temperature",
  verbosity: "Writing style",
  language: "Output language",
  langA: "Language A",
  langB: "Language B",
  rounds: "Rounds",
  minScore: "Min score",
  challenger: "Challenger",
  judge: "Judge",
  judgeModel: "Judge",
  promptStyle: "Kind of prompt",
  generatorModel: "Written by",
  targetModel: "Will be used with",
};

const isTalk = (run: ExportableRun) => run.tool in AGENT_MODES;

function serviceLabel(run: ExportableRun): string {
  const label =
    entryService({ ...run, id: "", createdAt: 0 })?.label ?? run.tool;
  return label.charAt(0).toUpperCase() + label.slice(1);
}

/** Fenced with more backticks than the text has, so it cannot end the block. */
function fenced(text: string): string[] {
  const longest = Math.max(
    2,
    ...(text.match(/`+/g) ?? []).map((ticks) => ticks.length),
  );
  const fence = "`".repeat(longest + 1);
  return [`${fence}text`, text, fence, ""];
}

function bullets(title: string, items: string[]): string[] {
  return items.length > 0
    ? [`**${title}**`, "", ...items.map((item) => `- ${item}`), ""]
    : [];
}

function errorLines(error: unknown): string[] {
  return str(error) ? [`> Error: ${str(error)}`, ""] : [];
}

function settingLines({ tool, inputs }: ExportableRun, talk: boolean) {
  return Object.entries(SETTINGS).flatMap(([key, label]) => {
    const value = inputs[key];
    if (typeof value !== "number" && !str(value)) return [];
    // The "+1 round" button makes a talk longer than its rounds field says.
    if (talk && key === "rounds") return [];
    // Only a debate has a judge, though every talk saves the field.
    if (key === "judgeModel" && tool !== "debate") return [];
    const shown =
      key === "verbosity"
        ? (VERBOSITY_STYLES.find((style) => style.id === value)?.label ?? value)
        : value;
    return [`- ${label}: ${shown}`];
  });
}

function inputLines(run: ExportableRun): string[] {
  const { inputs } = run;
  const lines: string[] = [];
  for (const [key, label] of Object.entries(TEXT_INPUTS)) {
    const text = str(inputs[key]);
    if (text.trim()) lines.push(`## ${label}`, "", ...fenced(text));
  }
  for (const [key, label] of Object.entries(FILE_INPUTS)) {
    const [file] = records([inputs[key]]);
    if (!file) continue;
    lines.push(`## ${label}`, "", `File: ${str(file.filename)}`, "");
    if (str(file.text)) lines.push(...fenced(str(file.text)));
  }
  const talk = isTalk(run);
  const settings = settingLines(run, talk);
  if (settings.length > 0) lines.push("## Settings", "", ...settings, "");
  if (talk) {
    const people = savedPeople({ ...run, id: "", createdAt: 0 });
    lines.push(
      "## Agents",
      "",
      ...people.map(
        (person, i) =>
          `- Agent ${i + 1}, \`${person.modelId}\`${person.role ? `: ${person.role}` : ""}`,
      ),
      "",
    );
  }
  return lines;
}

/** What a column is called on screen, and the prompt only it ran with. */
function columnInfo(run: ExportableRun, column: ColumnRun) {
  if (run.tool === "experiment") {
    const id = Number(column.modelId.replace("variant-", ""));
    const variant = records(run.inputs.variants).find((v) => v.id === id);
    return {
      label: `Variant ${id}`,
      modelId: str(run.inputs.model),
      prompt: str(variant?.text),
    };
  }
  if (run.tool === "temperature") {
    return {
      label: `T = ${column.modelId}`,
      modelId: str(run.inputs.model),
      temperature: Number(column.modelId),
    };
  }
  return { modelId: column.modelId };
}

/** The scores in a grader's reply, or null when it is not a verdict. */
function columnVerdict(run: ExportableRun, column: ColumnRun) {
  if (run.tool === "ats") return parseAtsVerdict(column.text);
  if (run.tool === "edital") return parseEditalVerdict(column.text);
  return null;
}

function answerLines(run: ExportableRun, column: ColumnRun): string[] {
  const verdict = columnVerdict(run, column);
  if (!verdict) return column.text ? [column.text, ""] : [];
  if ("overall" in verdict) {
    return [
      `**${verdict.overall}/100** ${verdict.summary}`,
      "",
      ...bullets(
        "Criteria",
        verdict.criteria.map(
          (c) =>
            `${c.name}: ${c.score}/100${c.comment ? `. ${c.comment}` : ""}`,
        ),
      ),
      ...bullets("Strengths", verdict.strengths),
      ...bullets("Errors", verdict.errors),
      ...bullets("Suggestions", verdict.suggestions),
    ];
  }
  return [
    `**${verdict.score}/100** ${verdict.summary}`,
    "",
    ...bullets("Strengths", verdict.strengths),
    ...bullets("Gaps", verdict.gaps),
  ];
}

/** The average the page shows above the graders' own scores. */
function overviewLines(run: ExportableRun, columns: ColumnRun[]): string[] {
  const done = columns.filter((column) => column.status === "done");
  const scores = done.flatMap((column) => {
    const verdict = columnVerdict(run, column);
    if (!verdict) return [];
    return ["overall" in verdict ? verdict.overall : verdict.score];
  });
  const agreement = consensus(scores);
  if (!agreement) return [];
  const ranking =
    run.tool === "edital"
      ? rankCriteria(
          done.flatMap((column) => {
            const verdict = parseEditalVerdict(column.text);
            return verdict ? [{ modelId: column.modelId, verdict }] : [];
          }),
        )
      : [];
  return [
    "## Overview",
    "",
    `**${agreement.mean}/100 average**, from ${agreement.min} to ${agreement.max} (models that scored it: ${agreement.count})`,
    "",
    ...bullets(
      "Criteria by average score",
      ranking.map((c) => `${c.name}: ${c.mean}/100, spread ${c.spread}`),
    ),
  ];
}

function columnLines(run: ExportableRun, byId: Catalog): string[] {
  const columns = savedColumns({ ...run, id: "", createdAt: 0 });
  return [
    ...overviewLines(run, columns),
    ...columns.flatMap((column) => {
      const { label, modelId, prompt } = columnInfo(run, column);
      const model = byId.get(modelId);
      return [
        `## ${label ?? model?.name ?? modelId}`,
        "",
        `\`${modelId}\` · ${column.status}`,
        "",
        `_${metricsLine(column, model)}_`,
        "",
        ...(prompt ? fenced(prompt) : []),
        ...errorLines(column.error),
        ...answerLines(run, column),
      ];
    }),
  ];
}

/** Nothing for a run saved before calls were measured. */
function callLines(calls: CallMetrics[], byId: Catalog): string[] {
  return calls.length > 0 ? [`_${metricsSummary(calls, byId)}_`, ""] : [];
}

function chainLines(run: ExportableRun, byId: Catalog): string[] {
  const chains = savedChains({ ...run, id: "", createdAt: 0 });
  return Object.entries(chains).flatMap(([modelId, chain]) => [
    `## ${modelId}`,
    "",
    ...callLines(chain.calls, byId),
    ...chain.hops.flatMap((hop, i) =>
      chain.texts[i]
        ? [`### ${i + 1}. ${hop.from} to ${hop.to}`, "", chain.texts[i], ""]
        : [],
    ),
    ...errorLines(chain.error),
  ]);
}

/** Attempts with the pass or fail the page shows, which a min score decides. */
function gradedAttempts(run: ExportableRun) {
  const minScore = str(run.inputs.minScore).trim();
  const threshold =
    minScore === ""
      ? null
      : Math.min(100, Math.max(0, num(Number(minScore), 0)));
  return savedAttempts({ ...run, id: "", createdAt: 0 }).map(
    ({ text, judgment, calls }) => ({
      text,
      calls,
      judgment: judgment && { ...judgment, pass: passed(judgment, threshold) },
    }),
  );
}

function attemptLines(run: ExportableRun, byId: Catalog): string[] {
  return gradedAttempts(run).flatMap(({ text, judgment, calls = [] }, i) => [
    `## Round ${i + 1}`,
    "",
    ...callLines(calls, byId),
    ...(judgment
      ? [`**${judgment.score}/100 ${judgment.pass ? "pass" : "fail"}**`, ""]
      : []),
    text,
    "",
    ...(judgment?.feedback ? [`> Judge: ${judgment.feedback}`, ""] : []),
  ]);
}

function talkLines(run: ExportableRun, byId: Catalog): string[] {
  const entry = { ...run, id: "", createdAt: 0 };
  const people = savedPeople(entry);
  const mode = Object.values(AGENT_MODES).find((m) => m.id === run.tool);
  const nameOf = (speaker: number) =>
    mode?.hideRoleLabels
      ? `Agent ${speaker + 1}`
      : speakerLabel(people, speaker);
  const lines = savedTurns(entry).flatMap((turn, i) => [
    `## ${i + 1}. ${nameOf(turn.speaker)}`,
    "",
    ...callLines(turn.calls ?? [], byId),
    turn.text,
    "",
  ]);
  const raw = str(run.outputs.verdict);
  if (!raw) return lines;
  const verdict = parseVerdict(raw, people.length);
  if (!verdict) return [...lines, "## Verdict", "", raw, ""];
  return [
    ...lines,
    "## Verdict",
    "",
    ...verdict.scores.map(
      ({ score, reason }, i) => `- ${nameOf(i)}: ${score}/10. ${reason}`,
    ),
    "",
    `**Winner: ${nameOf(verdict.winner)}.** ${verdict.summary}`,
    "",
  ];
}

/** For services that make several calls per run, one after another. */
function totalLines(run: ExportableRun, byId: Catalog): string[] {
  const calls = savedCalls(run.metrics.calls);
  if (calls.length < 2) return [];
  return ["## Total", "", ...callLines(calls, byId)];
}

function resultLines(run: ExportableRun, byId: Catalog): string[] {
  const { outputs } = run;
  if (outputs.responses) return columnLines(run, byId);
  if (outputs.chains) return chainLines(run, byId);
  if (outputs.attempts) return attemptLines(run, byId);
  if (outputs.turns) return talkLines(run, byId);
  const text = str(outputs.text) || str(outputs.prompt);
  if (!text) return [];
  const calls = savedCalls(run.metrics.calls);
  return ["## Result", "", ...callLines(calls, byId), text, ""];
}

export function runToMarkdown(run: ExportableRun, byId: Catalog): string {
  return [
    `# ${serviceLabel(run)}`,
    "",
    ...(run.createdAt
      ? [`Run at ${new Date(run.createdAt).toISOString()}`, ""]
      : []),
    ...inputLines(run),
    ...resultLines(run, byId),
    ...totalLines(run, byId),
    ...errorLines(run.outputs.error),
  ].join("\n");
}

function resultsToJson(run: ExportableRun, byId: Catalog) {
  const { outputs } = run;
  if (outputs.responses) {
    const columns = savedColumns({ ...run, id: "", createdAt: 0 });
    return {
      results: columns.map((column) => {
        const { modelId, ...info } = columnInfo(run, column);
        const verdict = columnVerdict(run, column);
        return {
          ...info,
          ...resultToJson({ ...column, modelId }, byId.get(modelId)),
          ...(verdict && { verdict }),
        };
      }),
    };
  }
  if (outputs.attempts) return { ...outputs, attempts: gradedAttempts(run) };
  if (str(outputs.verdict)) {
    const people = records(run.inputs.people).length;
    return {
      ...outputs,
      verdict: parseVerdict(str(outputs.verdict), people) ?? outputs.verdict,
    };
  }
  return outputs;
}

export function runToJson(run: ExportableRun, byId: Catalog): string {
  return JSON.stringify(
    {
      service: serviceLabel(run),
      exportedAt: new Date().toISOString(),
      ranAt: run.createdAt ? new Date(run.createdAt).toISOString() : null,
      inputs: run.inputs,
      models: run.models,
      ...resultsToJson(run, byId),
      // Columns carry their own metrics, next to each answer.
      ...(!run.outputs.responses && { metrics: run.metrics }),
    },
    null,
    2,
  );
}

/** Names the service, so exports from several can share a folder. */
export function runFilename(run: ExportableRun): string {
  const service = serviceLabel(run)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-");
  return `stdgentic-${service}`;
}
