import { and, eq, inArray, isNotNull, isNull, ne, or } from "drizzle-orm";
import { agentRunTable } from "../../database/schema";
import type { DbOrTx } from "../../project-access/db-or-tx";
import type { ChatRuns } from "./compute-chat-route";

/**
 * The task's active Ship, Start and ask, and whether a Ship ever ran. The
 * queries run one after another: a transaction's client takes one at a time.
 */
export async function loadChatRuns(
  executor: DbOrTx,
  taskId: string,
): Promise<ChatRuns> {
  const active = await executor
    .select({
      id: agentRunTable.id,
      kind: agentRunTable.kind,
      status: agentRunTable.status,
      phase: agentRunTable.phase,
      chat: agentRunTable.chat,
      cancelRequestedAt: agentRunTable.cancelRequestedAt,
    })
    .from(agentRunTable)
    .where(
      and(
        eq(agentRunTable.taskId, taskId),
        inArray(agentRunTable.kind, ["ship", "start", "ask"]),
        inArray(agentRunTable.status, ["queued", "running"]),
      ),
    );
  const shipped = await executor
    .select({ id: agentRunTable.id })
    .from(agentRunTable)
    .where(
      and(
        eq(agentRunTable.taskId, taskId),
        eq(agentRunTable.kind, "ship"),
        isNotNull(agentRunTable.startedAt),
        // Refused at claim because the task changed: it never ran.
        or(
          isNull(agentRunTable.errorCode),
          ne(agentRunTable.errorCode, "assessment_outdated"),
        ),
      ),
    )
    .limit(1);
  const toActive = (run: (typeof active)[number]) => ({
    id: run.id,
    // The query keeps queued and running runs only.
    status:
      run.status === "running" ? ("running" as const) : ("queued" as const),
    cancelRequested: run.cancelRequestedAt !== null,
  });
  const ship = active.find((run) => run.kind === "ship");
  const ask = active.find((run) => run.kind === "ask");
  return {
    ship: ship
      ? { ...toActive(ship), phase: ship.phase, chat: ship.chat }
      : null,
    startActive: active.some((run) => run.kind === "start"),
    ask: ask ? toActive(ask) : null,
    hasShipped: shipped.length > 0,
  };
}
