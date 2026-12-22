import { join } from "node:path";
import {
  accountAction,
  exchange,
  parseCode,
} from "../../web/public/hypehub-chat.mjs";
import { authorize, providerRuntime } from "./accounts.mjs";
import { chatEndpoint, identifier, profileKey } from "./policy.mjs";
import { credential, isToken } from "./renewal.mjs";
import { Vault } from "./vault.mjs";
import { serve } from "./worker.mjs";

// Each desktop login has its own workspace workers. A pending browser sign-in
// must never become a grant for the next user, workspace or server.
export class Connections {
  #workers = new Map();
  #pending;
  #closed = false;

  constructor({
    userData,
    origin,
    userId,
    endpoint,
    resources,
    encryption,
    sessionFetch,
    confirm,
  }) {
    this.url = chatEndpoint(endpoint, origin);
    this.userId = identifier(userId);
    this.directory = join(
      userData,
      "profiles",
      profileKey(origin, this.url, userId),
    );
    this.vault = new Vault(this.directory, encryption);
    this.resources = resources;
    this.sessionFetch = sessionFetch;
    this.confirm = confirm;
    this.ready = this.#restore();
  }

  #runtime(workspace, provider) {
    return providerRuntime(
      this.resources,
      this.directory,
      identifier(workspace),
      provider,
    );
  }

  async #restore() {
    const records = await this.vault.read();
    if (this.#closed) return;
    for (const record of records) {
      if (
        record.url !== this.url ||
        !Number.isFinite(record.expires) ||
        !isToken(record.token)
      )
        continue;
      this.#start(record);
    }
    if (this.#workers.size !== records.length) await this.#save();
  }

  #save() {
    return this.vault.save(
      Array.from(this.#workers.values(), (worker) => worker.record),
    );
  }

  #start(record) {
    const { workspace, provider } = record;
    const runtime = this.#runtime(workspace, provider);
    this.#workers.get(workspace)?.stop.abort();
    const stop = new AbortController();
    this.#workers.set(workspace, { record, stop });
    const done = () => {
      if (stop.signal.aborted) return;
      this.#workers.delete(workspace);
      void this.#save();
    };
    void serve(record, runtime, stop.signal, {
      sessionFetch: this.sessionFetch,
      save: () => this.#save(),
    }).then(done, done);
  }

  cancel() {
    this.#pending?.stop.abort();
    this.#pending = undefined;
  }

  async prepare(workspace, provider) {
    if (this.#pending?.until && this.#pending.until <= Date.now())
      this.cancel();
    if (this.#closed || this.#pending) return "failed";
    const runtime = this.#runtime(workspace, provider);
    const stop = new AbortController();
    const pending = { workspace, provider, stop };
    this.#pending = pending;
    try {
      await this.ready;
      stop.signal.throwIfAborted();
      const accepted = await authorize(
        provider,
        runtime,
        stop.signal,
        (signedIn) =>
          this.confirm(provider, new URL(this.url).origin, signedIn),
      );
      if (!accepted || stop.signal.aborted) return "cancelled";
      pending.until = Date.now() + 60_000;
      return "ready";
    } catch {
      return stop.signal.aborted ? "cancelled" : "failed";
    } finally {
      if (this.#pending === pending && !pending.until) this.cancel();
    }
  }

  async attach(workspace, code) {
    const grant = this.#pending;
    if (
      !grant?.until ||
      grant.until <= Date.now() ||
      grant.workspace !== workspace
    )
      return false;
    grant.until = 0;
    try {
      if (typeof code !== "string" || code.length > 2300) return false;
      const { url, provider, token } = parseCode(code);
      if (url.href !== this.url || provider !== grant.provider) return false;
      const paired = await exchange(
        url,
        token,
        { action: "pair", provider },
        grant.stop.signal,
      );
      if (grant.stop.signal.aborted) return false;
      this.#start({
        workspace,
        provider,
        url: this.url,
        ...credential(paired),
      });
      await this.#save();
      return true;
    } finally {
      if (grant === this.#pending) this.cancel();
    }
  }

  async disconnect(workspace, provider) {
    const runtime = this.#runtime(workspace, provider);
    this.cancel();
    await this.ready;
    if (this.#closed) return;
    this.#workers.get(workspace)?.stop.abort();
    this.#workers.delete(workspace);
    await this.#save();
    const signal = AbortSignal.timeout(20_000);
    await accountAction(provider, "logout", signal, runtime);
  }

  close(forget = false) {
    this.#closed = true;
    this.cancel();
    for (const { stop } of this.#workers.values()) stop.abort();
    this.#workers.clear();
    if (forget) return this.#save();
  }
}
