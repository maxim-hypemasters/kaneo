import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { changePersonalProvider } from "@/fetchers/assistant/change-personal-provider";
import getAssistantStatus, {
  type AssistantStatus,
} from "@/fetchers/assistant/get-assistant-status";
import { assistantKeys } from "@/hooks/queries/assistant/assistant-keys";
import { PersonalAssistantSettings } from "./personal-assistant-settings";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, children }: { to: string; children?: ReactNode }) => (
    <a href={to}>{children}</a>
  ),
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: { name?: string }) => options?.name ?? key,
  }),
}));
vi.mock("@/fetchers/assistant/get-assistant-status", () => ({
  default: vi.fn(),
}));
vi.mock("@/fetchers/assistant/change-personal-provider", () => ({
  changePersonalProvider: vi.fn(),
}));
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

afterEach(() => {
  cleanup();
  delete window.hypehubDesktop;
  vi.resetAllMocks();
});

describe("personal chat settings", () => {
  it.each(["chatgpt", "claude"] as const)(
    "authorizes %s on desktop before replacing an existing connection",
    async (provider) => {
      const client = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });
      const off: AssistantStatus = {
        enabled: false,
        canManage: false,
        reason: "not_configured",
        model: null,
      };
      const label = (key: string) => "settings:personalAssistant." + key;
      const desktop = {
        identify: vi.fn(),
        cancel: vi.fn(),
        prepare: vi
          .fn()
          .mockResolvedValueOnce("cancelled")
          .mockResolvedValueOnce("failed")
          .mockResolvedValue("ready"),
        attach: vi.fn().mockResolvedValue(true),
        disconnect: vi.fn().mockResolvedValue(true),
      };
      window.hypehubDesktop = desktop;
      const status = vi.mocked(getAssistantStatus).mockResolvedValue(off);
      const change = vi
        .mocked(changePersonalProvider)
        .mockResolvedValueOnce({ provider, code: "single-use" })
        .mockResolvedValue(null);
      render(
        <QueryClientProvider client={client}>
          <PersonalAssistantSettings workspaceId="ws1" />
        </QueryClientProvider>,
      );
      const name = label(provider === "chatgpt" ? provider : "claudeDesktop");
      const signIn = () => screen.findByRole("button", { name });
      fireEvent.click(await signIn());
      await waitFor(() =>
        expect(desktop.prepare).toHaveBeenCalledWith("ws1", provider),
      );
      await waitFor(() => expect(client.isMutating()).toBe(0));
      expect(change).not.toHaveBeenCalled();
      fireEvent.click(await signIn());
      expect(await screen.findByRole("alert")).toHaveTextContent(
        label("signInError"),
      );
      expect(change).not.toHaveBeenCalled();
      status.mockResolvedValue({
        ...off,
        enabled: true,
        personal: { provider, state: "online" },
      });
      fireEvent.click(await signIn());
      await waitFor(() =>
        expect(desktop.attach).toHaveBeenCalledWith("ws1", "single-use"),
      );
      expect(
        await screen.findByRole("link", { name: label("open") }),
      ).toBeInTheDocument();
      expect(screen.queryByLabelText(label("code"))).toBeNull();
      expect(
        screen.queryByRole("link", { name: label("download") }),
      ).toBeNull();
      status.mockResolvedValue(off);
      fireEvent.click(screen.getByRole("button", { name: label("signOut") }));
      await waitFor(() =>
        expect(desktop.disconnect).toHaveBeenCalledWith("ws1", provider),
      );
      expect(change).toHaveBeenLastCalledWith("ws1", null);
      client.clear();
    },
  );

  it.each(["chatgpt", "claude"] as const)(
    "pairs %s for the active member, hides the redeemed code and disconnects",
    async (provider) => {
      const client = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });
      const off: AssistantStatus = {
        enabled: false,
        canManage: false,
        reason: "not_configured",
        model: null,
      };
      const call = vi.mocked(changePersonalProvider);
      const status = vi.mocked(getAssistantStatus);
      status
        .mockResolvedValueOnce(off)
        .mockResolvedValueOnce({
          ...off,
          personal: { provider, state: "pairing" },
        })
        .mockResolvedValue(off);
      call
        .mockResolvedValueOnce({ provider, code: "one-time-code" })
        .mockResolvedValue(null);
      render(
        <QueryClientProvider client={client}>
          <PersonalAssistantSettings workspaceId="ws1" />
        </QueryClientProvider>,
      );
      const label = (id: string) => "settings:personalAssistant." + id;
      fireEvent.click(
        await screen.findByRole("button", { name: label(provider) }),
      );
      const code = await screen.findByLabelText(label("code"));
      expect(code).toHaveAttribute("type", "password");
      expect(code).toHaveValue("one-time-code");
      expect(call).toHaveBeenCalledWith("ws1", provider);
      expect(
        screen.getByRole("link", { name: label("download") }),
      ).toHaveAttribute("href", "/hypehub-chat.mjs");
      act(() => {
        client.setQueryData(assistantKeys.status("ws1"), {
          ...off,
          enabled: true,
          personal: { provider, state: "online" },
        });
      });
      expect(
        await screen.findByRole("link", { name: label("open") }),
      ).toBeInTheDocument();
      expect(screen.queryByLabelText(label("code"))).not.toBeInTheDocument();
      fireEvent.click(
        screen.getByRole("button", { name: label("disconnect") }),
      );
      await waitFor(() => expect(call).toHaveBeenLastCalledWith("ws1", null));
      expect(
        await screen.findByText(label("workspaceOff")),
      ).toBeInTheDocument();
      client.clear();
    },
  );
});
