import { useQuery } from "@tanstack/react-query";
import { getGoogleSso } from "@/fetchers/admin/get-google-sso";

export const GOOGLE_SSO_QUERY_KEY = ["admin", "google-sso"] as const;

// Instance admins only: the API answers 403 to everyone else.
function useGoogleSso() {
  return useQuery({ queryKey: GOOGLE_SSO_QUERY_KEY, queryFn: getGoogleSso });
}

export default useGoogleSso;
