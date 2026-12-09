import { ChevronRightIcon, Maximize2Icon, Minimize2Icon } from "lucide-react";
import { useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import useActiveWorkspace from "@/hooks/queries/workspace/use-active-workspace";
import { cn } from "@/lib/cn";
import { useFocusRescue } from "../use-focus-rescue";
import { ChatBlockers } from "./chat-blockers";
import { ChatComposer } from "./chat-composer";
import { chatComposerHint } from "./chat-composer-hint";
import { ChatThread } from "./chat-thread";
import { type ChatAgent, threadStartsOpen } from "./thread-starts-open";
import { useChatSend } from "./use-chat-send";

type HermesChatProps = {
  taskId: string;
  projectId: string;
  agent: ChatAgent;
  /** May send messages; readers only read the thread. */
  canUpdate: boolean;
};

/**
 * Chat with Hermes, the last block of the readiness card: the task's thread
 * behind a disclosure, and the composer for people who can edit the task.
 * The thread opens when a run starts writing to it and when the viewer
 * sends; otherwise it stays as the viewer left it.
 */
export function HermesChat({
  taskId,
  projectId,
  agent,
  canUpdate,
}: HermesChatProps) {
  const { t } = useTranslation();
  const headingId = useId();
  const threadId = useId();
  const sectionRef = useRef<HTMLElement>(null);
  const live = threadStartsOpen(agent);
  const [open, setOpen] = useState(live);
  const [wasLive, setWasLive] = useState(live);
  if (wasLive !== live) {
    setWasLive(live);
    if (live) setOpen(true);
  }
  const [fullHeight, setFullHeight] = useState(false);
  const [pinKey, setPinKey] = useState(0);
  // Read once here rather than in each memoised message.
  const { data: workspace } = useActiveWorkspace();
  const chatSend = useChatSend({
    taskId,
    projectId,
    onSend: () => {
      setOpen(true);
      setPinKey((key) => key + 1);
    },
  });
  const { chat } = agent;
  const visible = canUpdate || chat.hasThread;
  // A blocker that replaces the composer, or a button that goes, would
  // otherwise drop focus to the page.
  useFocusRescue(sectionRef, visible);
  if (!visible) return null;

  const blocked = chat.blockers.length > 0;

  return (
    <section
      ref={sectionRef}
      tabIndex={-1}
      aria-labelledby={headingId}
      className="space-y-2 rounded-sm border-border/70 border-t px-2 pt-2 pb-1 outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className="flex min-h-6 items-center justify-between gap-2">
        <h3 id={headingId}>
          <button
            type="button"
            aria-expanded={open}
            aria-controls={open ? threadId : undefined}
            onClick={() => setOpen((value) => !value)}
            className="inline-flex cursor-pointer items-center gap-1 rounded-sm font-medium text-muted-foreground text-xs uppercase tracking-wide outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ChevronRightIcon
              aria-hidden="true"
              className={cn(
                "size-3.5 transition-transform duration-150 motion-reduce:transition-none",
                open && "rotate-90",
              )}
            />
            {t("tasks:aiAgent.chat.title")}
          </button>
        </h3>
        {open ? (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            aria-pressed={fullHeight}
            aria-controls={threadId}
            onClick={() => setFullHeight((value) => !value)}
            className="text-muted-foreground"
          >
            {fullHeight ? (
              <Minimize2Icon aria-hidden="true" />
            ) : (
              <Maximize2Icon aria-hidden="true" />
            )}
            {t("tasks:aiAgent.chat.fullHeight")}
          </Button>
        ) : null}
      </div>
      {open ? (
        <ChatThread
          id={threadId}
          taskId={taskId}
          agent={agent}
          fullHeight={fullHeight}
          pinKey={pinKey}
          sends={chatSend.sends}
          onSendAgain={canUpdate && !blocked ? chatSend.sendAgain : undefined}
          busy={chatSend.busy}
          workspaceSlug={workspace?.slug ?? undefined}
        />
      ) : null}
      {canUpdate ? (
        blocked ? (
          <ChatBlockers blockers={chat.blockers} />
        ) : (
          <ChatComposer
            value={chatSend.draft}
            onChange={chatSend.setDraft}
            onSend={chatSend.send}
            hintKey={chatComposerHint(chat.mode, {
              openQuestions: (agent.assessment?.questions.length ?? 0) > 0,
            })}
            busy={chatSend.busy}
          />
        )
      ) : null}
      <p role="status" className="sr-only">
        {chatSend.notice}
      </p>
    </section>
  );
}
