import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { useAssistantStatus } from "@/hooks/queries/assistant/use-assistant-status";
import useGetConfig from "@/hooks/queries/config/use-get-config";
import useActiveWorkspace from "@/hooks/queries/workspace/use-active-workspace";
import { AssistantChatCard } from "./assistant-chat-card";
import { AssistantSetupCard } from "./assistant-setup-card";
import type { SelectChatOptions } from "./select-chat-options";

type AssistantPanelProps = {
  workspaceId: string;
  chatId: string | null;
  onSelectChat: (chatId: string | null, options?: SelectChatOptions) => void;
};

// Keep history accessible when a member's helper goes offline.
export function AssistantPanel({
  workspaceId,
  chatId,
  onSelectChat,
}: AssistantPanelProps) {
  const { t } = useTranslation();
  const { data: config } = useGetConfig();
  const { data: workspace } = useActiveWorkspace();
  const hasAssistant = config?.hasAssistant === true;
  const { data: status } = useAssistantStatus(workspaceId, {
    enabled: hasAssistant,
  });

  if (!hasAssistant || !status) return null;

  if (!status.enabled && !status.personal) {
    return status.canManage ? (
      <AssistantSetupCard
        workspaceId={workspaceId}
        unreadable={status.reason === "key_unreadable"}
      />
    ) : (
      <Link
        className="text-muted-foreground text-sm hover:underline"
        to="/dashboard/settings/account/ai-providers"
      >
        {t("workspace:assistant.setup.personal")}
      </Link>
    );
  }

  return (
    <AssistantChatCard
      workspaceId={workspaceId}
      // Task permalinks in answers use the slug: /{slug}/task/{ticket}.
      workspaceSlug={workspace?.slug ?? undefined}
      chatId={chatId}
      model={status.model}
      personal={status.personal}
      providerLink={
        <Link
          className="truncate text-muted-foreground text-xs hover:underline"
          to="/dashboard/settings/account/ai-providers"
          title={t("settings:personalAssistant.title")}
        >
          {status.personal
            ? status.model
            : t("settings:personalAssistant.workspace")}
        </Link>
      }
      warning={
        status.reason === "key_rejected" || status.reason === "out_of_credits"
          ? status.reason
          : null
      }
      canManage={status.canManage}
      onSelectChat={onSelectChat}
    />
  );
}
