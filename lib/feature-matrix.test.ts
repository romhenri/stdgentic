import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  coverage,
  FEATURES,
  MATRIX_SERVICES,
  serviceKey,
  supportOf,
} from "./feature-matrix";

const HREFS = MATRIX_SERVICES.flatMap((g) => g.items.map((item) => item.href));

function sourceOf(href: string): string {
  if (href.startsWith("/agents/")) {
    return readFileSync("components/agent-conversation.tsx", "utf8");
  }
  if (href.startsWith("/prompted/")) {
    return readFileSync("app/prompted/[slug]/prompted-runner.tsx", "utf8");
  }
  return readFileSync(`app${href}/page.tsx`, "utf8");
}

/** What a page's source contains when it has the feature. */
const MARKERS: Record<string, RegExp> = {
  "writing-style": /<VerbosityPicker/,
  "lang-choice": /<LanguageField|LANGUAGES/,
  "system-prompt": /<SystemPromptField|setPerson\(/,
  "max-tokens": /setMaxTokens/,
  "file-input": /type="file"/,
  "add-run": /changeModels|run\(1\)|addRuns/,
  "rerun-one": /<ResponseColumn|function rerun\(/,
  stop: /cancelAll|\.abort\(\)/,
  "sync-scroll": /syncScroll/,
  markdown: /<(ResponseColumn|RenderableText|MarkdownToggle)/,
  "full-screen": /<ResponseColumn/,
  metrics: /<(ResponseColumn|RunMetrics)/,
  copy: /<(ResponseColumn|RenderableText|CopyButton)/,
  export: /<(Run)?ExportMenu/,
  history: /(recordEntry|saveRun|useRunHistory)\(/,
};

/** In the shared runner's source, but hidden on this service's page. */
const HIDDEN: Record<string, string[]> = {
  "writing-style": ["/prompted/translate"],
};

describe("feature matrix", () => {
  it.each(Object.keys(MARKERS))("matches the pages' source for %s", (id) => {
    const feature = FEATURES.find((f) => f.id === id)!;
    const claimed = HREFS.filter((href) =>
      ["yes", "partial"].includes(supportOf(feature, href).support),
    );
    const found = HREFS.filter(
      (href) => !HIDDEN[id]?.includes(href) && MARKERS[id].test(sourceOf(href)),
    );
    expect(claimed).toEqual(found);
  });

  it("only names services that exist, each once per feature", () => {
    const known = new Set(HREFS.map(serviceKey));
    for (const feature of FEATURES) {
      const named = [
        ...feature.yes,
        ...(feature.partial?.services ?? []),
        ...(feature.na ?? []).flatMap((entry) => entry.services),
      ];
      expect(new Set(named).size, feature.id).toBe(named.length);
      expect(
        named.filter((key) => !known.has(key)),
        feature.id,
      ).toEqual([]);
    }
  });

  it("leaves n/a cells out of the coverage", () => {
    expect(coverage(["yes", "partial", "gap", "na"])).toEqual({
      have: 1,
      of: 3,
    });
  });
});
