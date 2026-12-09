import {
  CHAT_RULES,
  messagesBlock,
  newNonce,
  threadBlock,
} from "../chat/chat-prompts";
import type { RunContext, TakenMessage } from "../kaneo/client";
import { taskBrief } from "../task-brief";

/**
 * Has Hermes answer people's chat messages about the task from the task and
 * the code, read-only. Without new messages, as when an earlier attempt of
 * the run stopped after taking them, he answers what the thread left open.
 */
export function buildAskPrompt(
  context: RunContext,
  options: { messages: TakenMessage[]; hasCode: boolean; nonce?: string },
): string {
  const nonce = options.nonce ?? newNonce();
  const where = options.hasCode
    ? `The repository ${context.project.repository} (branch ${context.project.baseBranch}) is checked out in the current directory. Read the code to answer: where things live, how they work, and what a change would touch.`
    : "No repository is available, so answer from the task alone.";
  const request = options.messages.length
    ? messagesBlock(options.messages, nonce)
    : "No new message came in: answer the person entries at the end of the thread that have no answer yet.";
  return [
    `You are Hermes, the AI agent of the team behind the project "${context.project.name}". People are asking you about ${context.task.ticketId} in the task's chat.`,
    taskBrief(context),
    where,
    context.chat ? threadBlock(context.chat, nonce) : "",
    `${CHAT_RULES}
- Answer from the task and the code, and only read: create, change or delete no files, and don't use the network. Asked for a change, say what you would change and where; changes are made when the task is shipped.
- Reply concisely, in Markdown. When the task and the code don't settle something, say so, and what would.`,
    request,
  ]
    .filter(Boolean)
    .join("\n\n");
}
