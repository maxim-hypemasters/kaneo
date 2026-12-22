import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { ComponentType, ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

const m = vi.hoisted(() => {
  const device = Object.assign(vi.fn(), { approve: vi.fn(), deny: vi.fn() });
  return {
    device,
    session: { data: null as unknown, isPending: false },
    search: { user_code: "wdjb-mjht" } as { user_code?: string },
    navigate: vi.fn(),
  };
});
vi.mock("@/lib/auth-client", () => ({
  authClient: { device: m.device, useSession: () => m.session },
}));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
  useSearch: () => m.search,
  useNavigate: () => m.navigate,
  Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a>,
}));
vi.mock("@/hooks/queries/config/use-get-config", () => ({
  default: () => ({ data: undefined }),
}));
vi.mock("@/components/page-title", () => ({ default: () => null }));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, values?: { app?: string }) =>
      values?.app ? `${key} ${values.app}` : key,
  }),
}));
vi.mock("@/lib/toast", () => ({ toast: { error: vi.fn() } }));

const { Route } = await import("./approve");
const Page = Route.options.component as ComponentType;

const approveButton = { name: "auth:device.approve.approve" };

function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <Page />
    </QueryClientProvider>,
  );
}

const requestFrom = (client_id?: string, status = "pending") => ({
  data: { user_code: "WDJBMJHT", status, client_id },
  error: null,
});

beforeEach(() => {
  vi.clearAllMocks();
  m.session = {
    data: { user: { id: "user-1", email: "person@example.com" } },
    isPending: false,
  };
  m.search = { user_code: "wdjb-mjht" };
  m.device.mockResolvedValue(requestFrom("kaneo-cli"));
  m.device.approve.mockResolvedValue({ data: {}, error: null });
  m.device.deny.mockResolvedValue({ data: {}, error: null });
});
afterEach(cleanup);

it("shows the normalized code and confirms the approval in place", async () => {
  renderPage();
  fireEvent.click(await screen.findByRole("button", approveButton));
  expect(screen.getByText("WDJB-MJHT")).toBeInTheDocument();
  await waitFor(() =>
    expect(m.device.approve).toHaveBeenCalledWith({ userCode: "WDJBMJHT" }),
  );
  expect(m.device).toHaveBeenCalledWith({ query: { user_code: "WDJBMJHT" } });
  expect(
    await screen.findByText("auth:device.approved.description"),
  ).toHaveAttribute("role", "status");
  expect(m.navigate).not.toHaveBeenCalled();
});

it.each([
  ["kaneo-cli", "auth:device.apps.cli"],
  ["kaneo-mcp", "auth:device.apps.mcp"],
  ["acme-bot", "acme-bot"],
])("names %s before it can be approved", async (clientId, name) => {
  let answer = (_response: unknown) => {};
  m.device.mockReturnValue(
    new Promise((resolve) => {
      answer = resolve;
    }),
  );
  renderPage();
  expect(screen.queryByRole("button", approveButton)).toBeNull();

  answer(requestFrom(clientId));
  expect(await screen.findByRole("button", approveButton)).toBeEnabled();
  expect(
    screen.getByText(`auth:device.approve.description ${name}`),
  ).toBeInTheDocument();
});

it.each([
  ["an unknown or expired code", { data: null, error: { status: 400 } }],
  ["a code another account opened", requestFrom()],
  ["a code that was already used", requestFrom("kaneo-cli", "approved")],
])("offers no approval for %s", async (_case, response) => {
  m.device.mockResolvedValue(response);
  renderPage();
  expect(
    await screen.findByText("auth:device.unavailable.description"),
  ).toBeInTheDocument();
  expect(screen.queryByRole("button", approveButton)).toBeNull();
});

it("can load the request again after a failure", async () => {
  m.device.mockResolvedValueOnce({
    data: null,
    error: { status: 503, statusText: "Service Unavailable" },
  });
  renderPage();
  fireEvent.click(
    await screen.findByRole("button", { name: "common:error.tryAgain" }),
  );
  expect(await screen.findByRole("button", approveButton)).toBeEnabled();
});

it("confirms a denied request without connecting anything", async () => {
  renderPage();
  fireEvent.click(
    await screen.findByRole("button", { name: "auth:device.approve.deny" }),
  );
  expect(
    await screen.findByText("auth:device.denied.description"),
  ).toHaveAttribute("role", "status");
  expect(m.device.approve).not.toHaveBeenCalled();
});

it("keeps the request open when the server rejects the decision", async () => {
  m.device.approve.mockResolvedValue({
    data: null,
    error: { error_description: "Invalid user code" },
  });
  renderPage();
  const approve = await screen.findByRole("button", approveButton);
  fireEvent.click(approve);
  await waitFor(() => expect(approve).not.toBeDisabled());
  expect(screen.queryByText("auth:device.approved.description")).toBeNull();
});

it("sends signed-out visitors to sign in and back to this request", () => {
  m.session = { data: null, isPending: false };
  renderPage();
  fireEvent.click(
    screen.getByRole("button", { name: "auth:device.signIn.submit" }),
  );
  expect(m.device).not.toHaveBeenCalled();
  expect(m.navigate).toHaveBeenCalledWith({
    to: "/auth/sign-in",
    search: { redirect: "/device/approve?user_code=WDJBMJHT" },
  });
});
