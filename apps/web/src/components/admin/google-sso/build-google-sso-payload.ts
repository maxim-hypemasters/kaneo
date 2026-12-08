import type { SaveGoogleSsoInput } from "@/fetchers/admin/save-google-sso";
import { parseDomains } from "./parse-domains";

export type GoogleSsoFormValues = {
  enabled: boolean;
  clientId: string;
  clientSecret: string;
  domainsText: string;
  allowDomainSignUp: boolean;
  autoJoinOn: boolean;
  autoJoinWorkspaceId: string | null;
  autoJoinRole: string;
};

// Credentials set by the environment are never sent, and a blank secret keeps
// the saved one. Domain sign-up and auto-join only go out with a domain.
export function buildGoogleSsoPayload(
  values: GoogleSsoFormValues,
  fromEnv: boolean,
): SaveGoogleSsoInput {
  const allowedDomains = parseDomains(values.domainsText);
  const restricted = allowedDomains.length > 0;
  const clientId = values.clientId.trim();
  const clientSecret = values.clientSecret.trim();

  return {
    enabled: fromEnv || values.enabled,
    ...(fromEnv || !clientId ? {} : { clientId }),
    ...(fromEnv || !clientSecret ? {} : { clientSecret }),
    allowedDomains,
    allowDomainSignUp: restricted && values.allowDomainSignUp,
    autoJoin:
      restricted && values.autoJoinOn && values.autoJoinWorkspaceId
        ? { workspaceId: values.autoJoinWorkspaceId, role: values.autoJoinRole }
        : null,
  };
}
