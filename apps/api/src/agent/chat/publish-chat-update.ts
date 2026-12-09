import { publishEvent } from "../../events";

/** Tells open task views to fetch the new part of the task's chat thread. */
export async function publishChatUpdate(taskId: string, projectId: string) {
  await publishEvent("agent.chat_updated", { taskId, projectId });
}
