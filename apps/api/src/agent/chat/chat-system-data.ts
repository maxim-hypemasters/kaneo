import { z } from "../../openapi";
import { AGENT_RUN_STATUSES, CHAT_RUN_KINDS } from "../agent-types";
import { nulFreeString } from "./nul-free-string";

const question = z.object({
  text: nulFreeString().max(500),
  options: z.array(nulFreeString().max(200)).max(4),
});

// What the runner may report about itself. A step's text is the entry body.
export const runnerSystemDataSchema = z.discriminatedUnion("code", [
  z.object({ code: z.literal("step") }),
  z.object({
    code: z.literal("interrupted"),
    messages: z.number().int().min(1).max(100).openapi({
      description: "How many messages Hermes stopped to read",
    }),
  }),
  z.object({ code: z.literal("resumed") }),
  z.object({ code: z.literal("finishing") }),
  z.object({
    code: z.literal("needs_input"),
    questions: z.array(question).max(8),
  }),
  z.object({
    code: z.literal("waiting_reply"),
    until: z.iso.datetime().openapi({
      description: "When the run stops waiting for a reply",
    }),
  }),
  z.object({ code: z.literal("no_reply") }),
  z.object({ code: z.literal("session_restarted") }),
]);

export type RunnerSystemData = z.infer<typeof runnerSystemDataSchema>;

const apiSystemDataSchemas = [
  z.object({
    code: z.literal("run_started"),
    kind: z.enum(CHAT_RUN_KINDS),
    followUp: z.boolean(),
  }),
  z.object({
    code: z.literal("run_restarted"),
    attempt: z.number().int(),
  }),
  z.object({
    code: z.literal("run_finished"),
    kind: z.enum(CHAT_RUN_KINDS),
    followUp: z.boolean(),
    status: z.enum(AGENT_RUN_STATUSES),
    errorCode: z.string().nullable(),
    prUrl: z.string().nullable(),
    pushed: z.boolean().nullable().openapi({
      description:
        "For a Ship that succeeded, whether it pushed; false when a follow-up changed nothing",
    }),
    questions: z.number().int().openapi({
      description: "Questions the run left in the Questions card",
    }),
  }),
  z.object({ code: z.literal("truncated") }),
] as const;

export const chatSystemDataSchema = z
  .discriminatedUnion("code", [
    ...runnerSystemDataSchema.options,
    ...apiSystemDataSchemas,
  ])
  .openapi("AgentChatSystemLine");

export type ChatSystemData = z.infer<typeof chatSystemDataSchema>;

// What agent_chat_entry.data holds: a system line's details, or a mark on a
// Hermes entry that continues the previous one (long messages are split).
export type ChatEntryData = ChatSystemData | { continued: true };
