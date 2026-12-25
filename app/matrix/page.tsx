import Link from "next/link";
import { Fragment } from "react";
import {
  coverage,
  FEATURE_GROUPS,
  FEATURES,
  MATRIX_SERVICES,
  supportOf,
  type Support,
} from "@/lib/feature-matrix";
import { PAGE_CONTAINER } from "@/lib/layout";
import { cn } from "@/lib/utils";

const MARK: Record<Support, { sign: string; label: string; tone: string }> = {
  yes: { sign: "✓", label: "has it", tone: "text-emerald-400" },
  partial: { sign: "~", label: "partial", tone: "text-primary" },
  gap: { sign: "×", label: "missing", tone: "text-red-400" },
  na: {
    sign: "-",
    label: "does not apply",
    tone: "text-muted-foreground/50",
  },
};

const SERVICES = MATRIX_SERVICES.flatMap((group) =>
  group.items.map((item, i) => ({ ...item, startsGroup: i === 0 })),
);

function Count({ cells }: { cells: Support[] }) {
  const { have, of } = coverage(cells);
  return (
    <>
      {have}
      <span className="text-muted-foreground">/{of}</span>
    </>
  );
}

export default function MatrixPage() {
  return (
    <main className={`flex-1 py-8 ${PAGE_CONTAINER}`}>
      <h1 className="text-lg font-semibold">Feature matrix</h1>
      <p className="text-muted-foreground mt-1 text-sm">
        Which service has which feature, to see what to improve next.
      </p>
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs">
        {Object.values(MARK).map((mark) => (
          <li key={mark.label}>
            <span className={cn("mr-1.5", mark.tone)}>{mark.sign}</span>
            <span className="text-muted-foreground">{mark.label}</span>
          </li>
        ))}
        <li className="text-muted-foreground">
          Totals count full support, where the feature applies.
        </li>
      </ul>

      <div className="mt-6 overflow-x-auto border">
        <table className="w-full border-collapse text-[13px]">
          <thead>
            <tr className="text-muted-foreground/70 text-[10px] uppercase">
              <td className="bg-background sticky left-0 z-10" />
              {MATRIX_SERVICES.map((group) => (
                <th
                  key={group.title}
                  scope="colgroup"
                  colSpan={group.items.length}
                  className="border-l px-1 pt-2 font-normal"
                >
                  {group.title}
                </th>
              ))}
              <td className="border-l" />
            </tr>
            <tr className="align-bottom">
              <th
                scope="col"
                className="bg-background text-muted-foreground sticky left-0 z-10 px-3 pb-2 text-left font-normal"
              >
                feature
              </th>
              {SERVICES.map((service) => (
                <th
                  key={service.href}
                  scope="col"
                  className={cn(
                    "w-9 min-w-9 py-2 font-normal",
                    service.startsGroup && "border-l",
                  )}
                >
                  <Link
                    href={service.href}
                    title={service.summary}
                    className="hover:text-primary mx-auto block w-fit rotate-180 whitespace-nowrap [writing-mode:vertical-rl]"
                  >
                    {service.label}
                  </Link>
                </th>
              ))}
              <th
                scope="col"
                className="text-muted-foreground border-l px-3 pb-2 text-right font-normal"
              >
                total
              </th>
            </tr>
          </thead>
          <tbody>
            {FEATURE_GROUPS.map((group) => (
              <Fragment key={group.title}>
                <tr className="bg-sidebar border-t">
                  <th
                    scope="rowgroup"
                    colSpan={SERVICES.length + 2}
                    className="text-muted-foreground/70 px-3 py-1 text-left text-[11px] font-normal tracking-widest uppercase"
                  >
                    {group.title}
                  </th>
                </tr>
                {group.features.map((feature) => {
                  const cells = SERVICES.map((service) => ({
                    service,
                    ...supportOf(feature, service.href),
                  }));
                  return (
                    <tr key={feature.id} className="group border-t">
                      <th
                        scope="row"
                        className="bg-background group-hover:bg-accent sticky left-0 z-10 min-w-40 px-3 py-1.5 text-left font-normal"
                      >
                        {feature.label}
                        <span className="text-muted-foreground hidden text-[11px] xl:block">
                          {feature.description}
                        </span>
                      </th>
                      {cells.map(({ service, support, note }) => {
                        const mark = MARK[support];
                        const text = `${service.label}: ${mark.label}${note ? `. ${note}` : ""}`;
                        return (
                          <td
                            key={service.href}
                            title={text}
                            className={cn(
                              "group-hover:bg-accent text-center",
                              service.startsGroup && "border-l",
                              mark.tone,
                            )}
                          >
                            <span aria-hidden>{mark.sign}</span>
                            <span className="sr-only">{text}</span>
                          </td>
                        );
                      })}
                      <td className="group-hover:bg-accent border-l px-3 text-right tabular-nums">
                        <Count cells={cells.map((cell) => cell.support)} />
                      </td>
                    </tr>
                  );
                })}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>

      <section className="mt-6 text-xs">
        <h2 className="text-muted-foreground/70 text-[11px] tracking-widest uppercase">
          partial
        </h2>
        <ul className="mt-2 space-y-1">
          {FEATURES.flatMap((feature) => {
            const services = SERVICES.filter(
              (s) => supportOf(feature, s.href).support === "partial",
            );
            return services.length === 0
              ? []
              : [
                  <li key={feature.id}>
                    {feature.label} in {services.map((s) => s.label).join(", ")}
                    :{" "}
                    <span className="text-muted-foreground">
                      {feature.partial?.note}
                    </span>
                  </li>,
                ];
          })}
        </ul>
      </section>
    </main>
  );
}
