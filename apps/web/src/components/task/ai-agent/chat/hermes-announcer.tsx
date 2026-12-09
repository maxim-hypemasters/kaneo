import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { ChatItem } from "./build-chat-items";
import { hermesAnnouncement } from "./hermes-announcement";

/**
 * Speaks what Hermes says and the steps of his work as they arrive. Mounts
 * with the thread's first page, which people read in the thread itself.
 * When only tool calls arrive, what was said stays, so nothing repeats.
 */
export function HermesAnnouncer({ items }: { items: ChatItem[] }) {
  const { t } = useTranslation();
  const newestId = items.at(-1)?.id ?? 0;
  const [heard, setHeard] = useState({ upTo: newestId, lines: [] as string[] });
  if (newestId > heard.upTo) {
    const lines = hermesAnnouncement(items, heard.upTo).map((line) =>
      line.by === "hermes"
        ? t("tasks:aiAgent.chat.announce", { text: line.text })
        : line.text,
    );
    setHeard({ upTo: newestId, lines: lines.length > 0 ? lines : heard.lines });
  }

  return (
    <p role="status" className="sr-only">
      {heard.lines.map((line, index) => (
        // eslint-disable-next-line react/no-array-index-key -- Lines are replaced together, never reordered, and may repeat.
        <span key={index} className="block">
          {line}
        </span>
      ))}
    </p>
  );
}
