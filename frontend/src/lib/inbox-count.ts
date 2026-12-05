// The nav badge's pending count: memory only (never web storage). null = not known yet.
// A reset (sign-out, account change) or a local accept/dismiss bumps a generation, so a count requested before it is dropped.
// No React here: cache.ts (reached from server components) resets it. The hook lives in main-nav.tsx.
import { suggestionCount } from "./suggestions";

let count: number | null = null;
let generation = 0;
const listeners = new Set<() => void>();

export const getInboxCount = () => count;

export function setInboxCount(n: number | null) {
  if (n === count) return;
  count = n;
  for (const fn of [...listeners]) fn();
}

export function resetInboxCount() {
  generation++;
  setInboxCount(null);
}

export function subscribeInboxCount(fn: () => void) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

// A failed count only leaves the badge as it was.
export function refreshInboxCount() {
  const started = generation;
  return suggestionCount().then(
    (n) => {
      if (generation === started) setInboxCount(n);
    },
    () => {},
  );
}

// A local accept or dismiss wins over any count requested before it.
export function decrementInboxCount() {
  generation++;
  if (count === null) void refreshInboxCount();
  else setInboxCount(Math.max(0, count - 1));
}
