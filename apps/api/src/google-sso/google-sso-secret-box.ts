import { openSecret, sealSecret } from "../utils/secret-box";

const PURPOSE = "google-sso-client-secret:v1";
const CONTEXT = "instance:google-sso";

export function sealGoogleClientSecret(clientSecret: string): string {
  return sealSecret(clientSecret, PURPOSE, CONTEXT);
}

/** Null when the secret cannot be opened, for example after AUTH_SECRET changed. */
export function openGoogleClientSecret(ciphertext: string): string | null {
  return openSecret(ciphertext, PURPOSE, CONTEXT);
}
