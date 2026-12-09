import { z } from "../../openapi";
import { CHAT_MESSAGE_MAX_CHARS } from "../constants";
import { nulFreeString } from "./nul-free-string";

const entryId = (description: string) =>
  z.coerce.number().int().min(1).optional().openapi({ description });

export const taskChatQuery = z
  .object({
    after: entryId(
      "Return the entries after this id, for polling. When too many arrived, `reset` is true and the latest page comes back instead.",
    ),
    before: entryId("Return the page of entries before this id."),
  })
  .refine(
    (query) => query.after === undefined || query.before === undefined,
    "Use after or before, not both",
  );

export type TaskChatQuery = z.infer<typeof taskChatQuery>;

export const sendChatMessageBody = z
  .object({
    body: nulFreeString().trim().min(1).max(CHAT_MESSAGE_MAX_CHARS),
    clientId: z
      .string()
      .trim()
      .min(8)
      .max(64)
      .regex(/^[A-Za-z0-9_-]+$/, "Use letters, digits, - and _")
      .openapi({
        description:
          "Chosen by the client for each message; sending the same one again returns the message already sent",
      }),
    retryOf: z
      .string()
      .min(1)
      .max(64)
      .regex(/^[A-Za-z0-9_-]+$/, "Not a message id")
      .optional()
      .openapi({
        description:
          "The id of your message that was not delivered, which this one sends again; the old one is then hidden",
      }),
  })
  .openapi("AgentChatMessageInput");

export type SendChatMessageInput = z.infer<typeof sendChatMessageBody>;
