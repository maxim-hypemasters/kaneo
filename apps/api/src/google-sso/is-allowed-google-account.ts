/**
 * Whether a Google ID token's claims pass the allowed-domain list. The `hd`
 * claim names the Google Workspace that manages the account; the email
 * suffix is not enough, since a personal Google account can use any address.
 */
export function isAllowedGoogleAccount(
  claims: unknown,
  allowedDomains: readonly string[],
): boolean {
  if (allowedDomains.length === 0) return true;
  const hd =
    typeof claims === "object" &&
    claims !== null &&
    "hd" in claims &&
    typeof claims.hd === "string"
      ? claims.hd.toLowerCase()
      : null;
  return hd !== null && allowedDomains.includes(hd);
}
