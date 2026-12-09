import type { ChatDropReason, ChatMessageStatus } from "../agent-types";
import type { ChatMessage } from "./chat-response";

export type ChatMessageRow = {
  id: string;
  body: string;
  status: ChatMessageStatus;
  dropReason: ChatDropReason | null;
  clientId: string;
  runId: string | null;
  createdAt: Date;
  // Null once the author's account is gone.
  authorId: string | null;
  authorName: string | null;
};

export function toChatMessage(row: ChatMessageRow): ChatMessage {
  return {
    id: row.id,
    body: row.body,
    status: row.status,
    dropReason: row.dropReason,
    author:
      row.authorId !== null && row.authorName !== null
        ? { id: row.authorId, name: row.authorName }
        : null,
    clientId: row.clientId,
    runId: row.runId,
    createdAt: row.createdAt,
  };
}
