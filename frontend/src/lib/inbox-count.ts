// The nav badge's pending count: memory only (never web storage). null = not known yet.
// No React here: cache.ts (reached from server components) resets it. The hook lives in main-nav.tsx.
import { suggestionCount } from "./suggestions";

let count: number | null = null;
const listeners = new Set<() => void>();

export const getInboxCount = () => count;

export function setInboxCount(n: number | null) {
  if (n === count) return;
  count = n;
  for (const fn of [...listeners]) fn();
}

export function subscribeInboxCount(fn: () => void) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

// A failed count only leaves the badge as it was.
export const refreshInboxCount = () => suggestionCount().then(setInboxCount, () => {});
