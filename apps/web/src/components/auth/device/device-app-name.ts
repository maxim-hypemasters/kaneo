import type { TFunction } from "i18next";

// Kaneo's own clients. Others are allowed by the operator with
// DEVICE_AUTH_CLIENT_IDS and are shown by their ID.
export function deviceAppName(clientId: string, t: TFunction): string {
  if (clientId === "kaneo-cli") return t("auth:device.apps.cli");
  if (clientId === "kaneo-mcp") return t("auth:device.apps.mcp");
  return clientId;
}
