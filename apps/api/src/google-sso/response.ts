import { z } from "../openapi";

export const googleSsoSettingsSchema = z
  .object({
    source: z.enum(["env", "database", "none"]).openapi({
      description:
        "Where the credentials come from: env when GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are set (they win), database when saved on this page, none otherwise.",
    }),
    saved: z.boolean().openapi({
      description: "Whether settings are saved on the admin page.",
    }),
    enabled: z.boolean().openapi({
      description:
        "Whether the sign-in page offers Google: on, with a client ID and a readable secret.",
    }),
    clientId: z.string().nullable(),
    clientSecretHint: z.string().nullable().openapi({
      description:
        "Last characters of the saved secret; the secret itself is never returned.",
    }),
    clientSecretUnreadable: z.boolean().openapi({
      description:
        "The saved secret can no longer be decrypted (AUTH_SECRET changed) and must be entered again.",
    }),
    allowedDomains: z.array(z.string()),
    allowDomainSignUp: z.boolean(),
    autoJoin: z
      .object({
        workspaceId: z.string(),
        workspaceName: z.string(),
        role: z.string(),
      })
      .nullable(),
    callbackUrl: z.string().openapi({
      description:
        "Authorized redirect URI to add to the OAuth client in Google Cloud Console.",
    }),
  })
  .openapi("GoogleSsoSettings");

export type GoogleSsoSettings = z.infer<typeof googleSsoSettingsSchema>;
