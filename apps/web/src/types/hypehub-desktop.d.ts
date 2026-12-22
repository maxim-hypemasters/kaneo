import type { PersonalProvider } from "@/fetchers/assistant/change-personal-provider";

declare global {
  interface Window {
    hypehubDesktop?: {
      identify(userId: string | null, endpoint: string): void;
      prepare(
        workspace: string,
        provider: PersonalProvider,
      ): Promise<"ready" | "cancelled" | "failed" | false>;
      attach(workspace: string, code: string): Promise<boolean>;
      cancel(): void;
      disconnect(
        workspace: string,
        provider: PersonalProvider,
      ): Promise<boolean>;
    };
  }
}
