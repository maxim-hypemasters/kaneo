import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import getTaskAgentChat, {
  type ChatEntry,
  type TaskAgentChat,
} from "@/fetchers/agent/get-task-agent-chat";
import sendTaskAgentMessage, {
  type SentChatMessage,
} from "@/fetchers/agent/send-task-agent-message";
import { agentKeys } from "@/hooks/queries/agent/agent-keys";
import { HttpError } from "@/lib/http-error";
import { toast } from "@/lib/toast";
import {
  chatAgent,
  droppedMessage,
  hermesEntry,
  personEntry,
  queuedMessage,
  shipRun,
  systemEntry,
  toolEntry,
} from "./chat-fixtures";
import { HermesChat } from "./hermes-chat";

vi.mock("@/fetchers/agent/get-task-agent-chat", () => ({ default: vi.fn() }));
vi.mock("@/fetchers/agent/send-task-agent-message", () => ({
  default: vi.fn(),
}));
vi.mock("@/lib/invalidate-task-status-change", () => ({
  invalidateTaskStatusChange: vi.fn(),
}));
vi.mock("@/lib/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock("@/components/providers/auth-provider/hooks/use-auth", () => ({
  useAuth: () => ({ user: { id: "user-1", name: "Ada" } }),
}));
const navigate = vi.hoisted(() => vi.fn());
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => navigate }));
vi.mock("@/hooks/queries/workspace/use-active-workspace", () => ({
  default: () => ({ data: { slug: "acme" } }),
}));
vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({
    t: (key: string, values?: Record<string, unknown>) =>
      values ? `${key} ${JSON.stringify(values)}` : key,
    i18n: { language: "en-US" },
  }),
}));

const fetchChat = vi.mocked(getTaskAgentChat);
const send = vi.mocked(sendTaskAgentMessage);

function page(
  entries: ChatEntry[],
  overrides: Partial<TaskAgentChat> = {},
): TaskAgentChat {
  return { entries, messages: [], hasMore: false, reset: false, ...overrides };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

let queryClient: QueryClient;
type Props = Parameters<typeof HermesChat>[0];
function chat(props: Partial<Props> = {}) {
  return (
    <QueryClientProvider client={queryClient}>
      <HermesChat
        taskId="t1"
        projectId="p1"
        agent={chatAgent()}
        canUpdate
        {...props}
      />
    </QueryClientProvider>
  );
}
const renderChat = (props?: Partial<Props>) => render(chat(props));

const disclosure = () =>
  screen.getByRole("button", { name: "tasks:aiAgent.chat.title" });
const composer = () =>
  screen.getByRole("textbox", { name: "tasks:aiAgent.chat.composer.label" });
const typeMessage = (text: string) =>
  fireEvent.change(composer(), { target: { value: text } });
const pressSend = () =>
  fireEvent.keyDown(composer(), { key: "Enter", ctrlKey: true });
const sendButton = () =>
  screen.getByRole("button", { name: "tasks:aiAgent.chat.composer.send" });
// A send that settled frees Send a moment after the draft comes back.
const sendReady = () =>
  waitFor(() => expect(sendButton()).not.toHaveAttribute("aria-disabled"));
// The announcer's lines; other status messages have no lines.
const spoken = () =>
  Array.from(
    document.querySelectorAll('[role="status"] > span'),
    (line) => line.textContent,
  );
// What a socket message does.
const invalidateThread = () =>
  act(() => {
    void queryClient.invalidateQueries({ queryKey: agentKeys.chat("t1") });
  });
const sentClientId = (call: number) => send.mock.calls[call]?.[1].clientId;

beforeEach(() => {
  vi.clearAllMocks();
  fetchChat.mockReset();
  send.mockReset();
  queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, refetchOnWindowFocus: false },
      mutations: { retry: false },
    },
  });
});
afterEach(() => {
  cleanup();
  queryClient.clear();
});

it("shows readers the thread without a composer, and nothing before there is one", async () => {
  fetchChat.mockResolvedValue(
    page([hermesEntry(1, "The export lives in apps/api.")]),
  );
  const { container, rerender } = renderChat({
    canUpdate: false,
    agent: chatAgent({ chat: { hasThread: false } }),
  });
  expect(container).toBeEmptyDOMElement();

  rerender(chat({ canUpdate: false }));
  fireEvent.click(disclosure());

  expect(
    await screen.findByText("The export lives in apps/api."),
  ).toBeInTheDocument();
  expect(screen.queryByRole("textbox")).toBeNull();
});

it("offers editors the composer before any thread, and fetches nothing while it is closed", () => {
  renderChat({ agent: chatAgent({ chat: { hasThread: false } }) });

  expect(composer()).toHaveAttribute(
    "placeholder",
    "tasks:aiAgent.chat.composer.placeholder",
  );
  expect(composer()).toHaveAccessibleDescription(
    /tasks:aiAgent\.chat\.hint\.answer/,
  );
  expect(disclosure()).toHaveAttribute("aria-expanded", "false");
  expect(fetchChat).not.toHaveBeenCalled();
});

it("says why a blocked editor can't send, in place of the composer", () => {
  renderChat({
    agent: chatAgent({ chat: { blockers: ["runner_cannot_chat"] } }),
  });

  expect(
    screen.getByText("tasks:aiAgent.chat.blockers.runnerCannotChat"),
  ).toBeInTheDocument();
  expect(screen.queryByRole("textbox")).toBeNull();
});

it("keeps focus in the chat when a blocker replaces the composer", async () => {
  const { rerender } = renderChat();
  composer().focus();

  rerender(chat({ agent: chatAgent({ chat: { blockers: ["stopping"] } }) }));

  await waitFor(() =>
    expect(
      screen.getByRole("region", { name: "tasks:aiAgent.chat.title" }),
    ).toHaveFocus(),
  );
});

it("opens while Hermes answers, and adds what came after the cached thread", async () => {
  fetchChat.mockResolvedValueOnce(
    page([personEntry(1, "Where is the export?"), hermesEntry(2, "Looking.")]),
  );
  renderChat({ agent: chatAgent({ chat: { answering: "running" } }) });

  expect(disclosure()).toHaveAttribute("aria-expanded", "true");
  expect(await screen.findByText("Looking.")).toBeInTheDocument();
  expect(screen.getByText("Where is the export?")).toBeInTheDocument();
  expect(screen.getByText("tasks:aiAgent.chat.reading")).toBeInTheDocument();
  expect(fetchChat).toHaveBeenLastCalledWith(
    "t1",
    { after: undefined },
    expect.any(AbortSignal),
  );

  fetchChat.mockResolvedValueOnce(
    page([toolEntry(3), hermesEntry(4, "It lives in apps/api.")]),
  );
  invalidateThread();

  expect(await screen.findByText("It lives in apps/api.")).toBeInTheDocument();
  expect(fetchChat).toHaveBeenLastCalledWith(
    "t1",
    { after: 2 },
    expect.any(AbortSignal),
  );
  expect(screen.getByText("Looking.")).toBeInTheDocument();
});

it("opens when a Ship starts writing to the thread, and otherwise stays as left", async () => {
  fetchChat.mockResolvedValue(page([]));
  const { rerender } = renderChat();
  expect(disclosure()).toHaveAttribute("aria-expanded", "false");

  rerender(
    chat({ agent: chatAgent({ activeRun: shipRun({ status: "queued" }) }) }),
  );
  expect(disclosure()).toHaveAttribute("aria-expanded", "true");
  expect(
    await screen.findByText("tasks:aiAgent.chat.empty"),
  ).toBeInTheDocument();

  fireEvent.click(disclosure());
  rerender(chat({ agent: chatAgent({ activeRun: shipRun() }) }));
  expect(disclosure()).toHaveAttribute("aria-expanded", "false");
});

it("speaks Hermes's messages and steps that arrive while it is open, not tool calls", async () => {
  fetchChat.mockResolvedValueOnce(page([hermesEntry(1, "Old answer")]));
  renderChat({ agent: chatAgent({ chat: { answering: "running" } }) });
  await screen.findByText("Old answer");
  expect(spoken()).toEqual([]);

  fetchChat.mockResolvedValueOnce(
    page([
      toolEntry(2),
      hermesEntry(3, "The **export** is in `apps/api`."),
      systemEntry(4, { code: "step" }, "Running the tests"),
    ]),
  );
  invalidateThread();
  const said = [
    'tasks:aiAgent.chat.announce {"text":"The export is in apps/api."}',
    "Running the tests",
  ];
  await waitFor(() => expect(spoken()).toEqual(said));

  fetchChat.mockResolvedValueOnce(page([toolEntry(5, "read src/csv.ts")]));
  invalidateThread();
  expect(await screen.findByText("read src/csv.ts")).toBeInTheDocument();
  expect(spoken()).toEqual(said);
});

it("sends with Ctrl or Cmd+Enter, never with Enter alone or while an IME composes", async () => {
  fetchChat.mockResolvedValue(page([]));
  const sent = deferred<SentChatMessage>();
  send.mockReturnValueOnce(sent.promise);
  renderChat({ agent: chatAgent({ chat: { hasThread: false } }) });

  typeMessage("Where is the export?");
  fireEvent.keyDown(composer(), { key: "Enter" });
  fireEvent.keyDown(composer(), {
    key: "Enter",
    ctrlKey: true,
    isComposing: true,
  });
  fireEvent.keyDown(composer(), { key: "Enter", metaKey: true, keyCode: 229 });
  expect(composer()).toHaveValue("Where is the export?");

  fireEvent.keyDown(composer(), { key: "Enter", metaKey: true });
  expect(composer()).toHaveValue("");
  expect(composer()).toHaveFocus();
  expect(disclosure()).toHaveAttribute("aria-expanded", "true");
  await waitFor(() =>
    expect(send).toHaveBeenCalledWith("t1", {
      body: "Where is the export?",
      clientId: expect.stringMatching(/^[0-9a-f]{32}$/),
    }),
  );
  expect(
    await screen.findByText("tasks:aiAgent.chat.message.sending"),
  ).toBeInTheDocument();

  const clientId = sentClientId(0);
  const message = queuedMessage("m1", {
    clientId,
    body: "Where is the export?",
  });
  fetchChat.mockResolvedValue(page([], { messages: [message] }));
  act(() => sent.resolve({ message, mode: "answer", runId: "r1" }));

  expect(
    await screen.findByText("tasks:aiAgent.chat.message.waiting"),
  ).toBeInTheDocument();
  expect(screen.queryByText("tasks:aiAgent.chat.message.sending")).toBeNull();
  expect(screen.getByText("tasks:aiAgent.chat.messageSent")).toHaveAttribute(
    "role",
    "status",
  );
});

it("brings the draft back when a send fails, and sends the same text with the same clientId", async () => {
  fetchChat.mockResolvedValue(page([]));
  send.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  renderChat();

  typeMessage("Add a CSV option");
  pressSend();

  await waitFor(() => expect(composer()).toHaveValue("Add a CSV option"));
  expect(toast.error).toHaveBeenCalledWith("tasks:aiAgent.chat.errors.send", {
    description: undefined,
  });

  send.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  await sendReady();
  pressSend();
  await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
  expect(sentClientId(1)).toBe(sentClientId(0));
  await waitFor(() => expect(composer()).toHaveValue("Add a CSV option"));

  send.mockReturnValueOnce(new Promise<SentChatMessage>(() => {}));
  typeMessage("Add a JSON option");
  await sendReady();
  pressSend();
  await waitFor(() => expect(send).toHaveBeenCalledTimes(3));
  expect(sentClientId(2)).not.toBe(sentClientId(0));
});

it("keeps what was typed while a send failed, after the failed text", async () => {
  fetchChat.mockResolvedValue(page([]));
  let fail = (_error: Error) => {};
  send.mockReturnValueOnce(
    new Promise<SentChatMessage>((_, reject) => {
      fail = reject;
    }),
  );
  renderChat();

  typeMessage("Add a CSV option");
  pressSend();
  await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
  typeMessage("Also JSON");
  act(() => fail(new TypeError("Failed to fetch")));

  await waitFor(() =>
    expect(composer()).toHaveValue("Add a CSV option\n\nAlso JSON"),
  );
  send.mockReturnValueOnce(new Promise<SentChatMessage>(() => {}));
  await sendReady();
  pressSend();
  await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
  expect(send.mock.calls[1][1].body).toBe("Add a CSV option\n\nAlso JSON");
  // Not the same message any more.
  expect(sentClientId(1)).not.toBe(sentClientId(0));
});

it("sends one message at a time, while typing goes on", async () => {
  fetchChat.mockResolvedValue(page([]));
  const sent = deferred<SentChatMessage>();
  send.mockReturnValueOnce(sent.promise);
  renderChat();

  typeMessage("Where is the export?");
  pressSend();
  await screen.findByText("tasks:aiAgent.chat.message.sending");
  typeMessage("And the tests?");
  expect(sendButton()).toHaveAttribute("aria-disabled", "true");
  pressSend();
  fireEvent.click(sendButton());
  expect(send).toHaveBeenCalledTimes(1);
  expect(composer()).toHaveValue("And the tests?");

  const message = queuedMessage("m1", {
    clientId: sentClientId(0),
    body: "Where is the export?",
  });
  fetchChat.mockResolvedValue(page([], { messages: [message] }));
  act(() => sent.resolve({ message, mode: "answer", runId: "r1" }));
  send.mockReturnValueOnce(new Promise<SentChatMessage>(() => {}));
  await sendReady();
  pressSend();

  await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
  expect(send).toHaveBeenLastCalledWith("t1", {
    body: "And the tests?",
    clientId: expect.stringMatching(/^[0-9a-f]{32}$/),
  });
});

it("keeps a sent message when the thread fails to refresh, and offers to try again", async () => {
  fetchChat.mockResolvedValueOnce(page([hermesEntry(1, "Ask away.")]));
  renderChat();
  fireEvent.click(disclosure());
  await screen.findByText("Ask away.");

  let message = queuedMessage("m1");
  send.mockImplementationOnce(async (_taskId, { body, clientId }) => {
    message = queuedMessage("m1", { body, clientId });
    return { message, mode: "answer", runId: "r1" };
  });
  fetchChat.mockRejectedValueOnce(new HttpError(400, "Bad request"));
  typeMessage("Where is the export?");
  pressSend();

  expect(
    await screen.findByText("tasks:aiAgent.chat.refreshError"),
  ).toHaveAttribute("role", "status");
  expect(screen.getByText("Where is the export?")).toBeInTheDocument();
  expect(
    screen.getByText("tasks:aiAgent.chat.message.waiting"),
  ).toBeInTheDocument();

  const retried = deferred<TaskAgentChat>();
  fetchChat.mockReturnValueOnce(retried.promise);
  fireEvent.click(
    screen.getByRole("button", { name: "tasks:aiAgent.chat.tryAgain" }),
  );
  const retrying = await screen.findByRole("button", {
    name: "tasks:aiAgent.chat.tryingAgain",
  });
  expect(retrying).toHaveAttribute("aria-disabled", "true");

  act(() => retried.resolve(page([], { messages: [message] })));
  await waitFor(() =>
    expect(screen.queryByText("tasks:aiAgent.chat.refreshError")).toBeNull(),
  );
  expect(
    screen.getByText("tasks:aiAgent.chat.message.waiting"),
  ).toBeInTheDocument();
});

it("says why Hermes refused a message, and keeps the draft", async () => {
  fetchChat.mockResolvedValue(page([]));
  send.mockRejectedValueOnce(
    new HttpError(409, "Hermes can't take messages on this task now", {
      code: "AI_AGENT_CHAT_BLOCKED",
      issues: [{ path: "chat", message: "stopping" }],
    }),
  );
  renderChat();

  typeMessage("Also add tests");
  pressSend();
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith(
      "tasks:aiAgent.chat.errors.blocked",
      { description: "tasks:aiAgent.chat.blockers.stopping" },
    ),
  );

  send.mockRejectedValueOnce(
    new HttpError(429, "Too many messages", {
      code: "AI_AGENT_CHAT_QUEUE_FULL",
    }),
  );
  await waitFor(() => expect(composer()).toHaveValue("Also add tests"));
  await sendReady();
  pressSend();
  await waitFor(() =>
    expect(toast.error).toHaveBeenLastCalledWith(
      "tasks:aiAgent.chat.errors.queueFull",
      { description: undefined },
    ),
  );
  await waitFor(() => expect(composer()).toHaveValue("Also add tests"));
});

it("sends an undelivered message again, hiding it while it goes", async () => {
  fetchChat.mockResolvedValue(
    page([], {
      messages: [
        droppedMessage("m1", { body: "Add a CSV option" }),
        droppedMessage("m2", {
          body: "And JSON?",
          author: { id: "user-2", name: "Grace" },
        }),
        droppedMessage("m3", { body: "And tests?" }),
      ],
    }),
  );
  send.mockReturnValueOnce(new Promise<SentChatMessage>(() => {}));
  renderChat();
  fireEvent.click(disclosure());

  expect(
    await screen.findAllByText("tasks:aiAgent.chat.message.notDelivered"),
  ).toHaveLength(3);
  const sendAgain = screen.getAllByRole("button", {
    name: "tasks:aiAgent.chat.message.sendAgain",
  });
  expect(sendAgain).toHaveLength(2);
  fireEvent.click(sendAgain[0]);

  await waitFor(() =>
    expect(send).toHaveBeenCalledWith("t1", {
      body: "Add a CSV option",
      clientId: "retry-m1",
      retryOf: "m1",
    }),
  );
  expect(
    await screen.findByText("tasks:aiAgent.chat.message.sending"),
  ).toBeInTheDocument();
  expect(
    screen.getAllByText("tasks:aiAgent.chat.message.notDelivered"),
  ).toHaveLength(2);
  expect(screen.getByText("And JSON?")).toBeInTheDocument();

  // One message at a time: the other one waits.
  expect(sendAgain[1]).toHaveAttribute("aria-disabled", "true");
  fireEvent.click(sendAgain[1]);
  expect(send).toHaveBeenCalledTimes(1);
});

it("lets the open thread take the full height", async () => {
  fetchChat.mockResolvedValue(page([hermesEntry(1)]));
  renderChat();
  expect(
    screen.queryByRole("button", { name: "tasks:aiAgent.chat.fullHeight" }),
  ).toBeNull();

  fireEvent.click(disclosure());
  const thread = await screen.findByRole("region", {
    name: "tasks:aiAgent.chat.threadLabel",
  });
  const fullHeight = screen.getByRole("button", {
    name: "tasks:aiAgent.chat.fullHeight",
  });
  expect(fullHeight).toHaveAttribute("aria-pressed", "false");
  expect(fullHeight).toHaveAttribute(
    "aria-controls",
    disclosure().getAttribute("aria-controls"),
  );
  expect(thread).toHaveAttribute("tabindex", "0");
  expect(thread).toHaveClass("max-h-80");

  fireEvent.click(fullHeight);

  expect(fullHeight).toHaveAttribute("aria-pressed", "true");
  expect(thread).not.toHaveClass("max-h-80");
});

it("shows earlier messages above the thread on request", async () => {
  fetchChat.mockResolvedValueOnce(
    page([hermesEntry(101, "Newer answer")], { hasMore: true }),
  );
  renderChat();
  fireEvent.click(disclosure());

  const showEarlier = await screen.findByRole("button", {
    name: "tasks:aiAgent.chat.showEarlier",
  });
  fetchChat.mockResolvedValueOnce(page([hermesEntry(100, "Earlier answer")]));
  fireEvent.click(showEarlier);

  expect(await screen.findByText("Earlier answer")).toBeInTheDocument();
  // Show earlier passes no signal: nothing cancels it.
  expect(fetchChat).toHaveBeenLastCalledWith("t1", { before: 101 });
  expect(
    screen.getAllByText(/answer$/).map((node) => node.textContent),
  ).toEqual(["Earlier answer", "Newer answer"]);
  expect(
    screen.queryByRole("button", { name: "tasks:aiAgent.chat.showEarlier" }),
  ).toBeNull();
});

it("offers to try again when the thread doesn't load", async () => {
  fetchChat.mockRejectedValueOnce(new HttpError(404, "Not found"));
  renderChat();
  fireEvent.click(disclosure());

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "tasks:aiAgent.chat.loadError",
  );
  fetchChat.mockResolvedValueOnce(page([hermesEntry(1, "Back again")]));
  fireEvent.click(
    screen.getByRole("button", { name: "tasks:aiAgent.chat.tryAgain" }),
  );

  expect(await screen.findByText("Back again")).toBeInTheDocument();
});

it("keeps a tool group open when Show earlier adds calls to it", async () => {
  fetchChat.mockResolvedValueOnce(
    page(
      [
        toolEntry(11),
        toolEntry(12),
        toolEntry(13),
        toolEntry(14),
        hermesEntry(15, "Found it."),
        toolEntry(16),
      ],
      { hasMore: true },
    ),
  );
  renderChat();
  fireEvent.click(disclosure());
  fireEvent.click(
    await screen.findByRole("button", {
      name: 'tasks:aiAgent.chat.ranTools {"count":4}',
    }),
  );

  fetchChat.mockResolvedValueOnce(
    page([hermesEntry(9, "Looking."), toolEntry(10)]),
  );
  fireEvent.click(
    screen.getByRole("button", { name: "tasks:aiAgent.chat.showEarlier" }),
  );

  expect(await screen.findByText("Looking.")).toBeInTheDocument();
  expect(
    screen.getByRole("button", {
      name: 'tasks:aiAgent.chat.ranTools {"count":5}',
    }),
  ).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByText("read src/export-10.ts")).toBeInTheDocument();
});

it("opens a task link in Hermes's message in place", async () => {
  fetchChat.mockResolvedValueOnce(
    page([hermesEntry(1, "See [KAN-12](/acme/task/KAN-12).")]),
  );
  renderChat();
  fireEvent.click(disclosure());

  fireEvent.click(await screen.findByRole("link", { name: "KAN-12" }));

  expect(navigate).toHaveBeenCalledWith({ href: "/acme/task/KAN-12" });
});
