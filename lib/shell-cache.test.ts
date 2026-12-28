import { describe, it, expect, vi, afterEach } from "vitest";
import { clearShellCache, SHELL_CACHE_NAME } from "./shell-cache";

function stubCaches() {
  const deleteMock = vi.fn().mockResolvedValue(true);
  Object.defineProperty(globalThis, "caches", {
    configurable: true,
    value: { delete: deleteMock },
  });
  return deleteMock;
}

afterEach(() => {
  // @ts-expect-error - cleaning up the test-only stub between tests.
  delete globalThis.caches;
});

describe("clearShellCache", () => {
  it("deletes the shell cache by its exact name", async () => {
    const deleteMock = stubCaches();
    await clearShellCache();
    expect(deleteMock).toHaveBeenCalledWith(SHELL_CACHE_NAME);
  });

  it("does not throw when the Cache Storage API is unavailable", async () => {
    await expect(clearShellCache()).resolves.toBeUndefined();
  });
});
