import { client } from "@kaneo/libs";
import type { InferRequestType, InferResponseType } from "hono/client";
import { HttpError } from "@/lib/http-error";

type SendRoute =
  (typeof client)["agent"]["task"][":taskId"]["chat"]["messages"]["$post"];

export type SendChatMessageInput = InferRequestType<SendRoute>["json"];
export type SentChatMessage = InferResponseType<SendRoute, 200>;

// Sending the same clientId again returns the message already sent, so a
// send whose answer was lost can go again without a duplicate.
async function sendTaskAgentMessage(
  taskId: string,
  input: SendChatMessageInput,
) {
  const response = await client.agent.task[":taskId"].chat.messages.$post({
    param: { taskId },
    json: input,
  });

  if (!response.ok) {
    throw await HttpError.fromResponse(response);
  }

  return response.json();
}

export default sendTaskAgentMessage;
