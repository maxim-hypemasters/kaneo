import type { RunContext } from "../kaneo/client";

export function pullRequestBody(context: RunContext, summary: string) {
  return `${summary.trim() || "_Hermes did not leave a summary._"}

---
HypeHub: [${context.task.ticketId}](${context.task.url}) · opened by Hermes Agent through HypeHub's AI agent runner.`;
}
