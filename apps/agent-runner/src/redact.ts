const MIN_SECRET_LENGTH = 8;
// Shorter lines of the project's instructions are too likely to be common
// phrases to mask.
const MIN_INSTRUCTION_LINE_LENGTH = 40;
const MASK = "[redacted]";
// Environment variables with a name like these hold secrets.
const SECRET_ENV_NAME = /KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL/i;

const TOKEN_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\b(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g, MASK],
  [/\bkar_[A-Za-z0-9_-]{20,}\b/g, MASK],
  [/\bsk-[A-Za-z0-9-]{20,}\b/g, MASK],
  [/\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, MASK],
  [/\bxox[a-z]-[A-Za-z0-9-]{10,}/g, MASK],
  // To its END line, or to the end of a text that cut it short.
  [/-----BEGIN ([A-Z0-9 ]+)-----[\s\S]*?(?:-----END \1-----|$)/g, MASK],
  // scheme://user:password@, the user possibly empty.
  [/\b([a-z][a-z0-9+.-]*:\/\/)[^\s/@:]*:[^\s/]*@/gi, `$1${MASK}@`],
];

function maskValues(text: string, values: readonly string[]) {
  let result = text;
  for (const value of values) result = result.split(value).join(MASK);
  return result;
}

const longestFirst = (values: Iterable<string>) =>
  [...new Set(values)].sort((a, b) => b.length - a.length);

/**
 * Replaces known secret values, and anything shaped like a token, key or
 * credential, before text leaves the runner for Kaneo or the logs.
 */
export function createRedactor(secrets: ReadonlyArray<string | null>) {
  const values = longestFirst(
    secrets
      .filter((value): value is string => Boolean(value))
      .filter((value) => value.length >= MIN_SECRET_LENGTH),
  );
  return (text: string): string => {
    let result = maskValues(text, values);
    for (const [pattern, replacement] of TOKEN_PATTERNS)
      result = result.replace(pattern, replacement);
    return result;
  };
}

export type Redact = ReturnType<typeof createRedactor>;

/**
 * The values of the environment variables named like secrets, such as
 * DATABASE_PASSWORD or AWS_SECRET_ACCESS_KEY, for createRedactor: a value
 * the runner holds never reaches Kaneo or the logs, whatever its shape.
 */
export function secretEnvValues(env: NodeJS.ProcessEnv): string[] {
  return Object.entries(env).flatMap(([name, value]) =>
    value && SECRET_ENV_NAME.test(name) ? [value] : [],
  );
}

/**
 * A run's redactor that also masks the project's instructions, which are
 * for Hermes, not for everyone who reads the task: every line of 40
 * characters or more, without its list, quote or heading marker, unless it
 * has no letter or digit, as a rule line. They are masked first, so a line
 * that holds a secret goes whole.
 */
export function withProjectInstructions(
  redact: Redact,
  instructions: string,
): Redact {
  const lines = longestFirst(
    instructions
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length >= MIN_INSTRUCTION_LINE_LENGTH)
      .map((line) => line.replace(/^(?:[-*+>#]+|\d+[.)])\s+/, ""))
      .filter((line) => /[\p{L}\p{N}]/u.test(line)),
  );
  if (!lines.length) return redact;
  return (text) => redact(maskValues(text, lines));
}
