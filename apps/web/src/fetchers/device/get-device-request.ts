import { authClient } from "@/lib/auth-client";

type DeviceRequest = { clientId: string };

/**
 * The app behind a device code, or null when this account can't approve it:
 * the code is unknown, expired, used, or was opened by another account.
 * Reading it links the request to this account, which approving needs.
 */
export async function getDeviceRequest(
  userCode: string,
): Promise<DeviceRequest | null> {
  const { data, error } = await authClient.device({
    query: { user_code: userCode },
  });
  if (error?.status === 400) return null;
  if (error) throw new Error(error.error_description ?? error.statusText);
  // Kaneo's API adds the client to Better Auth's answer.
  const { client_id: clientId } = data as { client_id?: string | null };
  return data.status === "pending" && clientId ? { clientId } : null;
}
