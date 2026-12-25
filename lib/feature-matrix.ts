import { NAV_GROUPS, type NavItem } from "./nav";

/**
 * Prompted services run on the same page, so they share one key. Translate has
 * its own because it takes no writing style.
 */
export type ServiceKey =
  | "compare"
  | "experiment"
  | "temperature"
  | "generate"
  | "backtranslate"
  | "judge"
  | "ats"
  | "edital"
  | "debate"
  | "brainstorm"
  | "interview"
  | "conversation"
  | "prompted"
  | "translate";

export type Support = "yes" | "partial" | "gap" | "na";

export interface Feature {
  id: string;
  label: string;
  description: string;
  yes: readonly ServiceKey[];
  /** Has some of it; the note says what is missing. */
  partial?: { services: readonly ServiceKey[]; note: string };
  /** Would not make sense there; the note says why. */
  na?: { services: readonly ServiceKey[]; note: string }[];
}

export interface FeatureGroup {
  title: string;
  features: Feature[];
}

/** Services that show results in the shared ResponseColumn. */
const COLUMNS = [
  "compare",
  "experiment",
  "temperature",
  "ats",
  "edital",
] as const;
const TALKS = ["debate", "brainstorm", "interview", "conversation"] as const;

/**
 * Which service has which feature. A service listed nowhere in a feature is a
 * gap, so a new service starts as all gaps until it is filled in here.
 * feature-matrix.test.ts checks these claims against the pages' source.
 */
export const FEATURE_GROUPS: FeatureGroup[] = [
  {
    title: "input",
    features: [
      {
        id: "writing-style",
        label: "writing style",
        description: "Pick an answer style, such as TL;DR or Deep dive.",
        yes: ["compare", "experiment", "temperature", ...TALKS, "prompted"],
        na: [
          {
            services: [
              "generate",
              "backtranslate",
              "judge",
              "ats",
              "edital",
              "translate",
            ],
            note: "Its output is a score, a prompt or a translation, not free text.",
          },
        ],
      },
      {
        id: "lang-choice",
        label: "lang choice",
        description:
          "Pick the language instead of asking for it in the prompt.",
        yes: [
          "backtranslate",
          "judge",
          "ats",
          ...TALKS,
          "prompted",
          "translate",
        ],
      },
      {
        id: "system-prompt",
        label: "optional system prompt",
        description: "Write your own system prompt.",
        yes: ["compare", "experiment", "temperature"],
        partial: { services: TALKS, note: "One role line per agent." },
        na: [
          {
            services: [
              "generate",
              "backtranslate",
              "judge",
              "ats",
              "edital",
              "prompted",
              "translate",
            ],
            note: "The service writes this prompt itself.",
          },
        ],
      },
      {
        id: "temperature",
        label: "temperature",
        description: "Set the sampling temperature.",
        yes: ["compare", "experiment", "temperature"],
        na: [
          {
            services: ["backtranslate", "ats", "edital"],
            note: "Fixed at 0 to keep results steady.",
          },
        ],
      },
      {
        id: "max-tokens",
        label: "max tokens",
        description: "Cap the length of each answer.",
        yes: ["compare"],
      },
      {
        id: "file-input",
        label: "file input",
        description: "Attach a file instead of pasting text.",
        yes: ["edital"],
        partial: { services: ["ats"], note: "PDF only, no .txt or .md." },
      },
    ],
  },
  {
    title: "run",
    features: [
      {
        id: "several-models",
        label: "several models",
        description: "More than one model takes part in a run.",
        yes: ["compare", "backtranslate", "judge", "ats", "edital", ...TALKS],
        na: [
          {
            services: ["experiment", "temperature"],
            note: "One model on purpose, so only the prompt or temperature changes.",
          },
        ],
      },
      {
        id: "add-run",
        label: "add new run",
        description:
          "After a run, add one more model, prompt, temperature or round and keep the rest.",
        yes: [...COLUMNS, ...TALKS],
      },
      {
        id: "rerun-one",
        label: "rerun one",
        description: "Repeat one result without rerunning the others.",
        yes: [...COLUMNS, "backtranslate"],
        na: [
          {
            services: ["judge", ...TALKS],
            note: "Each step builds on the one before it.",
          },
          {
            services: ["generate", "prompted", "translate"],
            note: "There is only one result, so running again covers it.",
          },
        ],
      },
      {
        id: "stop",
        label: "stop",
        description: "Cancel a run while it is streaming.",
        yes: [
          ...COLUMNS,
          "generate",
          "backtranslate",
          "judge",
          ...TALKS,
          "prompted",
          "translate",
        ],
      },
    ],
  },
  {
    title: "result",
    features: [
      {
        id: "comp",
        label: "comp",
        description: "Compare results side by side.",
        yes: [...COLUMNS, "backtranslate"],
        na: [
          {
            services: ["judge", ...TALKS],
            note: "One thread of turns, with no parallel results to compare.",
          },
        ],
      },
      {
        id: "sync-scroll",
        label: "sync scroll",
        description: "Scroll every column together.",
        yes: ["compare", "experiment", "temperature"],
        na: [
          {
            services: ["generate", "judge", ...TALKS, "prompted", "translate"],
            note: "It has no side-by-side columns.",
          },
        ],
      },
      {
        id: "markdown",
        label: "markdown render",
        description: "Flip a result between raw text and rendered Markdown.",
        yes: [...COLUMNS, "judge", ...TALKS, "prompted", "translate"],
      },
      {
        id: "full-screen",
        label: "expand",
        description: "Open one result in a large window.",
        yes: COLUMNS,
      },
      {
        id: "metrics",
        label: "time, tokens, cost",
        description: "Show what each result took and cost.",
        yes: [
          ...COLUMNS,
          "generate",
          "backtranslate",
          "judge",
          ...TALKS,
          "prompted",
          "translate",
        ],
      },
      {
        id: "score",
        label: "auto score",
        description: "Grade the results with a score or a verdict.",
        yes: ["judge", "ats", "edital", "debate"],
        partial: {
          services: ["temperature", "backtranslate"],
          note: "Only a text match: word overlap, or identical or not.",
        },
        na: [
          {
            services: ["conversation"],
            note: "It has no goal or winner by design.",
          },
        ],
      },
    ],
  },
  {
    title: "keep",
    features: [
      {
        id: "copy",
        label: "copy",
        description: "Copy a result with one click.",
        yes: [
          ...COLUMNS,
          "generate",
          "backtranslate",
          "judge",
          ...TALKS,
          "prompted",
          "translate",
        ],
      },
      {
        id: "export",
        label: "export results",
        description: "Save the run as a Markdown or JSON file.",
        yes: [
          ...COLUMNS,
          "generate",
          "backtranslate",
          "judge",
          ...TALKS,
          "prompted",
          "translate",
        ],
      },
      {
        id: "history",
        label: "history",
        description: "Save the run, ready to reopen later.",
        yes: [
          ...COLUMNS,
          "generate",
          "backtranslate",
          "judge",
          ...TALKS,
          "prompted",
          "translate",
        ],
      },
      {
        id: "send-to",
        label: "send to",
        description: "Pass the result on to another service.",
        yes: ["generate"],
      },
    ],
  },
];

export const FEATURES: Feature[] = FEATURE_GROUPS.flatMap((g) => g.features);

/** The sidebar groups you can run, without the prompted hub page. */
export const MATRIX_SERVICES: { title: string; items: NavItem[] }[] =
  NAV_GROUPS.flatMap((group) =>
    group.title
      ? [
          {
            title: group.title,
            items: group.items.filter((item) => item.href !== "/prompted"),
          },
        ]
      : [],
  );

export function serviceKey(href: string): string {
  if (href === "/prompted/translate") return "translate";
  return href.startsWith("/prompted/")
    ? "prompted"
    : href.slice(href.lastIndexOf("/") + 1);
}

export function supportOf(
  feature: Feature,
  href: string,
): { support: Support; note?: string } {
  const has = (services: readonly string[]) =>
    services.includes(serviceKey(href));
  if (has(feature.yes)) return { support: "yes" };
  if (feature.partial && has(feature.partial.services)) {
    return { support: "partial", note: feature.partial.note };
  }
  const na = feature.na?.find((entry) => has(entry.services));
  return na ? { support: "na", note: na.note } : { support: "gap" };
}

/** Full support only, out of the cells where the feature makes sense. */
export function coverage(cells: Support[]): { have: number; of: number } {
  return {
    have: cells.filter((cell) => cell === "yes").length,
    of: cells.filter((cell) => cell !== "na").length,
  };
}
