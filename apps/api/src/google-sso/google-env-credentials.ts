/**
 * GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, when both are set. They win over
 * the credentials saved on the admin page. Read at call time so tests can
 * stub them.
 */
export function getGoogleEnvCredentials(): {
  clientId: string;
  clientSecret: string;
} | null {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}
