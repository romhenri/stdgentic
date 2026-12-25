"use client";

import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Copy-to-clipboard with a brief confirmation tick. */
export function CopyButton({
  text,
  size = "icon-sm",
  label = "Copy output",
}: {
  text: string;
  size?: "icon-sm" | "sm";
  label?: string;
}) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);

  return (
    <Button
      variant="ghost"
      size={size}
      aria-label={label}
      title={label}
      disabled={text === ""}
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => setCopied(true));
      }}
    >
      {copied ? <Check className="text-emerald-400" /> : <Copy />}
      {size === "sm" && (copied ? "Copied" : "Copy")}
    </Button>
  );
}
