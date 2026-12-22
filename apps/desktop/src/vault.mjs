import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

// The scoped HypeHub worker token is the only secret managed by this app.
// If OS encryption is unavailable the worker lives only until the app exits.
export class Vault {
  #writes = Promise.resolve();

  constructor(directory, encryption) {
    this.directory = directory;
    this.file = join(directory, "connections.bin");
    this.encryption = encryption;
  }

  async read() {
    try {
      const bytes = await readFile(this.file);
      const { result } = await this.encryption.decryptStringAsync(bytes);
      const saved = JSON.parse(result);
      return Array.isArray(saved) ? saved : [];
    } catch {
      return [];
    }
  }

  save(records) {
    this.#writes = this.#writes
      .then(async () => {
        if (
          !records.length ||
          !(await this.encryption.isAsyncEncryptionAvailable())
        ) {
          await rm(this.file, { force: true });
          return;
        }
        const bytes = await this.encryption.encryptStringAsync(
          JSON.stringify(records),
        );
        await mkdir(this.directory, { mode: 0o700, recursive: true });
        await writeFile(this.file, bytes, { mode: 0o600 });
      })
      .catch(() => rm(this.file, { force: true }).catch(() => {}));
    return this.#writes;
  }
}
