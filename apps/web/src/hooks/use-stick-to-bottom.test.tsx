import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { useStickToBottom } from "./use-stick-to-bottom";

class FakeResizeObserver {
  static current: FakeResizeObserver;
  private readonly observed = new Set<Element>();
  constructor(private readonly callback: () => void) {
    FakeResizeObserver.current = this;
  }
  observe(element: Element) {
    this.observed.add(element);
  }
  unobserve(element: Element) {
    this.observed.delete(element);
  }
  disconnect() {
    this.observed.clear();
  }
  resized(element: Element) {
    if (this.observed.has(element)) act(() => this.callback());
  }
}

// jsdom lays nothing out, so the viewport gets sizes by hand, and keeps its
// scroll position within them as a browser does.
const box = { content: 1000, view: 500, top: 0 };
function layOut(viewport: HTMLElement) {
  const clamp = (top: number) =>
    Math.max(0, Math.min(top, box.content - box.view));
  Object.defineProperties(viewport, {
    scrollHeight: { configurable: true, get: () => box.content },
    clientHeight: { configurable: true, get: () => box.view },
    scrollTop: {
      configurable: true,
      get: () => box.top,
      set: (top: number) => {
        box.top = clamp(top);
      },
    },
  });
  return clamp;
}

let clamp = (top: number) => top;
function Thread() {
  const { viewportRef, contentRef, atBottom } = useStickToBottom();
  return (
    <>
      <div
        data-testid="viewport"
        ref={(node) => {
          if (node) clamp = layOut(node);
          viewportRef.current = node;
        }}
      >
        <div ref={contentRef} />
      </div>
      <p>{atBottom ? "At the bottom" : "Reading earlier lines"}</p>
    </>
  );
}

beforeEach(() => {
  Object.assign(box, { content: 1000, view: 500, top: 0 });
  vi.stubGlobal("ResizeObserver", FakeResizeObserver);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("keeps a reader at the bottom when the view gets shorter", () => {
  render(<Thread />);
  const viewport = screen.getByTestId("viewport");
  expect(box.top).toBe(500);

  // A shorter view hides the newest lines and fires no scroll event.
  box.view = 300;
  FakeResizeObserver.current.resized(viewport);

  expect(box.top).toBe(700);
  expect(screen.getByText("At the bottom")).toBeInTheDocument();
});

it("leaves a reader of earlier lines in place, until everything fits", () => {
  render(<Thread />);
  const viewport = screen.getByTestId("viewport");
  box.top = 100;
  fireEvent.scroll(viewport);
  expect(screen.getByText("Reading earlier lines")).toBeInTheDocument();

  box.view = 400;
  FakeResizeObserver.current.resized(viewport);
  expect(box.top).toBe(100);
  expect(screen.getByText("Reading earlier lines")).toBeInTheDocument();

  box.view = 1200;
  box.top = clamp(box.top);
  FakeResizeObserver.current.resized(viewport);
  expect(screen.getByText("At the bottom")).toBeInTheDocument();
});
