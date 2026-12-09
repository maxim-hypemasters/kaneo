import { ExternalLinkIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { ChatSystemData } from "@/fetchers/agent/get-task-agent-chat";
import { getExternalWebUrl } from "@/lib/external-url";
import { formatDate } from "@/lib/format";
import { systemLineText } from "./system-line-text";

const formatTime = (iso: string) => formatDate(iso, { timeStyle: "short" });

type SystemLineProps = {
  system: ChatSystemData;
  body: string;
};

// What happened around Hermes's work: a run starting or ending, a pause to
// read messages, the push, and the questions he asks.
export function SystemLine({ system, body }: SystemLineProps) {
  const { t } = useTranslation();
  const line = systemLineText(system, body, formatTime);
  const prUrl =
    system.code === "run_finished" && system.prUrl
      ? getExternalWebUrl(system.prUrl)
      : null;

  return (
    <div className="space-y-1 text-muted-foreground text-xs">
      <p className="flex flex-wrap items-center gap-x-1.5">
        <span>{"text" in line ? line.text : t(line.key, line.values)}</span>
        {prUrl ? (
          <a
            href={prUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-primary underline-offset-4 hover:underline"
          >
            {t("tasks:aiAgent.run.viewPullRequest")}
            <ExternalLinkIcon aria-hidden="true" className="size-3" />
          </a>
        ) : null}
      </p>
      {system.code === "needs_input" ? (
        <ol className="list-decimal space-y-1 ps-5 text-foreground text-sm">
          {system.questions.map((question) => (
            <li key={question.text}>
              {question.text}
              {question.options.length > 0 ? (
                <span className="block text-muted-foreground text-xs">
                  {question.options.join(" · ")}
                </span>
              ) : null}
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}
