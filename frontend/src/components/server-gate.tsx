"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { request } from "@/lib/http";

// The free-tier API and DB sleep when idle. Before an API-backed page mounts, one health check:
// a warm server shows the page at once; a check still pending at FIRST_MS (or one that failed
// sooner) shows a full-screen "Waking up" page that polls until the server answers. Memory only.
export const FIRST_MS = 1500;
export const TIMEOUT_MS = 8000; // per attempt
export const GIVE_UP_MS = 90_000; // stop polling and offer Retry
export const DELAYS = [2000, 2500, 3000]; // between failed attempts, then the last one each time

const ASLEEP = "The server was asleep. The first visit can take up to a minute.";
const OFFLINE = "You seem to be offline. Talaan will keep trying.";
const SLOW = "This is taking longer than usual.";
const TITLE = "Waking up · Talaan";

// Once the server answered, it stays answered for this page's life: client navigation never re-checks.
// A store, so every mounted gate (one that rendered before the flag flipped included) sees it.
let ready = false;
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
function markReady() {
  ready = true;
  for (const l of listeners) l();
}

async function check(signal: AbortSignal): Promise<boolean> {
  try {
    const body = await request<{ status?: unknown } | null>("/api/v1/health", { redirectOn401: false, signal });
    return body?.status === "ok";
  } catch {
    return false; // 5xx, network error, an HTML page (ApiError 0), timeout: not ready
  }
}

export function ServerGate({ children }: { children: React.ReactNode }) {
  const up = useSyncExternalStore(subscribe, () => ready, () => false);
  const [waking, setWaking] = useState(false);
  const [slow, setSlow] = useState(false);
  const [offline, setOffline] = useState(false);
  const [round, setRound] = useState(0); // Retry bumps it: restart polling and the give-up clock
  const status = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (up) return; // also stops this loop when another gate got the answer first
    let stopped = false;
    let ctrl: AbortController | undefined;
    let wait: ReturnType<typeof setTimeout> | undefined;
    let attempt = 0;
    const first = setTimeout(() => setWaking(true), FIRST_MS);
    const giveUp = setTimeout(() => {
      stop();
      setSlow(true);
    }, GIVE_UP_MS);
    const stop = () => {
      stopped = true;
      ctrl?.abort();
      clearTimeout(first);
      clearTimeout(wait);
      clearTimeout(giveUp);
    };
    const poll = async () => {
      const c = (ctrl = new AbortController());
      const timeout = setTimeout(() => c.abort(), TIMEOUT_MS);
      const ok = await check(c.signal);
      clearTimeout(timeout);
      if (stopped) return;
      if (ok) {
        stop();
        markReady();
        return;
      }
      clearTimeout(first); // a fast failure shows the screen now, not at FIRST_MS
      setWaking(true);
      setOffline(navigator.onLine === false);
      wait = setTimeout(poll, DELAYS[Math.min(attempt++, DELAYS.length - 1)]);
    };
    void poll();
    return stop;
  }, [round, up]);

  const showing = waking && !up;
  useEffect(() => {
    if (!showing) return;
    const prev = document.title;
    document.title = TITLE;
    return () => {
      if (document.title === TITLE) document.title = prev; // never undo a title Next set meanwhile
    };
  }, [showing]);

  if (up) return children;
  if (!waking) return null;
  return (
    <div className="fixed inset-0 flex flex-col items-center justify-center bg-bar-bg px-6 text-center text-bar-text">
      <h1 className="text-page-title">Waking up Talaan...</h1>
      <div aria-hidden="true" className="mt-6 flex gap-2">
        {[0, 1, 2].map((i) => (
          <span
            key={i}
            className="size-2 animate-ledger-pulse rounded-full bg-bar-text motion-reduce:animate-none"
            style={{ animationDelay: `${i * 0.3}s` }}
          />
        ))}
      </div>
      <p ref={status} tabIndex={-1} role="status" aria-live="polite" className="mt-6 max-w-sm outline-none">
        {slow ? SLOW : offline ? OFFLINE : ASLEEP}
      </p>
      {slow && (
        <button
          type="button"
          onClick={() => {
            setSlow(false);
            setRound((r) => r + 1);
            status.current?.focus(); // the button goes away: keep focus off <body>
          }}
          className="mt-4 min-h-11 min-w-11 rounded-sm border border-bar-text px-4 text-body-medium focus-visible:outline-bar-text"
        >
          Retry
        </button>
      )}
    </div>
  );
}
