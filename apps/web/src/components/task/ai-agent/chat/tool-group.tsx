import { ChevronRightIcon, XIcon } from "lucide-react";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ChatEntry } from "@/fetchers/agent/get-task-agent-chat";
import { cn } from "@/lib/cn";

// Longer groups fold once newer tool calls follow them.
const FOLD_AFTER = 3;

type ToolGroupProps = {
  tools: ChatEntry[];
  /** The newest group, which stays open to show what Hermes is doing. */
  latest: boolean;
};

// The tool calls Hermes made between two messages, one line each. A failed
// call also shows the start of its output.
export function ToolGroup({ tools, latest }: ToolGroupProps) {
  const { t } = useTranslation();
  const listId = useId();
  const [open, setOpen] = useState(false);
  const foldable = !latest && tools.length > FOLD_AFTER;
  const shown = !foldable || open;

  return (
    <div className="flex flex-col items-start gap-1">
      {foldable ? (
        <button
          type="button"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          onClick={() => setOpen((value) => !value)}
          className="inline-flex cursor-pointer items-center gap-1 rounded-md text-muted-foreground text-xs outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ChevronRightIcon
            aria-hidden="true"
            className={cn(
              "size-3.5 transition-transform duration-150 motion-reduce:transition-none",
              open && "rotate-90",
            )}
          />
          {t("tasks:aiAgent.chat.ranTools", { count: tools.length })}
        </button>
      ) : null}
      {shown ? (
        <ul
          id={listId}
          aria-label={t("tasks:aiAgent.chat.toolsLabel")}
          className="w-full min-w-0 space-y-0.5 font-mono text-muted-foreground text-xs"
        >
          {tools.map((tool) => {
            if (tool.kind !== "tool_failed")
              return (
                <li key={tool.id} className="truncate" title={tool.body}>
                  {tool.body}
                </li>
              );
            const [call, ...output] = tool.body.split("\n");
            return (
              <li key={tool.id} className="space-y-0.5">
                <p className="flex min-w-0 items-center gap-1 text-destructive-foreground">
                  <XIcon aria-hidden="true" className="size-3 shrink-0" />
                  <span className="sr-only">
                    {t("tasks:aiAgent.chat.toolFailed")}:{" "}
                  </span>
                  <span className="truncate" title={call}>
                    {call}
                  </span>
                </p>
                {output.length > 0 ? (
                  <pre className="overflow-x-auto whitespace-pre-wrap break-words rounded-md bg-muted px-2 py-1 text-[11px]">
                    {output.join("\n")}
                  </pre>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
