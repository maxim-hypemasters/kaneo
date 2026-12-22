import { z } from "../../openapi";
import { MAX_TOOL_CALLS_PER_STEP } from "../constants";

export const personalProvider = z.enum(["chatgpt", "claude"]);

export const personalStatus = z.object({
  provider: personalProvider,
  state: z.enum(["pairing", "online", "offline", "expired"]),
});

export const pairingBody = z.object({ provider: personalProvider }).strict();
export const pairingResponse = z.object({
  code: z.string().openapi({
    description: "Single-use helper credential. Expires after five minutes.",
  }),
});

const connectionId = z.string().uuid();
export const renewalBody = z.union([
  z.object({ provider: personalProvider, connectionId }).strict(),
  // Earlier desktop builds saved just the worker token.
  z
    .object({
      provider: personalProvider,
      previousToken: z.string().regex(/^kac_[\w-]{43}$/),
    })
    .strict(),
]);
export type RenewalRequest = z.infer<typeof renewalBody>;
export const workerCredential = z.object({
  connectionId,
  token: z.string(),
  expiresIn: z.number().int().positive().openapi({
    description: "Lifetime of this worker token in seconds.",
  }),
});

// Provider output is untrusted. The normal assistant loop validates all tool
// arguments, checks the caller's permissions and requires approval for writes.
const text = z
  .string()
  .max(128_000)
  .refine((value) => !value.includes("\u0000"));
export const personalReply = z
  .object({
    content: text,
    calls: z
      .array(
        z
          .object({
            name: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),
            arguments: text,
          })
          .strict(),
      )
      .max(MAX_TOOL_CALLS_PER_STEP),
  })
  .strict()
  .refine((reply) => reply.content.trim() !== "" || reply.calls.length > 0);

const callId = z.string().uuid();
export const helperRequest = z.discriminatedUnion("action", [
  z.object({ action: z.literal("pair"), provider: personalProvider }).strict(),
  z.object({ action: z.literal("poll") }).strict(),
  z.object({ action: z.literal("check"), callId }).strict(),
  z
    .object({
      action: z.literal("finish"),
      callId,
      reply: personalReply.nullable(),
    })
    .strict(),
]);

export type HelperRequest = z.infer<typeof helperRequest>;
export const helperResponse = z.union([
  workerCredential,
  z.object({ callId, prompt: z.string() }),
  z.object({ active: z.boolean() }),
]);
