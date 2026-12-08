type AuthEndpointContext = {
  path?: string;
  params?: unknown;
  body?: unknown;
};

export type GoogleRequestKind = "sign-in" | "link" | "callback";

function field(value: unknown, key: string): unknown {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)[key]
    : undefined;
}

/** Which Google flow a Better Auth endpoint call belongs to, if any. */
export function googleRequestKind(
  ctx: AuthEndpointContext | null | undefined,
): GoogleRequestKind | null {
  const path = ctx?.path;
  if (typeof path !== "string") return null;
  if (path.startsWith("/callback/")) {
    const id = field(ctx?.params, "id") ?? path.slice("/callback/".length);
    return id === "google" ? "callback" : null;
  }
  if (field(ctx?.body, "provider") !== "google") return null;
  if (path === "/sign-in/social") return "sign-in";
  if (path === "/link-social") return "link";
  return null;
}
