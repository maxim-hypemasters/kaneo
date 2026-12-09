/**
 * The id a message is sent with: 32 random hex characters. Not
 * crypto.randomUUID, which only secure contexts have: a self-hosted
 * instance may be opened over plain HTTP at a local address.
 */
export function newClientId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}
