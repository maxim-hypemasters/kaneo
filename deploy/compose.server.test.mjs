import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

const root = path.resolve(import.meta.dirname, "..");

// The setup of a server that follows README.md, with some settings filled in.
function composeConfig(settings) {
  const dir = mkdtempSync(path.join(tmpdir(), "kaneo-server-test-"));
  try {
    mkdirSync(path.join(dir, "deploy"));
    for (const file of ["compose.yml", "deploy/compose.server.yml"]) {
      copyFileSync(path.join(root, file), path.join(dir, file));
    }
    let env = readFileSync(path.join(root, "deploy/.env.sample"), "utf8");
    for (const [name, value] of Object.entries(settings)) {
      env = env.replace(new RegExp(`^${name}=.*$`, "m"), `${name}=${value}`);
    }
    writeFileSync(path.join(dir, ".env"), env);
    return spawnSync(
      "docker",
      ["compose", "--profile", "agent", "config", "--format", "json"],
      {
        cwd: dir,
        encoding: "utf8",
        env: { PATH: process.env.PATH, HOME: process.env.HOME },
      },
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const settings = {
  KANEO_IMAGE_TAG: "3.0.0",
  ALLOWED_IPS: "192.0.2.1 198.51.100.0/24",
  POSTGRES_PASSWORD: "test-password",
  AUTH_SECRET: "test-secret-at-least-thirty-two-characters",
};

test("a server only opens Caddy's ports and runs one version of our images", () => {
  const result = composeConfig(settings);
  assert.equal(result.status, 0, result.stderr);
  const { services, networks } = JSON.parse(result.stdout);
  for (const [name, service] of Object.entries(services)) {
    assert.deepEqual(
      (service.ports ?? []).map((port) => port.published),
      name === "caddy" ? ["80", "443", "443"] : [],
      name,
    );
  }
  assert.match(services.kaneo.image, /\/kaneo:3\.0\.0$/);
  assert.match(services["agent-runner"].image, /\/agent-runner:3\.0\.0$/);

  // The app may only believe Caddy about who is visiting.
  assert.equal(
    services.kaneo.environment.TRUSTED_PROXIES,
    `127.0.0.0/8,::1/128,${networks.proxy.ipam.config[0].subnet}`,
  );
  assert.deepEqual(Object.keys(services.caddy.networks), ["proxy"]);
  for (const name of ["postgres", "agent-runner"]) {
    assert.deepEqual(Object.keys(services[name].networks), ["default"], name);
  }
  assert.equal(services.postgres.environment.AUTH_SECRET, undefined);
});

test("a server doesn't start before someone decides who can open it", () => {
  const result = composeConfig({ ...settings, ALLOWED_IPS: "" });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /ALLOWED_IPS/);
});
