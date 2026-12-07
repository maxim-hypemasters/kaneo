import { mkdir, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { runCommand } from "../process/run-command";
import { tempDir } from "../test-support/fixtures";
import { readUntrustedFile } from "./read-untrusted-file";

const limit = { maxBytes: 1024 };

async function evidenceDir() {
  const root = await tempDir();
  const dir = path.join(root, "tc1");
  await mkdir(dir);
  return { root, dir };
}

describe("readUntrustedFile", () => {
  it("reads a file Hermes wrote", async () => {
    const { dir } = await evidenceDir();
    await writeFile(path.join(dir, "round-1.log"), "ok");
    const { bytes, truncated } = await readUntrustedFile(
      dir,
      "round-1.log",
      null,
      limit,
    );
    expect(bytes.toString()).toBe("ok");
    expect(truncated).toBe(false);
  });

  it("refuses names that leave the directory", async () => {
    const { dir } = await evidenceDir();
    for (const name of ["../secret", "nested/file.log"])
      await expect(readUntrustedFile(dir, name, null, limit)).rejects.toThrow(
        "is not a plain file name",
      );
  });

  it("refuses a symlinked file or directory", async () => {
    const { root, dir } = await evidenceDir();
    await writeFile(path.join(root, "secret"), "token");
    await symlink(path.join(root, "secret"), path.join(dir, "round-1.log"));
    await expect(
      readUntrustedFile(dir, "round-1.log", null, limit),
    ).rejects.toThrow();
    await symlink(root, path.join(root, "tc2"));
    await expect(
      readUntrustedFile(path.join(root, "tc2"), "secret", null, limit),
    ).rejects.toThrow("is not a directory Hermes made");
  });

  it("refuses a directory another user owns", async () => {
    const { dir } = await evidenceDir();
    await writeFile(path.join(dir, "round-1.log"), "ok");
    const stranger = { uid: (process.getuid?.() ?? 0) + 4242, gid: 4242 };
    await expect(
      readUntrustedFile(dir, "round-1.log", stranger, limit),
    ).rejects.toThrow("is not a directory Hermes made");
  });

  it("refuses a FIFO without waiting for a writer", async () => {
    const { dir } = await evidenceDir();
    await runCommand("mkfifo", [path.join(dir, "round-1.log")], {
      check: true,
    });
    await expect(
      readUntrustedFile(dir, "round-1.log", null, limit),
    ).rejects.toThrow("is not a file Hermes wrote");
  });

  it("refuses a file over the limit, or reads only its end", async () => {
    const { dir } = await evidenceDir();
    await writeFile(path.join(dir, "big.log"), "a".repeat(1000) + "THE END");
    const small = { maxBytes: 7 };
    await expect(
      readUntrustedFile(dir, "big.log", null, small),
    ).rejects.toThrow("is larger than 7 bytes");
    const { bytes, truncated } = await readUntrustedFile(dir, "big.log", null, {
      ...small,
      tail: true,
    });
    expect(bytes.toString()).toBe("THE END");
    expect(truncated).toBe(true);
  });
});
