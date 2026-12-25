"use client";

import { Download } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { downloadText } from "@/lib/export";
import { useModelCatalog } from "@/lib/openrouter/models";
import {
  runFilename,
  runToJson,
  runToMarkdown,
  type ExportableRun,
} from "@/lib/run-export";

/** Saves results as a file. The contents are only built once a format is picked. */
export function ExportMenu({
  filename,
  toMarkdown,
  toJson,
  disabled,
  compact,
}: {
  /** Without the time or the extension, which are added here. */
  filename: () => string;
  toMarkdown: () => string;
  toJson: () => string;
  disabled?: boolean;
  /** Icon only, to sit beside the copy button in a result's header. */
  compact?: boolean;
}) {
  function save(extension: string, contents: string, type: string) {
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
    downloadText(`${filename()}-${stamp}.${extension}`, contents, type).catch(
      () => toast.error("Could not save the file."),
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {compact ? (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Export"
            title="Export"
            disabled={disabled}
          >
            <Download />
          </Button>
        ) : (
          <Button variant="outline" disabled={disabled}>
            <Download /> Export
          </Button>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align={compact ? "end" : "start"}>
        <DropdownMenuItem
          onSelect={() => save("md", toMarkdown(), "text/markdown")}
        >
          Markdown
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() => save("json", toJson(), "application/json")}
        >
          JSON
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Exports a finished run of any service, from what history keeps of it. */
export function RunExportMenu({
  getRun,
  ...props
}: {
  /** Called when a format is picked. */
  getRun: () => ExportableRun;
  disabled?: boolean;
  compact?: boolean;
}) {
  const { byId } = useModelCatalog();
  return (
    <ExportMenu
      filename={() => runFilename(getRun())}
      toMarkdown={() => runToMarkdown(getRun(), byId)}
      toJson={() => runToJson(getRun(), byId)}
      {...props}
    />
  );
}
