"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Maximize2,
  MoreVertical,
  RotateCw,
  Square,
  Trash2,
} from "lucide-react";
import { CopyButton } from "@/components/copy-button";
import { Markdown, MarkdownToggle } from "@/components/markdown";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { estimateCost, formatUsd } from "@/lib/cost";
import { isOllamaModel, subscriptionOf } from "@/lib/openrouter/client";
import type { OpenRouterModel } from "@/lib/openrouter/types";
import type { ColumnRun, RunStatus } from "@/lib/use-model-runs";
import { cn } from "@/lib/utils";

const STATUS_STYLE: Record<RunStatus, { dot: string; label: string }> = {
  queued: { dot: "bg-muted-foreground animate-pulse", label: "Queued" },
  streaming: { dot: "bg-sky-400 animate-pulse", label: "Streaming" },
  done: { dot: "bg-emerald-400", label: "Done" },
  error: { dot: "bg-destructive", label: "Error" },
  cancelled: { dot: "bg-amber-400", label: "Cancelled" },
};

/** Turns an OpenRouter failure into something a human can act on. */
function errorAdvice(run: ColumnRun): string | null {
  switch (run.errorKind) {
    case "unauthorized":
      return "Check your key in Settings, it may have been revoked.";
    case "no_credits":
      return "Top up your OpenRouter account, then retry.";
    case "rate_limited":
      return "This provider is throttling you. Wait a few seconds and retry.";
    case "network":
      return "The request never reached openrouter.ai. Check your connection.";
    default:
      return null;
  }
}

function Metrics({
  run,
  model,
}: {
  run: ColumnRun;
  model: OpenRouterModel | undefined;
}) {
  const cost = estimateCost(model, run.usage ?? undefined);

  return (
    <dl className="text-muted-foreground grid grid-cols-3 gap-x-3 border-t px-4 py-2.5 text-[11px]">
      <div>
        <dt className="uppercase tracking-wide opacity-70">Latency</dt>
        <dd className="text-foreground font-mono">
          {run.ttftMs === null ? "–" : `${Math.round(run.ttftMs)}ms`}
          <span className="text-muted-foreground">
            {run.totalMs === null ? "" : ` / ${Math.round(run.totalMs)}ms`}
          </span>
        </dd>
      </div>
      <div>
        <dt className="uppercase tracking-wide opacity-70">Tokens</dt>
        <dd className="text-foreground font-mono">
          {run.usage
            ? `${run.usage.prompt_tokens}/${run.usage.completion_tokens}`
            : "–"}
        </dd>
      </div>
      <div>
        <dt className="uppercase tracking-wide opacity-70">Est. cost</dt>
        <dd className="text-foreground font-mono">
          {model && isOllamaModel(model.id)
            ? "local"
            : model && subscriptionOf(model.id)
              ? "subscription"
              : formatUsd(cost)}
        </dd>
      </div>
    </dl>
  );
}

interface ResponseColumnProps {
  run: ColumnRun;
  model: OpenRouterModel | undefined;
  /** Replaces the model name as the column title. */
  label?: string;
  /** One line under the header, such as how it compares to another column. */
  note?: string;
  onRerun: () => void;
  onCancel: () => void;
  onRemove: () => void;
  /** Set when sync scroll is on; receives this column's scroll ratio. */
  onScroll?: (ratio: number) => void;
  scrollRatio?: number | null;
}

export function ResponseColumn({
  run,
  model,
  label,
  note,
  onRerun,
  onCancel,
  onRemove,
  onScroll,
  scrollRatio,
}: ResponseColumnProps) {
  const [expanded, setExpanded] = useState(false);
  const [rendered, setRendered] = useState(true);
  const bodyRef = useRef<HTMLDivElement>(null);
  const applyingRemote = useRef(false);

  const active = run.status === "queued" || run.status === "streaming";
  const status = STATUS_STYLE[run.status];
  const advice = errorAdvice(run);

  // Mirror another column's scroll position when sync scroll is enabled.
  useEffect(() => {
    const node = bodyRef.current;
    if (!node || scrollRatio === null || scrollRatio === undefined) return;
    const target = scrollRatio * (node.scrollHeight - node.clientHeight);
    if (Math.abs(node.scrollTop - target) < 2) return;
    applyingRemote.current = true;
    node.scrollTop = target;
  }, [scrollRatio]);

  const body = (
    <div
      ref={bodyRef}
      onScroll={(event) => {
        if (applyingRemote.current) {
          applyingRemote.current = false;
          return;
        }
        const node = event.currentTarget;
        const scrollable = node.scrollHeight - node.clientHeight;
        if (scrollable > 0) onScroll?.(node.scrollTop / scrollable);
      }}
      className="min-h-0 flex-1 overflow-y-auto px-4 py-3"
    >
      {run.error ? (
        <div className="text-sm">
          <p className="text-destructive flex items-start gap-1.5">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            <span>{run.error}</span>
          </p>
          {advice && (
            <p className="text-muted-foreground mt-2 text-xs">{advice}</p>
          )}
          <Button
            variant="outline"
            size="sm"
            className="mt-3"
            onClick={onRerun}
          >
            <RotateCw /> Retry
          </Button>
        </div>
      ) : run.text && rendered ? (
        <Markdown>{run.text}</Markdown>
      ) : run.text ? (
        <pre className="font-mono text-[13px] leading-relaxed whitespace-pre-wrap">
          {run.text}
        </pre>
      ) : run.status === "cancelled" ? (
        <p className="text-muted-foreground text-sm">
          Cancelled before any output arrived.
        </p>
      ) : active ? (
        <div className="space-y-2">
          <Skeleton className="h-3 w-[92%]" />
          <Skeleton className="h-3 w-[78%]" />
          <Skeleton className="h-3 w-[85%]" />
        </div>
      ) : (
        <p className="text-muted-foreground text-sm">No output.</p>
      )}
    </div>
  );

  return (
    <>
      {/* A pane: its border lights up while focus is inside, like tmux. */}
      <section
        className={cn(
          "bg-card focus-within:border-primary flex min-h-[22rem] flex-col overflow-hidden border sm:min-h-0",
          // A column grows with its text, so it only scrolls once capped.
          onScroll && "max-h-[75vh]",
        )}
      >
        <header className="flex items-center gap-2 border-b px-4 py-2.5">
          <span
            className={cn("size-2 shrink-0 rounded-full", status.dot)}
            role="img"
            aria-label={status.label}
            title={status.label}
          />
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-medium">
              {label ?? model?.name ?? run.modelId}
            </div>
            <div className="text-muted-foreground truncate font-mono text-[11px]">
              {model?.id ?? run.modelId}
            </div>
          </div>

          <MarkdownToggle
            pressed={rendered}
            onToggle={() => setRendered((value) => !value)}
          />
          <CopyButton text={run.text} />

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Column actions"
              >
                <MoreVertical />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => setExpanded(true)}>
                <Maximize2 /> Expand
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={onRerun}>
                <RotateCw /> Rerun this column
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={onCancel} disabled={!active}>
                <Square /> Cancel
              </DropdownMenuItem>
              <DropdownMenuItem variant="destructive" onSelect={onRemove}>
                <Trash2 /> Remove column
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </header>

        {note && (
          <p className="text-muted-foreground border-b px-4 py-1.5 text-xs">
            {note}
          </p>
        )}
        {body}
        <Metrics run={run} model={model} />
      </section>

      <Dialog open={expanded} onOpenChange={setExpanded}>
        <DialogContent className="flex h-[85vh] max-w-[min(64rem,calc(100vw-2rem))] flex-col">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {label ?? model?.name ?? run.modelId}
              <MarkdownToggle
                pressed={rendered}
                onToggle={() => setRendered((value) => !value)}
              />
              <CopyButton text={run.text} size="sm" />
            </DialogTitle>
          </DialogHeader>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {run.text && rendered ? (
              <Markdown>{run.text}</Markdown>
            ) : (
              <pre className="font-mono text-sm leading-relaxed whitespace-pre-wrap">
                {run.text || "No output."}
              </pre>
            )}
          </div>
          <Metrics run={run} model={model} />
        </DialogContent>
      </Dialog>
    </>
  );
}
