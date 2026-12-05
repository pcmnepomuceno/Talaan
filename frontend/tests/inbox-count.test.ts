import { beforeEach, expect, it, vi } from "vitest";
import { resetCaches } from "../src/lib/cache";
import { getInboxCount, refreshInboxCount, setInboxCount } from "../src/lib/inbox-count";

let resolveCount: (n: number) => void;
vi.mock("../src/lib/suggestions", () => ({
  suggestionCount: () => new Promise<number>((resolve) => (resolveCount = resolve)),
}));

beforeEach(() => setInboxCount(null));

it("a count that was in flight before a reset is dropped", async () => {
  const pending = refreshInboxCount();
  resetCaches();
  resolveCount(7);
  await pending;
  expect(getInboxCount()).toBeNull();
});

it("without a reset the answer is kept", async () => {
  const pending = refreshInboxCount();
  resolveCount(7);
  await pending;
  expect(getInboxCount()).toBe(7);
});
