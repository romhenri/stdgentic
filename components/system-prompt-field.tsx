"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { PromptTextarea } from "@/components/prompt-textarea";

/** A system prompt box, folded away until opened unless it starts filled. */
export function SystemPromptField({
  value,
  onChange,
  onSubmit,
}: {
  value: string;
  onChange: (value: string) => void;
  /** Fired on Cmd/Ctrl+Enter. */
  onSubmit: () => void;
}) {
  const [open, setOpen] = useState(value.trim() !== "");

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        className="text-muted-foreground hover:text-foreground flex items-center gap-1 text-xs"
        aria-expanded={open}
      >
        <ChevronDown
          className={`size-3.5 transition-transform ${open ? "" : "-rotate-90"}`}
        />
        Optional system prompt{value.trim() && " (set)"}
      </button>
      {open && (
        <PromptTextarea
          label="System prompt"
          value={value}
          onChange={onChange}
          onSubmit={onSubmit}
          rows={4}
          placeholder="You are a…"
        />
      )}
    </>
  );
}
