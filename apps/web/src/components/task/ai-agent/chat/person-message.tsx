import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";

type PersonMessageProps = {
  /** Null once the author's account is gone. */
  author: string | null;
  body: string;
  /** Under the message, such as whether Hermes has read it yet. */
  footer?: ReactNode;
  /** On its way: shown lighter until the server has it. */
  pending?: boolean;
};

// A person's message to Hermes, as plain text: people write to him, so
// nothing of it renders as Markdown.
export function PersonMessage({
  author,
  body,
  footer,
  pending = false,
}: PersonMessageProps) {
  const { t } = useTranslation();

  return (
    <div className="flex flex-col items-end gap-0.5">
      <p className="text-muted-foreground text-xs">
        {author ?? t("tasks:aiAgent.chat.formerMember")}
        <span className="sr-only">:</span>
      </p>
      <p
        className={cn(
          "max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-muted px-3 py-1.5 text-foreground text-sm",
          pending && "opacity-70",
        )}
      >
        {body}
      </p>
      {footer}
    </div>
  );
}
