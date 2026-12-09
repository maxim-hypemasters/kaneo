import { describe, expect, it } from "vite-plus/test";
import {
  createRedactor,
  secretEnvValues,
  withProjectInstructions,
} from "./redact";

describe("createRedactor", () => {
  it("removes configured secrets and token-shaped strings", () => {
    const redact = createRedactor(["supersecretvalue", null, "short"]);
    expect(
      redact(
        "a supersecretvalue b ghp_abcdefghijklmnopqrstuvwxyz0123 kar_abcdefghijklmnopqrstuvwx short",
      ),
    ).toBe("a [redacted] b [redacted] [redacted] short");
  });

  it("removes OpenRouter-style keys", () => {
    expect(createRedactor([])("key sk-or-v1-0123456789abcdefghij")).toBe(
      "key [redacted]",
    );
  });

  it("removes AWS access key ids and Slack tokens", () => {
    const redact = createRedactor([]);
    expect(redact("aws AKIAIOSFODNN7EXAMPLE and ASIAY34FZKBOKMUTVV7A")).toBe(
      "aws [redacted] and [redacted]",
    );
    expect(redact("slack xoxb-1234567890-0987654321-AbCdEfGhIjKl.")).toBe(
      "slack [redacted].",
    );
    expect(redact("AKIA is a prefix; xoxb-short stays")).toBe(
      "AKIA is a prefix; xoxb-short stays",
    );
  });

  it("removes PEM blocks, also one cut short", () => {
    const redact = createRedactor([]);
    const key = [
      "-----BEGIN RSA PRIVATE KEY-----",
      "MIIEowIBAAKCAQEAu1SU1LfVLPHCozMxH2Mo4lgOEePzNm0tRgeLezV6ffAt0gun",
      "-----END RSA PRIVATE KEY-----",
    ].join("\n");
    expect(redact(`key:\n${key}\nafter`)).toBe("key:\n[redacted]\nafter");
    expect(redact(`key:\n${key.slice(0, 80)}`)).toBe("key:\n[redacted]");
  });

  it("removes the credentials of URLs and keeps the rest", () => {
    const redact = createRedactor([]);
    expect(
      redact("git clone https://x-access-token:s3cr3t@github.com/acme/app.git"),
    ).toBe("git clone https://[redacted]@github.com/acme/app.git");
    expect(redact("DATABASE_URL=postgres://kaneo:p@ss@db:5432/kaneo")).toBe(
      "DATABASE_URL=postgres://[redacted]@db:5432/kaneo",
    );
    expect(redact("REDIS_URL=redis://:hunter22@cache:6379")).toBe(
      "REDIS_URL=redis://[redacted]@cache:6379",
    );
    expect(redact("ssh://git@github.com/acme/app and https://x.dev/a@b")).toBe(
      "ssh://git@github.com/acme/app and https://x.dev/a@b",
    );
  });
});

describe("secretEnvValues", () => {
  it("masks the values of variables named like secrets, of 8 characters or more", () => {
    const values = secretEnvValues({
      DATABASE_PASSWORD: "hunter2hunter2",
      AWS_SECRET_ACCESS_KEY: "wJalrXUtnFEMI/K7MDENG",
      SENTRY_AUTH_TOKEN: "sntrys_abcdef123",
      SMTP_PASSWD: "mailpass99",
      GOOGLE_APPLICATION_CREDENTIALS: "/run/secrets/gcp.json",
      npm_config__authToken: "npm_token_value",
      SHORT_KEY: "abc",
      EMPTY_SECRET: "",
      HOME: "/home/runner",
      NODE_ENV: "production",
    });
    expect(values.sort()).toEqual(
      [
        "hunter2hunter2",
        "wJalrXUtnFEMI/K7MDENG",
        "sntrys_abcdef123",
        "mailpass99",
        "/run/secrets/gcp.json",
        "npm_token_value",
        "abc",
      ].sort(),
    );
    const redact = createRedactor(values);
    expect(
      redact("db hunter2hunter2 at /home/runner, key abc, mail mailpass99"),
    ).toBe("db [redacted] at /home/runner, key abc, mail [redacted]");
  });
});

describe("withProjectInstructions", () => {
  const instructions = [
    "# Deploying",
    "- Deploy with ./scripts/ship.sh --target internal-cluster-7",
    "Keep it short.",
    "> Staging lives at https://staging.internal.acme.example only",
    "1. Ask the platform team before touching billing code paths",
    "- Name branches after each ticket, always",
    "=".repeat(48),
  ].join("\n");

  it("masks each line of 40 characters or more, without its marker", () => {
    const redact = withProjectInstructions(createRedactor([]), instructions);
    expect(
      redact(
        "I'll Deploy with ./scripts/ship.sh --target internal-cluster-7 now.",
      ),
    ).toBe("I'll [redacted] now.");
    expect(
      redact(
        "Note: Staging lives at https://staging.internal.acme.example only.",
      ),
    ).toBe("Note: [redacted].");
    expect(
      redact("Ask the platform team before touching billing code paths"),
    ).toBe("[redacted]");
    expect(redact("Keep it short. # Deploying")).toBe(
      "Keep it short. # Deploying",
    );
    expect(redact("Name branches after each ticket, always.")).toBe(
      "[redacted].",
    );
    expect(redact(`| a |\n${"=".repeat(48)}`)).toBe(`| a |\n${"=".repeat(48)}`);
  });

  it("masks a line whole when it holds a secret, and still masks secrets", () => {
    const redact = withProjectInstructions(
      createRedactor(["tok3n-value-123"]),
      "Use the deploy token tok3n-value-123 for the staging cluster",
    );
    expect(
      redact(
        "Use the deploy token tok3n-value-123 for the staging cluster; tok3n-value-123",
      ),
    ).toBe("[redacted]; [redacted]");
  });

  it("returns the run's redactor as it is without long lines", () => {
    const redact = createRedactor([]);
    expect(withProjectInstructions(redact, "Run pnpm test.\n\n")).toBe(redact);
  });
});
