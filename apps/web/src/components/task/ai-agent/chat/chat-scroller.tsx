import { ArrowDownIcon } from "lucide-react";
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
} from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { useStickToBottom } from "@/hooks/use-stick-to-bottom";
import { cn } from "@/lib/cn";

type ChatScrollerProps = {
  label: string;
  /** Without it the thread is at most 20rem tall. */
  fullHeight: boolean;
  /** Changes when the viewer sends, which brings the latest back into view. */
  pinKey: number;
  /** The thread's first entry, which drops when Show earlier adds a page. */
  firstEntryId: number | undefined;
  children: ReactNode;
};

/**
 * Show earlier adds entries above the ones in view, some of them into the
 * first tool group or message. When the first entry drops, the view keeps
 * its distance from the bottom, so what was in view stays in place. The
 * distance is measured after every change and scroll, since the page lands
 * later. The browser's own scroll anchoring is off, so the two never add up.
 */
function useKeepPlaceWhenEarlierLands(
  viewportRef: RefObject<HTMLElement | null>,
  contentRef: RefObject<HTMLElement | null>,
  firstEntryId: number | undefined,
) {
  const fromBottom = useRef(0);
  const shownFirstId = useRef(firstEntryId);

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const previous = shownFirstId.current;
    shownFirstId.current = firstEntryId;
    if (
      previous !== undefined &&
      firstEntryId !== undefined &&
      firstEntryId < previous
    )
      viewport.scrollTop = viewport.scrollHeight - fromBottom.current;
    fromBottom.current = viewport.scrollHeight - viewport.scrollTop;
  });

  useEffect(() => {
    const viewport = viewportRef.current;
    const content = contentRef.current;
    if (!viewport || !content) return;
    const measure = () => {
      fromBottom.current = viewport.scrollHeight - viewport.scrollTop;
    };
    viewport.addEventListener("scroll", measure, { passive: true });
    // A tool group opening changes the height without a change here.
    const observer =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(measure);
    observer?.observe(content);
    return () => {
      viewport.removeEventListener("scroll", measure);
      observer?.disconnect();
    };
  }, [viewportRef, contentRef]);
}

// The thread's scroll area. It follows new lines only while the reader is
// at the bottom, and offers Jump to latest otherwise.
export function ChatScroller({
  label,
  fullHeight,
  pinKey,
  firstEntryId,
  children,
}: ChatScrollerProps) {
  const { t } = useTranslation();
  const { viewportRef, contentRef, atBottom, scrollToBottom } =
    useStickToBottom();
  useKeepPlaceWhenEarlierLands(viewportRef, contentRef, firstEntryId);

  const pinnedKey = useRef(pinKey);
  useEffect(() => {
    if (pinnedKey.current === pinKey) return;
    pinnedKey.current = pinKey;
    scrollToBottom();
  }, [pinKey, scrollToBottom]);

  return (
    <div className="relative">
      <div
        ref={(node) => {
          viewportRef.current = node;
        }}
        role="region"
        aria-label={label}
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- A scrollable region must be focusable for keyboard scrolling in every browser.
        tabIndex={0}
        className={cn(
          "overflow-y-auto overscroll-contain rounded-md border border-border bg-background/60 outline-none [overflow-anchor:none] focus-visible:ring-2 focus-visible:ring-ring",
          fullHeight ? "max-h-[70dvh]" : "max-h-80",
        )}
      >
        <div ref={contentRef} className="flex flex-col gap-3 px-2.5 py-2.5">
          {children}
        </div>
      </div>
      {atBottom ? null : (
        <Button
          size="xs"
          variant="outline"
          onClick={() => {
            scrollToBottom();
            // The button goes once the view is at the bottom.
            viewportRef.current?.focus();
          }}
          className="absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full shadow-md/5"
        >
          <ArrowDownIcon aria-hidden="true" />
          {t("tasks:aiAgent.chat.jumpToLatest")}
        </Button>
      )}
    </div>
  );
}
