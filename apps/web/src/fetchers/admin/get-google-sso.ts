import { client } from "@kaneo/libs";
import type { InferResponseType } from "hono/client";
import { HttpError } from "@/lib/http-error";

export type GoogleSsoSettings = InferResponseType<
  (typeof client)["admin"]["google-sso"]["$get"],
  200
>;

export async function getGoogleSso() {
  const response = await client.admin["google-sso"].$get();

  if (!response.ok) {
    throw await HttpError.fromResponse(response);
  }

  return response.json();
}
