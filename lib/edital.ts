/**
 * Edital: several models grade one proposal against the call's rules
 * (critérios). Each model answers with one JSON verdict that scores every
 * criterion, so the page can rank criteria, compare models and pool their
 * strengths, errors and suggestions.
 */
import type { ChatMessage, ContentPart } from "./openrouter/types";

/** An uploaded document: PDFs go to the file-parser plugin, text is inlined. */
export type EditalDoc =
  | { filename: string; kind: "pdf"; dataUrl: string }
  | { filename: string; kind: "text"; text: string };

export interface CriterionScore {
  name: string;
  /** 0 to 100. */
  score: number;
  comment: string;
}

export interface EditalVerdict {
  /** 0 to 100. */
  overall: number;
  summary: string;
  criteria: CriterionScore[];
  strengths: string[];
  errors: string[];
  suggestions: string[];
}

/** What the model reads for one input: pasted text, an inlined file, or "attached". */
function describe(label: string, text: string, doc: EditalDoc | null): string {
  if (doc?.kind === "pdf")
    return `${label}: the attached PDF "${doc.filename}".`;
  const body = doc?.kind === "text" ? doc.text : text;
  return `${label}:\n<<<\n${body.trim()}\n>>>`;
}

export function buildEditalPrompt(
  proposal: string,
  proposalDoc: EditalDoc | null,
  rules: string,
  rulesDoc: EditalDoc | null,
): string {
  return `You are a strict evaluation panelist for a public call for proposals (edital). Grade the proposal only against the rules and criteria given.

${describe("Rules and evaluation criteria (critérios)", rules, rulesDoc)}

${describe("Proposal", proposal, proposalDoc)}

Score each criterion from the rules out of 100. Every score is on 0 to 100, even when the rules give a criterion its own maximum in points: convert it, so 7 of 10 points is 70. Copy each criterion's name verbatim from the rules, in the order they appear. If the rules give weights, use them for the overall score; otherwise weigh criteria equally. Be specific and cite the proposal where you can.

Reply with one JSON object and nothing else, no prose and no code fence:
{"overall": <integer 0-100>, "summary": "<two sentences>", "criteria": [{"name": "<criterion>", "score": <integer 0-100>, "comment": "<one sentence>"}], "strengths": ["..."], "errors": ["..."], "suggestions": ["..."]}
Errors are failures to meet a rule, missing requirements or factual problems. Keep strengths, errors and suggestions to at most five short items each. Write in the language of the proposal.`;
}

function filePart(doc: EditalDoc): ContentPart[] {
  return doc.kind === "pdf"
    ? [
        {
          type: "file",
          file: { filename: doc.filename, file_data: doc.dataUrl },
        },
      ]
    : [];
}

export function buildEditalMessages(
  proposal: string,
  proposalDoc: EditalDoc | null,
  rules: string,
  rulesDoc: EditalDoc | null,
): ChatMessage[] {
  const text = buildEditalPrompt(proposal, proposalDoc, rules, rulesDoc);
  const files = [rulesDoc, proposalDoc].flatMap((doc) =>
    doc ? filePart(doc) : [],
  );
  return [
    {
      role: "user",
      content: files.length ? [{ type: "text", text }, ...files] : text,
    },
  ];
}

function asStrings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

const clamp = (n: number) => Math.round(Math.min(100, Math.max(0, n)));

/** Widest brace span, like the resume parser: models wrap JSON in prose anyway. */
export function parseEditalVerdict(raw: string): EditalVerdict | null {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start === -1 || end <= start) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.slice(start, end + 1));
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;

  const record = parsed as Record<string, unknown>;
  const overall = Number(record.overall);
  if (!Number.isFinite(overall)) return null;

  const criteria = Array.isArray(record.criteria)
    ? record.criteria.flatMap((item): CriterionScore[] => {
        if (typeof item !== "object" || item === null) return [];
        const c = item as Record<string, unknown>;
        const score = Number(c.score);
        if (typeof c.name !== "string" || !Number.isFinite(score)) return [];
        return [
          {
            name: c.name.trim(),
            score: clamp(score),
            comment: typeof c.comment === "string" ? c.comment : "",
          },
        ];
      })
    : [];

  return {
    overall: clamp(overall),
    summary: typeof record.summary === "string" ? record.summary : "",
    criteria,
    strengths: asStrings(record.strengths),
    errors: asStrings(record.errors),
    suggestions: asStrings(record.suggestions),
  };
}

/** Criterion names match across models when they differ only in case, spacing or punctuation. */
export function criterionKey(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export interface CriterionRanking {
  name: string;
  mean: number;
  /** Max minus min: how far apart the models are on this criterion. */
  spread: number;
  /** Models best first. */
  scores: { modelId: string; score: number; comment: string }[];
}

/** Criteria best first by average score, each with the models ranked on it. */
export function rankCriteria(
  verdicts: { modelId: string; verdict: EditalVerdict }[],
): CriterionRanking[] {
  const groups = new Map<string, CriterionRanking>();
  for (const { modelId, verdict } of verdicts) {
    for (const c of verdict.criteria) {
      const key = criterionKey(c.name);
      const group = groups.get(key) ?? {
        name: c.name,
        mean: 0,
        spread: 0,
        scores: [],
      };
      // A model that repeats a criterion keeps only its first score.
      if (!group.scores.some((s) => s.modelId === modelId)) {
        group.scores.push({ modelId, score: c.score, comment: c.comment });
      }
      groups.set(key, group);
    }
  }
  return [...groups.values()]
    .map((group) => {
      const values = group.scores.map((s) => s.score);
      return {
        ...group,
        mean: Math.round(values.reduce((a, b) => a + b, 0) / values.length),
        spread: Math.max(...values) - Math.min(...values),
        scores: [...group.scores].sort((a, b) => b.score - a.score),
      };
    })
    .sort((a, b) => b.mean - a.mean);
}
