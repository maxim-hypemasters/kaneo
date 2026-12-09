import type {
  ChatEntry,
  ChatMessage,
} from "@/fetchers/agent/get-task-agent-chat";
import type { SendChatVariables } from "@/hooks/mutations/agent/use-send-task-agent-message";

/** A message Hermes hasn't read: on its way, waiting for him, or dropped. */
export type Outgoing =
  | { state: "sending"; key: string; body: string; author: string | null }
  | { state: "waiting"; key: string; body: string; author: string | null }
  | {
      state: "dropped";
      key: string;
      body: string;
      author: string | null;
      message: ChatMessage;
      /** Only its author can send it again. */
      own: boolean;
    };

type OutgoingInput = {
  /** The thread's messages Hermes hasn't read, oldest first. */
  messages: readonly ChatMessage[];
  entries: readonly ChatEntry[];
  /** This viewer's sends still on their way, oldest first. */
  sends: readonly SendChatVariables[];
  viewer: { id: string; name: string } | null;
};

// A person's message, by its author and the clientId they sent it with.
const sentBy = (author: { id: string } | null, clientId: string) =>
  JSON.stringify([author?.id ?? null, clientId]);

/**
 * The messages shown after the thread's entries. A send on its way shows
 * until the thread lists it, as a message or as an entry Hermes read; the
 * clientId tells them apart from other sends. A message also listed as an
 * entry is shown once, as the entry: Hermes may take it between the API's
 * two reads. A dropped message being sent again hides while that send is
 * on its way, as the server hides it after.
 */
export function outgoingMessages({
  messages,
  entries,
  sends,
  viewer,
}: OutgoingInput): Outgoing[] {
  const retried = new Set(sends.map((send) => send.retryOf));
  const taken = new Set(
    entries.flatMap((entry) =>
      entry.kind === "person" && entry.clientId
        ? [sentBy(entry.author, entry.clientId)]
        : [],
    ),
  );
  const listed = new Set([
    ...messages.map((message) => message.clientId),
    ...entries.flatMap((entry) => (entry.clientId ? [entry.clientId] : [])),
  ]);

  const fromServer = messages.flatMap((message): Outgoing[] => {
    if (
      message.status === "delivered" ||
      retried.has(message.id) ||
      taken.has(sentBy(message.author, message.clientId))
    )
      return [];
    const shown = {
      key: message.clientId,
      body: message.body,
      author: message.author?.name ?? null,
    };
    return [
      message.status === "queued"
        ? { state: "waiting", ...shown }
        : {
            state: "dropped",
            ...shown,
            message,
            own: viewer !== null && message.author?.id === viewer.id,
          },
    ];
  });
  const onTheirWay = sends.flatMap((send): Outgoing[] =>
    listed.has(send.clientId)
      ? []
      : [
          {
            state: "sending",
            key: send.clientId,
            body: send.body,
            author: viewer?.name ?? null,
          },
        ],
  );
  return [...fromServer, ...onTheirWay];
}
