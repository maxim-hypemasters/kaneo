import { assistantError } from "../errors";
import type { AssistantStatus } from "../response";
import type { AssistantMessageInput } from "../schema";
import {
  loadAssistantConfig,
  requireReadyConfig,
  type ReadyAssistantConfig,
} from "../settings/load-assistant-config";
import { toAssistantStatus } from "../settings/to-assistant-status";
import { getConnection } from "./connection";

export type TurnConfig =
  | ReadyAssistantConfig
  | { state: "personal"; connectionId: string; model: string };

const labels = { chatgpt: "ChatGPT", claude: "Claude" } as const;

export async function memberStatus(
  workspaceId: string,
  userId: string,
  canManage: boolean,
): Promise<AssistantStatus> {
  const connection = await getConnection(workspaceId, userId);
  if (!connection)
    return toAssistantStatus(await loadAssistantConfig(workspaceId), canManage);
  const personal = connection.status;
  return {
    enabled: personal.state === "online",
    model: labels[personal.provider],
    reason: null,
    canManage,
    personal,
  };
}

export async function resolveTurnConfig(
  workspaceId: string,
  userId: string,
  expected?: AssistantMessageInput["provider"],
): Promise<TurnConfig> {
  const connection = await getConnection(workspaceId, userId);
  // A stale browser tab must never send history to a different provider.
  if (expected && expected !== (connection?.status.provider ?? "openrouter")) {
    throw assistantError("ASSISTANT_PROVIDER_CHANGED");
  }
  if (!connection) return requireReadyConfig(workspaceId);
  if (connection.status.state !== "online")
    throw assistantError("ASSISTANT_HELPER_OFFLINE");
  return {
    state: "personal",
    connectionId: connection.id,
    model: labels[connection.status.provider],
  };
}
