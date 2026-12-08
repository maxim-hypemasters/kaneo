/** The redirect URI Google must allow; Better Auth serves it on the API origin. */
export function googleCallbackUrl(): string {
  const apiUrl = process.env.KANEO_API_URL || "http://localhost:1337";
  let origin: string;
  try {
    origin = new URL(apiUrl).origin;
  } catch {
    origin = apiUrl.split("/").slice(0, 3).join("/");
  }
  return `${origin}/api/auth/callback/google`;
}
