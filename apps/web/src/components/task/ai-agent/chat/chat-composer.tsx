import { ArrowUpIcon } from "lucide-react";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { useAutoGrowTextarea } from "@/hooks/use-auto-grow-textarea";
import { cn } from "@/lib/cn";
import { getModifierKeyText } from "@/lib/shortcuts/platform";
import { isChatSendKey } from "./chat-send-key";

// Mirrors CHAT_MESSAGE_MAX_CHARS in apps/api/src/agent/constants.ts.
const CHAT_MESSAGE_MAX_CHARS = 4000;
const COUNTER_FROM = CHAT_MESSAGE_MAX_CHARS - 500;

type ChatComposerProps = {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  /** What a message sent now does. */
  hintKey: string;
  /** A message is on its way: typing goes on, sending waits. */
  busy: boolean;
};

export function ChatComposer({
  value,
  onChange,
  onSend,
  hintKey,
  busy,
}: ChatComposerProps) {
  const { t, i18n } = useTranslation();
  const hintId = useId();
  const counterId = useId();
  const textareaRef = useAutoGrowTextarea(value);
  const tooLong = value.length > CHAT_MESSAGE_MAX_CHARS;
  const ready = value.trim() !== "" && !tooLong && !busy;
  const number = (count: number) => count.toLocaleString(i18n.language);

  // Focus stays in the text, also after a click on Send.
  const submit = () => {
    if (!ready) return;
    onSend();
    textareaRef.current?.focus();
  };

  return (
    <form
      className="space-y-1"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <div className="flex items-end gap-1.5 rounded-lg border border-input bg-background p-1 shadow-xs/5 transition-shadow has-[textarea:focus-visible]:border-ring has-[textarea:focus-visible]:ring-[3px] has-[textarea:focus-visible]:ring-ring/24 dark:bg-input/32">
        <textarea
          ref={textareaRef}
          rows={1}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (
              !isChatSendKey({
                key: event.key,
                metaKey: event.metaKey,
                ctrlKey: event.ctrlKey,
                isComposing: event.nativeEvent.isComposing,
                keyCode: event.keyCode,
              })
            )
              return;
            event.preventDefault();
            submit();
          }}
          placeholder={t("tasks:aiAgent.chat.composer.placeholder")}
          aria-label={t("tasks:aiAgent.chat.composer.label")}
          aria-describedby={`${hintId} ${counterId}`}
          aria-invalid={tooLong || undefined}
          className="max-h-48 min-h-8 min-w-0 flex-1 resize-none appearance-none overflow-y-auto border-0 bg-transparent px-2 py-1.5 text-base text-foreground outline-none placeholder:text-muted-foreground sm:text-sm"
        />
        {/* Never natively disabled, which would drop focus from it. */}
        <Button
          type="submit"
          size="icon-sm"
          aria-disabled={ready ? undefined : true}
          aria-label={t("tasks:aiAgent.chat.composer.send")}
          title={t("tasks:aiAgent.chat.composer.send")}
          className="rounded-md aria-disabled:pointer-events-none aria-disabled:opacity-64 aria-disabled:shadow-none aria-disabled:inset-shadow-none"
        >
          <ArrowUpIcon aria-hidden="true" />
        </Button>
      </div>
      <div className="flex items-start justify-between gap-3 px-1 text-muted-foreground text-xs">
        <p id={hintId}>
          {t(hintKey)}{" "}
          {t("tasks:aiAgent.chat.composer.shortcut", {
            modifier: getModifierKeyText(),
          })}
        </p>
        <p
          id={counterId}
          className={cn(
            "shrink-0 tabular-nums",
            tooLong && "font-medium text-destructive-foreground",
          )}
        >
          {value.length >= COUNTER_FROM
            ? t("tasks:aiAgent.chat.composer.counter", {
                used: number(value.length),
                max: number(CHAT_MESSAGE_MAX_CHARS),
              })
            : null}
          {tooLong ? (
            <span className="sr-only">
              {" "}
              {t("tasks:aiAgent.chat.composer.tooLong", {
                max: number(CHAT_MESSAGE_MAX_CHARS),
              })}
            </span>
          ) : null}
        </p>
      </div>
    </form>
  );
}
