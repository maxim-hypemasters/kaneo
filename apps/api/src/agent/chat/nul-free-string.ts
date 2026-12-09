import { z } from "../../openapi";

/**
 * A string Postgres can store: text and jsonb reject U+0000, which binary
 * command output or a paste can carry. It is stripped first, so a trim or
 * length check chained after it sees the stripped text.
 */
export const nulFreeString = () =>
  z.string().overwrite((value) => value.replaceAll("\u0000", ""));
