import { useTranslation } from "react-i18next";
import { useAuth } from "@/components/providers/auth-provider/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { ChatMessage } from "@/fetchers/agent/get-task-agent-chat";
import type { SendChatVariables } from "@/hooks/mutations/agent/use-send-task-agent-message";
import { useLoadEarlierTaskAgentChat } from "@/hooks/queries/agent/use-load-earlier-task-agent-chat";
import { useTaskAgentChat } from "@/hooks/queries/agent/use-task-agent-chat";
import { cn } from "@/lib/cn";
import { toast } from "@/lib/toast";
import { buildChatItems } from "./build-chat-items";
import { ChatItemList } from "./chat-item-list";
import { ChatScroller } from "./chat-scroller";
import { HermesAnnouncer } from "./hermes-announcer";
import { outgoingMessages } from "./outgoing-messages";
import { type ChatAgent, threadStartsOpen } from "./thread-starts-open";

type ChatThreadProps = {
  id: string;
  taskId: string;
  agent: ChatAgent;
  fullHeight: boolean;
  pinKey: number;
  /** The viewer's messages on their way. */
  sends: SendChatVariables[];
  onSendAgain?: (message: ChatMessage) => void;
  /** A message is on its way, so Send again waits. */
  busy: boolean;
  workspaceSlug: string | undefined;
};

// Mounted only while the thread is open, so a closed thread fetches nothing.
export function ChatThread({
  id,
  taskId,
  agent,
  fullHeight,
  pinKey,
  sends,
  onSendAgain,
  busy,
  workspaceSlug,
}: ChatThreadProps) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const thread = useTaskAgentChat(taskId, {
    open: true,
    runActive: threadStartsOpen(agent),
  });
  const earlier = useLoadEarlierTaskAgentChat(taskId);

  if (!thread.data) {
    return (
      <div id={id}>
        {thread.isError ? (
          <div className="flex flex-wrap items-center gap-2 text-muted-foreground text-xs">
            <p role="alert">{t("tasks:aiAgent.chat.loadError")}</p>
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => void thread.refetch()}
            >
              {t("tasks:aiAgent.chat.tryAgain")}
            </Button>
          </div>
        ) : (
          <div className="space-y-2 py-1">
            <p role="status" className="sr-only">
              {t("tasks:aiAgent.chat.loading")}
            </p>
            <Skeleton aria-hidden="true" className="h-4 w-3/4" />
            <Skeleton aria-hidden="true" className="ms-auto h-4 w-1/2" />
            <Skeleton aria-hidden="true" className="h-4 w-2/3" />
          </div>
        )}
      </div>
    );
  }

  const { entries, messages, hasMore } = thread.data;
  const items = buildChatItems(entries);
  const outgoing = outgoingMessages({
    messages,
    entries,
    sends,
    viewer: user ? { id: user.id, name: user.name } : null,
  });
  const { answering } = agent.chat;
  const runnerOffline =
    answering === "queued" && agent.runner.configured && !agent.runner.online;

  return (
    <div id={id}>
      <ChatScroller
        label={t("tasks:aiAgent.chat.threadLabel")}
        fullHeight={fullHeight}
        pinKey={pinKey}
        firstEntryId={entries[0]?.id}
      >
        {hasMore ? (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            aria-disabled={earlier.isPending || undefined}
            onClick={() => {
              if (earlier.isPending) return;
              earlier.mutate(undefined, {
                onError: () =>
                  toast.error(t("tasks:aiAgent.chat.errors.loadEarlier")),
              });
            }}
            className="self-center text-muted-foreground aria-disabled:opacity-64"
          >
            {earlier.isPending
              ? t("tasks:aiAgent.chat.loadingEarlier")
              : t("tasks:aiAgent.chat.showEarlier")}
          </Button>
        ) : null}
        {items.length === 0 && outgoing.length === 0 ? (
          <p className="text-muted-foreground text-xs">
            {t("tasks:aiAgent.chat.empty")}
          </p>
        ) : (
          <ChatItemList
            items={items}
            outgoing={outgoing}
            onSendAgain={onSendAgain}
            busy={busy}
            workspaceSlug={workspaceSlug}
          />
        )}
        {answering ? (
          <p className="flex items-center gap-2 text-muted-foreground text-xs">
            <span aria-hidden="true" className="flex gap-0.5">
              {[0, 150, 300].map((delay) => (
                <span
                  key={delay}
                  className="size-1.5 animate-pulse rounded-full bg-muted-foreground/60 motion-reduce:animate-none"
                  style={{ animationDelay: `${delay}ms` }}
                />
              ))}
            </span>
            {runnerOffline
              ? t("tasks:aiAgent.runnerOffline")
              : t("tasks:aiAgent.chat.reading")}
          </p>
        ) : null}
      </ChatScroller>
      {/* A refresh failed: the thread may miss its newest lines. The status
          stays in place, so a failure is announced when it appears. */}
      <div
        className={cn(
          "flex flex-wrap items-center gap-2 text-muted-foreground text-xs",
          thread.isError && "mt-1.5",
        )}
      >
        <p role="status">
          {thread.isError ? t("tasks:aiAgent.chat.refreshError") : null}
        </p>
        {thread.isError ? (
          <Button
            type="button"
            variant="outline"
            size="xs"
            aria-disabled={thread.isFetching || undefined}
            onClick={() => {
              if (!thread.isFetching) void thread.refetch();
            }}
            className="aria-disabled:opacity-64"
          >
            {thread.isFetching
              ? t("tasks:aiAgent.chat.tryingAgain")
              : t("tasks:aiAgent.chat.tryAgain")}
          </Button>
        ) : null}
      </div>
      <HermesAnnouncer items={items} />
    </div>
  );
}
