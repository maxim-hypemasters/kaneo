import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ChatMessage } from "@/fetchers/agent/get-task-agent-chat";
import { useChatSendsInFlight } from "@/hooks/mutations/agent/use-chat-sends-in-flight";
import {
  type SendChatVariables,
  useSendTaskAgentMessage,
} from "@/hooks/mutations/agent/use-send-task-agent-message";
import { toast } from "@/lib/toast";
import { chatSendError } from "./chat-send-error";
import { newClientId } from "./new-client-id";

type ChatSendInput = {
  taskId: string;
  projectId: string;
  /** Runs as a message goes: the thread opens and shows the latest. */
  onSend: () => void;
};

type Composer = {
  draft: string;
  /** The text of the send that failed, and the clientId it went with. */
  failed: SendChatVariables | null;
};

/**
 * Sends Hermes the composer's text, one message at a time: while one is on
 * its way, from any view of this task's chat, nothing else goes, and typing
 * goes on. The draft clears as a message goes. When the send fails, its
 * text comes back, and the same text goes again with the same clientId, so
 * a send whose answer was lost never arrives twice. Text typed meanwhile
 * stays after the failed text, and the two go as a new message.
 */
export function useChatSend({ taskId, projectId, onSend }: ChatSendInput) {
  const { t } = useTranslation();
  const { mutateAsync } = useSendTaskAgentMessage({ taskId, projectId });
  const sends = useChatSendsInFlight(taskId);
  // Set at once: the pending send reaches `sends` a moment later.
  const sending = useRef(false);
  const busy = sends.length > 0;
  const [composer, setComposer] = useState<Composer>({
    draft: "",
    failed: null,
  });
  // "Message sent", for screen readers; cleared as the next send goes, so
  // each one is announced.
  const [notice, setNotice] = useState("");

  const go = (variables: SendChatVariables, onError?: () => void) => {
    sending.current = true;
    setNotice("");
    onSend();
    mutateAsync(variables)
      .then(
        () => setNotice(t("tasks:aiAgent.chat.messageSent")),
        (error: unknown) => {
          onError?.();
          const { key, descriptionKey } = chatSendError(error);
          toast.error(t(key), {
            description: descriptionKey ? t(descriptionKey) : undefined,
          });
        },
      )
      .finally(() => {
        sending.current = false;
      });
  };

  return {
    draft: composer.draft,
    setDraft: (draft: string) =>
      setComposer((current) => ({ ...current, draft })),
    notice,
    /** The viewer's messages on their way, oldest first. */
    sends,
    /** A message is on its way, so nothing else can go. */
    busy,
    send: () => {
      // As the API stores it.
      const body = composer.draft.trim();
      if (!body || busy || sending.current) return;
      const { failed } = composer;
      const clientId = failed?.body === body ? failed.clientId : newClientId();
      setComposer({ draft: "", failed: null });
      go({ body, clientId }, () =>
        setComposer(({ draft }) =>
          draft.trim()
            ? { draft: `${body}\n\n${draft}`, failed: null }
            : { draft: body, failed: { body, clientId } },
        ),
      );
    },
    sendAgain: (message: ChatMessage) => {
      if (busy || sending.current) return;
      go({
        body: message.body,
        clientId: `retry-${message.id}`,
        retryOf: message.id,
      });
    },
  };
}
