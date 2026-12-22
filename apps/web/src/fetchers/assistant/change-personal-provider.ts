import { client } from "@kaneo/libs";
import type { InferRequestType } from "hono/client";
import { HttpError } from "@/lib/http-error";
import { personalEndpoint } from "./personal-endpoint";

const personal = client.assistant[":workspaceId"].personal;
export type PersonalProvider = InferRequestType<
  typeof personal.$put
>["json"]["provider"];

export async function changePersonalProvider(
  workspaceId: string,
  provider: PersonalProvider | null,
) {
  const param = { workspaceId };
  if (!provider) {
    const response = await personal.$delete({ param });
    if (!response.ok) throw await HttpError.fromResponse(response);
    return null;
  }
  const response = await personal.$put({ param, json: { provider } });
  if (!response.ok) throw await HttpError.fromResponse(response);
  const { code } = await response.json();
  const url = personalEndpoint();
  url.hash = provider + "." + code;
  return { provider, code: url.href };
}
