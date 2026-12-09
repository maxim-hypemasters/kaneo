import { and, count, eq } from "drizzle-orm";
import db from "../../database";
import { agentChatMessageTable } from "../../database/schema";
import { ApiError } from "../../errors/api-error";
import { agentError } from "../agent-error";
import type { ChatBlocker } from "../agent-types";
import { CHAT_QUEUED_PER_TASK } from "../constants";
import { publishAgentUpdate } from "../controllers/publish-agent-update";
import { requireAgentTask } from "../controllers/require-agent-task";
import type { SendChatMessageInput } from "./chat-request";
import type { SentChatMessage } from "./chat-response";
import { computeChatRoute } from "./compute-chat-route";
import { loadChatFacts } from "./load-chat-facts";
import { selectChatMessages } from "./load-chat-messages";
import { lockTaskChat } from "./lock-task-chat";
import { moveTaskForFollowUp } from "./move-task-for-follow-up";
import { publishChatUpdate } from "./publish-chat-update";
import { resolveChatRoute } from "./resolve-chat-route";
import { toChatMessage } from "./to-chat-message";

const blocked = (blockers: ChatBlocker[]) =>
  new ApiError(409, {
    message: "Hermes can't take messages on this task now",
    code: "AI_AGENT_CHAT_BLOCKED",
    issues: blockers.map((blocker) => ({ path: "chat", message: blocker })),
  });

/**
 * Queues a person's message for the run that will read it, queuing an ask or
 * a follow-up Ship when none can. Sending the same clientId again returns the
 * message already sent, with what a message sent now would do.
 */
export async function sendChatMessage(
  taskId: string,
  userId: string,
  input: SendChatMessageInput,
): Promise<SentChatMessage> {
  const { task, inputHash, setting } = await requireAgentTask(taskId);
  const message = (id: string) =>
    and(
      eq(agentChatMessageTable.taskId, taskId),
      eq(agentChatMessageTable.id, id),
    );
  const sent = await db.transaction(async (tx) => {
    await lockTaskChat(tx, taskId);
    const [existing] = await selectChatMessages(tx)
      .where(
        and(
          eq(agentChatMessageTable.taskId, taskId),
          eq(agentChatMessageTable.authorUserId, userId),
          eq(agentChatMessageTable.clientId, input.clientId),
        ),
      )
      .limit(1);
    if (existing) {
      const { mode, target } = computeChatRoute(
        await loadChatFacts(tx, task, setting.repository),
      );
      const runId = existing.runId ?? ("bind" in target ? target.bind : "");
      return { row: existing, mode, runId, created: null, isNew: false };
    }

    if (input.retryOf) {
      const [original] = await tx
        .select({ id: agentChatMessageTable.id })
        .from(agentChatMessageTable)
        .where(
          and(
            message(input.retryOf),
            eq(agentChatMessageTable.authorUserId, userId),
            eq(agentChatMessageTable.status, "dropped"),
          ),
        )
        .limit(1);
      if (!original) throw agentError("AI_AGENT_CHAT_MESSAGE_NOT_FOUND");
    }
    const [waiting] = await tx
      .select({ count: count() })
      .from(agentChatMessageTable)
      .where(
        and(
          eq(agentChatMessageTable.taskId, taskId),
          eq(agentChatMessageTable.status, "queued"),
        ),
      );
    if ((waiting?.count ?? 0) >= CHAT_QUEUED_PER_TASK)
      throw agentError("AI_AGENT_CHAT_QUEUE_FULL");

    const { route, run } = await resolveChatRoute(tx, {
      task,
      repository: setting.repository,
      inputHash,
      requestedByUserId: userId,
      needsRun: (candidate) => candidate.blockers.length === 0,
    });
    if (!run) throw blocked(route.blockers);
    const [inserted] = await tx
      .insert(agentChatMessageTable)
      .values({
        taskId,
        authorUserId: userId,
        clientId: input.clientId,
        body: input.body,
        runId: run.id,
        retryOf: input.retryOf ?? null,
      })
      .returning({ id: agentChatMessageTable.id });
    const [row] = inserted
      ? await selectChatMessages(tx).where(message(inserted.id))
      : [];
    if (!row) throw new Error("The message was not saved");
    return {
      row,
      mode: route.mode,
      runId: run.id,
      created: run.created,
      isNew: true,
    };
  });

  if (sent.isNew) {
    await publishChatUpdate(taskId, task.projectId);
    if (sent.created) await publishAgentUpdate(taskId, task.projectId);
    if (sent.created === "follow_up")
      await moveTaskForFollowUp(task, userId, sent.runId);
  }
  return {
    message: toChatMessage(sent.row),
    mode: sent.mode,
    runId: sent.runId,
  };
}
