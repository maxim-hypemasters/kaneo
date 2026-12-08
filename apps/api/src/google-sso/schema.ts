import { z } from "../openapi";

export const MAX_ALLOWED_DOMAINS = 20;

const HOSTNAME =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

const allowedDomain = z
  .string()
  .trim()
  .toLowerCase()
  .regex(HOSTNAME, "Enter a domain such as example.com");

export const updateGoogleSsoBody = z
  .object({
    enabled: z.boolean().openapi({
      description:
        "Whether people can sign in with Google. Always on while the environment provides the credentials.",
    }),
    clientId: z.string().trim().min(1).max(256).optional().openapi({
      description:
        "OAuth client ID from Google Cloud Console. Leave it out to keep the saved one.",
    }),
    clientSecret: z.string().trim().min(1).max(512).optional().openapi({
      description:
        "OAuth client secret. Encrypted at rest and never returned; leave it out to keep the saved one.",
    }),
    allowedDomains: z.array(allowedDomain).max(MAX_ALLOWED_DOMAINS).openapi({
      description:
        "Google Workspace domains (the hd claim) allowed to sign in with Google. Empty allows any Google account.",
    }),
    allowDomainSignUp: z.boolean().openapi({
      description:
        "Let people from the allowed domains create an account without an invitation, even when registration is disabled.",
    }),
    autoJoin: z
      .object({
        workspaceId: z.string().min(1),
        role: z.string().min(1).max(100).openapi({
          description:
            "A built-in role (viewer, member, admin) or one of the workspace's custom roles; never owner.",
        }),
      })
      .nullable()
      .openapi({
        description:
          "Workspace that new users who sign up with Google join, or null.",
      }),
  })
  .openapi("UpdateGoogleSsoSettings");

export type UpdateGoogleSsoInput = z.infer<typeof updateGoogleSsoBody>;
