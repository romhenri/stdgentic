"use client";

import { useState } from "react";
import { Switch } from "@/components/ui/switch";

/** Sync scroll for one page: spread `column` on each ResponseColumn. */
export function useSyncScroll() {
  const [on, setOn] = useState(false);
  const [scrollRatio, setScrollRatio] = useState<number | null>(null);

  return {
    toggle: {
      checked: on,
      onCheckedChange: (checked: boolean) => {
        setOn(checked);
        setScrollRatio(null);
      },
    },
    column: on ? { onScroll: setScrollRatio, scrollRatio } : {},
  };
}

export function SyncScrollToggle(
  props: ReturnType<typeof useSyncScroll>["toggle"],
) {
  return (
    <label className="text-muted-foreground ml-auto flex items-center gap-2 text-xs">
      <Switch {...props} />
      Sync scroll
    </label>
  );
}
