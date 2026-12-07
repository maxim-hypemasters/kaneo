import { constants } from "node:fs";
import { lstat, open } from "node:fs/promises";
import path from "node:path";
import type { HermesUser } from "./hermes-user";

/**
 * Reads a file Hermes wrote in a directory it made, as copyUntrustedFile
 * copies one: a symlink, a FIFO or other non-file, or a file Hermes's user
 * doesn't own is refused, and so is a directory that is a symlink, since
 * O_NOFOLLOW covers only the last part of a path. A file over `maxBytes` is
 * refused, or with `tail`, only its last `maxBytes` are read.
 */
export async function readUntrustedFile(
  dir: string,
  name: string,
  owner: HermesUser | null,
  options: { maxBytes: number; tail?: boolean },
): Promise<{ bytes: Buffer; truncated: boolean }> {
  if (path.basename(name) !== name)
    throw new Error(`${name} is not a plain file name`);
  const folder = await lstat(dir);
  if (!folder.isDirectory() || (owner && folder.uid !== owner.uid))
    throw new Error(`${path.basename(dir)} is not a directory Hermes made`);

  // O_NONBLOCK: opening a FIFO swapped in for the file would otherwise wait
  // for a writer forever, and no abort reaches a blocked open().
  const file = await open(
    path.join(dir, name),
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const stat = await file.stat();
    if (!stat.isFile() || (owner && stat.uid !== owner.uid))
      throw new Error(`${name} is not a file Hermes wrote`);
    const truncated = stat.size > options.maxBytes;
    if (truncated && !options.tail)
      throw new Error(`${name} is larger than ${options.maxBytes} bytes`);
    const length = Math.min(stat.size, options.maxBytes);
    const bytes = Buffer.alloc(length);
    let read = 0;
    while (read < length) {
      const { bytesRead } = await file.read(
        bytes,
        read,
        length - read,
        stat.size - length + read,
      );
      if (!bytesRead) break;
      read += bytesRead;
    }
    return { bytes: bytes.subarray(0, read), truncated };
  } finally {
    await file.close();
  }
}
