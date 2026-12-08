import { APIError } from "better-auth/api";
import type { GoogleRequestKind } from "./google-request-kind";
import { isAllowedGoogleAccount } from "./is-allowed-google-account";
import { resolveGoogleSso } from "./resolve-google-sso";

type UserInfo = { data?: unknown } | null | undefined;
type GoogleProvider = {
  id: string;
  options?: Record<string, unknown>;
  getUserInfo: (token: unknown) => Promise<UserInfo>;
};

const domainCheckedProviders = new WeakSet<object>();

function isGoogleProvider(value: unknown): value is GoogleProvider {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as { id?: unknown }).id === "google" &&
    typeof (value as { getUserInfo?: unknown }).getUserInfo === "function"
  );
}

// Returning null makes Better Auth refuse the sign-in with
// unable_to_get_user_info. This runs for the redirect callback, ID-token
// sign-in and account linking alike.
function checkDomainOnUserInfo(provider: GoogleProvider) {
  if (domainCheckedProviders.has(provider)) return;
  domainCheckedProviders.add(provider);
  const getUserInfo = provider.getUserInfo;
  provider.getUserInfo = async (token) => {
    const info = await getUserInfo.call(provider, token);
    if (!info) return info;
    const { allowedDomains } = await resolveGoogleSso();
    return isAllowedGoogleAccount(info.data, allowedDomains) ? info : null;
  };
}

/**
 * Better Auth builds its providers once at startup, but the Google provider
 * reads its options object on every call. Copying the current settings into
 * it before each Google request applies admin changes without a restart, on
 * every API instance.
 */
export async function prepareGoogleProvider(
  providers: readonly unknown[],
  kind: GoogleRequestKind,
): Promise<void> {
  const config = await resolveGoogleSso();
  if (!config.enabled && kind !== "callback") {
    throw new APIError("FORBIDDEN", {
      code: "GOOGLE_SIGN_IN_DISABLED",
      message: "Google sign-in is turned off on this instance.",
    });
  }

  const provider = providers.find(isGoogleProvider);
  if (!provider?.options) return;
  // A callback that arrives after Google was turned off fails the code
  // exchange and is redirected with an error, like any other failed sign-in.
  provider.options.clientId = config.enabled ? config.clientId : "";
  provider.options.clientSecret = config.enabled ? config.clientSecret : "";
  // One domain also filters Google's account picker; Better Auth then checks
  // the hd claim too. Several domains rely on the check above alone.
  provider.options.hd =
    config.allowedDomains.length === 1 ? config.allowedDomains[0] : undefined;
  checkDomainOnUserInfo(provider);
}
