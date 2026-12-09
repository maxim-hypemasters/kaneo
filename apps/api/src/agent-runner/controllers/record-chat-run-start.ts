import { lockTaskChat } from "../../agent/chat/lock-task-chat";
import { publishChatUpdate } from "../../agent/chat/publish-chat-update";
import db from "../../database";
import { agentChatEntryTable } from "../../database/schema";

/** Marks in the thread that a chat run started, or that a later attempt took it over. */
export async function recordChatRunStart(
  run: {
    id: string;
    taskId: string;
    kind: string;
    followUp: boolean;
    attempts: number;
  },
  projectId: string,
) {
  const data =
    run.attempts > 1
      ? { code: "run_restarted" as const, attempt: run.attempts }
      : {
          code: "run_started" as const,
          kind: run.kind === "ask" ? ("ask" as const) : ("ship" as const),
          followUp: run.followUp,
        };
  // Under the chat lock like every other line, so entries commit in id
  // order and a reader's `after` cursor never passes one still uncommitted.
  await db.transaction(async (tx) => {
    await lockTaskChat(tx, run.taskId);
    await tx.insert(agentChatEntryTable).values({
      taskId: run.taskId,
      runId: run.id,
      attempt: run.attempts,
      kind: "system",
      code: data.code,
      data,
    });
  });
  await publishChatUpdate(run.taskId, projectId);
}
