import { sql } from "drizzle-orm";
import type db from "../../database";

export type ChatTransaction = Parameters<
  Parameters<typeof db.transaction>[0]
>[0];

/**
 * Serialises everything that binds, takes or settles a task's chat messages,
 * so two sends create one run and a message is never taken and dropped at
 * once. Held until the transaction ends.
 */
export async function lockTaskChat(tx: ChatTransaction, taskId: string) {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtext(${`agent-chat:${taskId}`}))`,
  );
}
