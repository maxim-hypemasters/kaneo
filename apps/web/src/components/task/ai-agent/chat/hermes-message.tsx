import { memo } from "react";
import { useTranslation } from "react-i18next";
import { AssistantMarkdown } from "@/components/assistant/conversation/assistant-markdown";

type HermesMessageProps = {
  body: string;
  /** Task permalinks in this workspace open in place. */
  workspaceSlug: string | undefined;
};

// Memoised: a thread re-renders on every new line, and Markdown is the
// costly part of it.
export const HermesMessage = memo(function HermesMessage({
  body,
  workspaceSlug,
}: HermesMessageProps) {
  const { t } = useTranslation();

  return (
    <div className="flex flex-col gap-0.5">
      <p className="text-muted-foreground text-xs">
        {t("tasks:aiAgent.chat.hermes")}
        <span className="sr-only">:</span>
      </p>
      <AssistantMarkdown content={body} workspaceSlug={workspaceSlug} />
    </div>
  );
});
