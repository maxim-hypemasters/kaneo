import { client } from "@kaneo/libs";
import { HttpError } from "@/lib/http-error";

export async function deleteGoogleSso() {
  const response = await client.admin["google-sso"].$delete();

  if (!response.ok) {
    throw await HttpError.fromResponse(response);
  }

  return response.json();
}
