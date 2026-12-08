import { describe, expect, it } from "vitest";
import { AuthGuardDO } from "./auth";

function fakeState() {
  const store = new Map<string, unknown>();
  return {
    storage: {
      get: async <T>(key: string) => store.get(key) as T | undefined,
      put: async (key: string, value: unknown) => {
        store.set(key, value);
      },
      delete: async (key: string) => {
        store.delete(key);
      },
    },
  } as unknown as DurableObjectState;
}

async function call(guard: AuthGuardDO, path: string) {
  const response = await guard.fetch(new Request(`https://auth-guard${path}`, { method: "POST" }));
  return (await response.json()) as { locked: boolean; retryAfterSeconds: number };
}

describe("sensitive-action lockout", () => {
  it("locks after five wrong attempts for fifteen minutes", async () => {
    const guard = new AuthGuardDO(fakeState());
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const result = await call(guard, "/fail?limit=5");
      expect(result.locked).toBe(false);
    }
    const fifth = await call(guard, "/fail?limit=5");
    expect(fifth.locked).toBe(true);
    expect(fifth.retryAfterSeconds).toBeGreaterThan(14 * 60);
    expect(fifth.retryAfterSeconds).toBeLessThanOrEqual(15 * 60);
  });

  it("reports the locked state without another attempt", async () => {
    const guard = new AuthGuardDO(fakeState());
    for (let attempt = 0; attempt < 5; attempt += 1) await call(guard, "/fail?limit=5");
    const status = await call(guard, "/status");
    expect(status.locked).toBe(true);
  });

  it("a correct secret clears earlier failures", async () => {
    const guard = new AuthGuardDO(fakeState());
    await call(guard, "/fail?limit=5");
    await call(guard, "/fail?limit=5");
    await guard.fetch(new Request("https://auth-guard/success", { method: "POST" }));
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const result = await call(guard, "/fail?limit=5");
      expect(result.locked).toBe(false);
    }
  });
});
