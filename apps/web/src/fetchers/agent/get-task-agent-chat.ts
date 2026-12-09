import { client } from "@kaneo/libs";
import type { InferResponseType } from "hono/client";
import { HttpError } from "@/lib/http-error";
import type { TaskAgent } from "./get-task-agent";

export type TaskAgentChat = InferResponseType<
  (typeof client)["agent"]["task"][":taskId"]["chat"]["$get"],
  200
>;
export type ChatEntry = TaskAgentChat["entries"][number];
export type ChatSystemData = NonNullable<ChatEntry["system"]>;
export type ChatMessage = TaskAgentChat["messages"][number];
export type ChatDropReason = NonNullable<ChatMessage["dropReason"]>;
export type TaskChatState = TaskAgent["chat"];
export type ChatMode = TaskChatState["mode"];
export type ChatBlocker = TaskChatState["blockers"][number];

/** Entries after an id (polling) or before one (Show earlier); with
 * neither, the latest page. */
export type ChatPageCursor = { after?: number; before?: number };

const asParam = (id: number | undefined) =>
  id === undefined ? undefined : String(id);

async function getTaskAgentChat(
  taskId: string,
  { after, before }: ChatPageCursor = {},
  signal?: AbortSignal,
) {
  const response = await client.agent.task[":taskId"].chat.$get(
    {
      param: { taskId },
      // Undefined values are left out of the URL.
      query: { after: asParam(after), before: asParam(before) },
    },
    { init: { signal } },
  );

  if (!response.ok) {
    throw await HttpError.fromResponse(response);
  }

  return response.json();
}

export default getTaskAgentChat;
