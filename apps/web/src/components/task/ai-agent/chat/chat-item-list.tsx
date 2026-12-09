import type { ChatMessage } from "@/fetchers/agent/get-task-agent-chat";
import type { ChatItem } from "./build-chat-items";
import { HermesMessage } from "./hermes-message";
import { OutgoingMessage } from "./outgoing-message";
import type { Outgoing } from "./outgoing-messages";
import { PersonMessage } from "./person-message";
import { SystemLine } from "./system-line";
import { ToolGroup } from "./tool-group";

type ChatItemListProps = {
  items: ChatItem[];
  /** After the thread: messages Hermes hasn't read. */
  outgoing: Outgoing[];
  onSendAgain?: (message: ChatMessage) => void;
  /** A message is on its way, so Send again waits. */
  busy: boolean;
  workspaceSlug: string | undefined;
};

// Not a live region: tool calls would interrupt whatever people are doing.
// HermesAnnouncer speaks Hermes's new messages instead.
export function ChatItemList({
  items,
  outgoing,
  onSendAgain,
  busy,
  workspaceSlug,
}: ChatItemListProps) {
  return (
    <ol className="flex flex-col gap-3">
      {items.map((item) => (
        <li key={item.id}>
          {item.kind === "person" ? (
            <PersonMessage
              author={item.entry.author?.name ?? null}
              body={item.entry.body}
            />
          ) : item.kind === "hermes" ? (
            <HermesMessage body={item.body} workspaceSlug={workspaceSlug} />
          ) : item.kind === "tools" ? (
            <ToolGroup tools={item.tools} latest={item.latest} />
          ) : (
            <SystemLine system={item.system} body={item.body} />
          )}
        </li>
      ))}
      {outgoing.map((message) => (
        <li key={`outgoing-${message.key}`}>
          <OutgoingMessage
            message={message}
            onSendAgain={onSendAgain}
            busy={busy}
          />
        </li>
      ))}
    </ol>
  );
}
