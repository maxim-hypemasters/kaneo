import { client } from "@kaneo/libs";
import type { InferRequestType } from "hono/client";
import { HttpError } from "@/lib/http-error";

export type SaveGoogleSsoInput = InferRequestType<
  (typeof client)["admin"]["google-sso"]["$put"]
>["json"];

export async function saveGoogleSso(data: SaveGoogleSsoInput) {
  const response = await client.admin["google-sso"].$put({ json: data });

  if (!response.ok) {
    throw await HttpError.fromResponse(response);
  }

  return response.json();
}
