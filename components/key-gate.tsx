"use client";

import type { ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { useAppStore } from "@/store/app-store";

/** Wait for stored credentials. Claude Code works without an OpenRouter key. */
export function KeyGate({ children }: { children: ReactNode }) {
  const hydrated = useAppStore((s) => s.hydrated);

  if (!hydrated) {
    return (
      <div className="space-y-3 p-6">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-32 w-full" />
      </div>
    );
  }

  return <>{children}</>;
}
