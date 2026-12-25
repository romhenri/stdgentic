import {
  costLabel,
  firstTokenLabel,
  metricsSummary,
  timeLabel,
  tokensLabel,
  type CallMetrics,
} from "@/lib/call-metrics";
import type { OpenRouterModel } from "@/lib/openrouter/types";
import { cn } from "@/lib/utils";

interface Props {
  /** Every call behind the result, or behind the whole run. */
  calls: CallMetrics[];
  byId: Map<string, OpenRouterModel>;
  className?: string;
}

/** Time, tokens and cost in three cells, like the foot of a ResponseColumn. */
export function RunMetrics({ calls, byId, className }: Props) {
  if (calls.length === 0) return null;
  const [only] = calls.length === 1 ? calls : [];

  return (
    <dl
      className={cn(
        "text-muted-foreground grid grid-cols-3 gap-x-3 text-[11px]",
        className,
      )}
    >
      <div>
        <dt className="tracking-wide uppercase opacity-70">
          {only ? "Latency" : "Total time"}
        </dt>
        <dd className="text-foreground font-mono">
          {only && (
            <>
              {firstTokenLabel(only)}
              <span className="text-muted-foreground"> / </span>
            </>
          )}
          <span className={cn(only && "text-muted-foreground")}>
            {timeLabel(calls)}
          </span>
        </dd>
      </div>
      <div>
        <dt className="tracking-wide uppercase opacity-70">Tokens</dt>
        <dd className="text-foreground font-mono">{tokensLabel(calls)}</dd>
      </div>
      <div>
        <dt className="tracking-wide uppercase opacity-70">Est. cost</dt>
        <dd className="text-foreground font-mono">{costLabel(calls, byId)}</dd>
      </div>
    </dl>
  );
}

/** The same on one quiet line, for one step among many. */
export function StepMetrics({ calls, byId, className }: Props) {
  if (calls.length === 0) return null;
  return (
    <p
      className={cn(
        "text-muted-foreground/70 font-mono text-[11px]",
        className,
      )}
    >
      {metricsSummary(calls, byId)}
    </p>
  );
}
