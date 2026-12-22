import { resolveApiBaseUrl } from "@kaneo/libs";

export function personalEndpoint() {
  const api = resolveApiBaseUrl(import.meta.env.VITE_API_URL);
  return new URL(api + "/assistant-helper", window.location.origin);
}
