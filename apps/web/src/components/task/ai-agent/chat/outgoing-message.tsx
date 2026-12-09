import { CircleAlertIcon, ClockIcon, Loader2Icon } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import type { ChatMessage } from "@/fetchers/agent/get-task-agent-chat";
import { dropReasonKey } from "./chat-blocker-key";
import type { Outgoing } from "./outgoing-messages";
import { PersonMessage } from "./person-message";

type OutgoingMessageProps = {
  message: Outgoing;
  /** Absent for people who can't send. */
  onSendAgain?: (message: ChatMessage) => void;
  /** Another message is on its way, so Send again waits. */
  busy: boolean;
};

// A message Hermes hasn't read, with where it stands.
export function OutgoingMessage({
  message,
  onSendAgain,
  busy,
}: OutgoingMessageProps) {
  const { t } = useTranslation();

  let footer: ReactNode;
  if (message.state === "sending") {
    footer = (
      <p className="inline-flex items-center gap-1 text-muted-foreground text-xs">
        <Loader2Icon
          aria-hidden="true"
          className="size-3 animate-spin motion-reduce:animate-none"
        />
        {t("tasks:aiAgent.chat.message.sending")}
      </p>
    );
  } else if (message.state === "waiting") {
    footer = (
      <p className="inline-flex items-center gap-1 text-muted-foreground text-xs">
        <ClockIcon aria-hidden="true" className="size-3" />
        {t("tasks:aiAgent.chat.message.waiting")}
      </p>
    );
  } else {
    const { dropReason } = message.message;
    footer = (
      <div className="flex max-w-[85%] flex-wrap items-center justify-end gap-x-2 gap-y-1 text-end text-xs">
        <p className="text-destructive-foreground">
          <CircleAlertIcon
            aria-hidden="true"
            className="me-1 inline size-3 align-[-2px]"
          />
          {t("tasks:aiAgent.chat.message.notDelivered")}
          {dropReason ? (
            <span className="text-muted-foreground">
              {" · "}
              {t(dropReasonKey(dropReason))}
            </span>
          ) : null}
        </p>
        {message.own && onSendAgain ? (
          <Button
            type="button"
            variant="outline"
            size="xs"
            aria-disabled={busy || undefined}
            onClick={() => {
              if (!busy) onSendAgain(message.message);
            }}
            className="aria-disabled:opacity-64"
          >
            {t("tasks:aiAgent.chat.message.sendAgain")}
          </Button>
        ) : null}
      </div>
    );
  }

  return (
    <PersonMessage
      author={message.author}
      body={message.body}
      pending={message.state === "sending"}
      footer={footer}
    />
  );
}
