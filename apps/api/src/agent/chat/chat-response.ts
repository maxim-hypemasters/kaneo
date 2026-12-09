import { responseTimestamp, z } from "../../openapi";
import {
  CHAT_BLOCKERS,
  CHAT_DROP_REASONS,
  CHAT_ENTRY_KINDS,
  CHAT_MESSAGE_STATUSES,
  CHAT_MODES,
} from "../agent-types";
import { chatSystemDataSchema } from "./chat-system-data";

const person = z.object({ id: z.string(), name: z.string() }).nullable();

export const chatEntrySchema = z
  .object({
    id: z.number().int().openapi({
      description: "Increases along the thread; use it as a cursor",
    }),
    kind: z.enum(CHAT_ENTRY_KINDS).openapi({
      description:
        "person: a message Hermes read; hermes: his reply, in Markdown; tool: one tool call; tool_failed: a failed call and the start of its output; system: a line about the run",
    }),
    body: z.string(),
    continued: z.boolean().openapi({
      description:
        "A Hermes entry that continues the one before it; long messages are split",
    }),
    system: chatSystemDataSchema.nullable().openapi({
      description: "For system entries, what happened",
    }),
    author: person.openapi({ description: "Who wrote a person entry" }),
    clientId: z.string().nullable().openapi({
      description: "The clientId a person entry was sent with",
    }),
    runId: z.string().nullable(),
    createdAt: responseTimestamp,
  })
  .openapi("AgentChatEntry");

export type ChatEntry = z.infer<typeof chatEntrySchema>;

export const chatMessageSchema = z
  .object({
    id: z.string(),
    body: z.string(),
    status: z.enum(CHAT_MESSAGE_STATUSES).openapi({
      description:
        "queued: waiting for Hermes; delivered: he read it and it is in the thread; dropped: he never read it, see dropReason",
    }),
    dropReason: z.enum(CHAT_DROP_REASONS).nullable(),
    author: person,
    clientId: z.string(),
    runId: z.string().nullable().openapi({
      description: "The run the message waits for",
    }),
    createdAt: responseTimestamp,
  })
  .openapi("AgentChatMessage");

export type ChatMessage = z.infer<typeof chatMessageSchema>;

export const taskAgentChatSchema = z
  .object({
    entries: z.array(chatEntrySchema).openapi({
      description: "Oldest first",
    }),
    messages: z.array(chatMessageSchema).openapi({
      description:
        "Messages Hermes has not read yet, and those dropped since the last one he read, except any sent again",
    }),
    hasMore: z.boolean().openapi({
      description: "Earlier entries exist; fetch them with before",
    }),
    reset: z.boolean().openapi({
      description:
        "More entries arrived after the cursor than one poll returns; replace the thread with this page",
    }),
  })
  .openapi("TaskAgentChat");

export type TaskAgentChat = z.infer<typeof taskAgentChatSchema>;

export const sentChatMessageSchema = z
  .object({
    message: chatMessageSchema,
    mode: z.enum(CHAT_MODES),
    runId: z.string().openapi({
      description:
        "The run the message waits for. For a repeated clientId, the run it went to, which may have read it or ended since; empty when that run was deleted and a message sent now would start a new one",
    }),
  })
  .openapi("AgentChatMessageSent");

export type SentChatMessage = z.infer<typeof sentChatMessageSchema>;

export const taskChatStateSchema = z
  .object({
    hasThread: z.boolean(),
    answering: z.enum(["queued", "running"]).nullable().openapi({
      description: "The state of an ask answering messages, if one is active",
    }),
    mode: z.enum(CHAT_MODES).openapi({
      description: "What a message sent now would do, unless blocked",
    }),
    blockers: z.array(z.enum(CHAT_BLOCKERS)),
    branch: z.string().nullable().openapi({
      description: "The branch follow-up work goes to, once the task shipped",
    }),
  })
  .openapi("TaskAgentChatState");

export type TaskChatState = z.infer<typeof taskChatStateSchema>;
