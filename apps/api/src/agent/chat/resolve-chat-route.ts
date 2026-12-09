import { agentRunTable } from "../../database/schema";
import {
  type ChatRoute,
  type ChatRunToCreate,
  computeChatRoute,
} from "./compute-chat-route";
import { type ChatTask, loadChatFacts } from "./load-chat-facts";
import type { ChatTransaction } from "./lock-task-chat";

const MAX_ROUTES = 3;

export type ResolvedChatRoute = {
  route: ChatRoute;
  // The run the messages wait for; null when the caller needed none.
  run: { id: string; created: ChatRunToCreate | null } | null;
};

/**
 * Routes the task's messages as things stand and, when `needsRun` takes the
 * route, resolves its run: the active one, or a new ask or follow-up Ship.
 * Call it inside the chat lock. Ship and Start insert without that lock, so
 * an insert that conflicts means one just appeared: the route is read again.
 */
export async function resolveChatRoute(
  tx: ChatTransaction,
  input: {
    task: ChatTask;
    repository: string | null;
    inputHash: string;
    requestedByUserId: string | null;
    needsRun: (route: ChatRoute) => boolean;
  },
): Promise<ResolvedChatRoute> {
  for (let attempt = 1; ; attempt += 1) {
    const route = computeChatRoute(
      await loadChatFacts(tx, input.task, input.repository),
    );
    if (!input.needsRun(route)) return { route, run: null };
    if ("bind" in route.target)
      return { route, run: { id: route.target.bind, created: null } };
    const create = route.target.create;
    const [run] = await tx
      .insert(agentRunTable)
      .values({
        taskId: input.task.id,
        kind: create === "ask" ? "ask" : "ship",
        followUp: create === "follow_up",
        inputHash: input.inputHash,
        requestedByUserId: input.requestedByUserId,
      })
      .onConflictDoNothing()
      .returning({ id: agentRunTable.id });
    if (run) return { route, run: { id: run.id, created: create } };
    if (attempt === MAX_ROUTES)
      throw new Error("The task's runs kept changing while routing a message");
  }
}
