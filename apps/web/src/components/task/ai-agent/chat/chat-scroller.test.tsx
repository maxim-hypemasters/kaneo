import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { ChatScroller } from "./chat-scroller";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

// jsdom lays nothing out, so the thread gets its heights by hand, and keeps
// its scroll position within them as a browser does.
const box = { content: 1000, view: 300, top: 0 };
const laidOut = ["scrollHeight", "clientHeight", "scrollTop"] as const;

beforeEach(() => {
  Object.assign(box, { content: 1000, view: 300, top: 0 });
  Object.defineProperties(HTMLElement.prototype, {
    scrollHeight: { configurable: true, get: () => box.content },
    clientHeight: { configurable: true, get: () => box.view },
    scrollTop: {
      configurable: true,
      get: () => box.top,
      set: (top: number) => {
        box.top = Math.max(0, Math.min(top, box.content - box.view));
      },
    },
  });
});
afterEach(() => {
  cleanup();
  for (const property of laidOut)
    Reflect.deleteProperty(HTMLElement.prototype, property);
});

const thread = (firstEntryId: number) => (
  <ChatScroller
    label="Thread"
    fullHeight={false}
    pinKey={0}
    firstEntryId={firstEntryId}
  >
    <p>Lines</p>
  </ChatScroller>
);

function readEarlierLines() {
  const view = render(thread(10));
  // The reader scrolls up, 600px from the bottom.
  box.top = 400;
  fireEvent.scroll(screen.getByRole("region", { name: "Thread" }));
  return view;
}

it("keeps the reader's place when Show earlier adds a page above", () => {
  const { rerender } = readEarlierLines();

  box.content = 1500;
  rerender(thread(5));

  expect(box.top).toBe(900);
});

it("leaves the view alone when lines arrive below, or the thread is replaced", () => {
  const { rerender } = readEarlierLines();

  box.content = 1500;
  rerender(thread(10));
  expect(box.top).toBe(400);

  rerender(thread(40));
  expect(box.top).toBe(400);
});
