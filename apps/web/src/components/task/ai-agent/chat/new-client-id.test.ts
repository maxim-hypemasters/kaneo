import { afterEach, expect, it, vi } from "vite-plus/test";
import { newClientId } from "./new-client-id";

afterEach(() => {
  vi.unstubAllGlobals();
});

it("makes a new id of 32 hex characters each time, also over plain HTTP", () => {
  // Pages that aren't a secure context have no crypto.randomUUID.
  vi.stubGlobal("crypto", {
    getRandomValues: crypto.getRandomValues.bind(crypto),
  });

  const ids = new Set(Array.from({ length: 50 }, newClientId));

  expect(ids.size).toBe(50);
  for (const id of ids) expect(id).toMatch(/^[0-9a-f]{32}$/);
});
