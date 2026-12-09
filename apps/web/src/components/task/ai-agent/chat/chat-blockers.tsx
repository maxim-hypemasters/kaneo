import { useTranslation } from "react-i18next";
import type { ChatBlocker } from "@/fetchers/agent/get-task-agent-chat";
import { chatBlockerKey } from "./chat-blocker-key";

// In place of the composer: why Hermes takes no messages on this task now.
export function ChatBlockers({
  blockers,
}: {
  blockers: readonly ChatBlocker[];
}) {
  const { t } = useTranslation();

  return (
    <div className="space-y-0.5 rounded-lg border border-border border-dashed px-2.5 py-2 text-muted-foreground text-sm">
      {blockers.map((blocker) => (
        <p key={blocker}>{t(chatBlockerKey(blocker))}</p>
      ))}
    </div>
  );
}
