"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ApiError, request } from "../lib/http";
import { WakeLink } from "./wake-link";

// The free-tier API and DB sleep when idle. Before an API-backed page mounts, one health check:
// a warm server shows the page at once; a check still pending at FIRST_MS (or one that failed
// sooner) shows a full-screen "Waking up" page that polls until the server answers. Memory only.
export const FIRST_MS = 1500;
export const TIMEOUT_MS = 8000; // per attempt
export const GIVE_UP_MS = 90_000; // stop polling and offer Retry or Continue anyway
export const DELAYS = [2000, 3000, 5000, 10_000]; // between failed attempts, then the last one each time (never shorter than Retry-After)
const HINT_AFTER = 3; // failed tries before the wake link shows

const ASLEEP = "The server was asleep. The first visit can take up to a minute.";
const OFFLINE = "You seem to be offline. Talaan will keep trying.";
const STILL = "The server is still not answering. Open its page to wake it, then come back. Talaan keeps checking.";
const SLOW = "The server hasn't answered yet. Wake it, then choose Retry.";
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

type Result = { ok: boolean; retryAfter: number | null };

async function check(signal: AbortSignal): Promise<Result> {
  try {
    const body = await request<{ status?: unknown } | null>("/api/v1/health", { redirectOn401: false, signal });
    return { ok: body?.status === "ok", retryAfter: null };
  } catch (e) {
    if (!(e instanceof ApiError)) return { ok: false, retryAfter: null };
    // A 4xx from OUR API means a backend answered, so let the page in: during a deploy gap (Vercel
    // live before Render), a rollback or a rate limit, /api/v1/health 404s or 429s and would trap
    // every page. Render's own hibernate answers (429, 503) and HTML pages are not ours, and 408 is a
    // timeout: those stay not ready, like 5xx and status 0 (network, timeout, non-JSON 200).
    const awake = e.origin === "api" && e.status >= 400 && e.status < 500 && e.status !== 408;
    return { ok: awake, retryAfter: e.retryAfterSeconds };
  }
}

export function ServerGate({ children }: { children: React.ReactNode }) {
  const up = useSyncExternalStore(subscribe, () => ready, () => false);
  const [waking, setWaking] = useState(false);
  const [slow, setSlow] = useState(false);
  const [offline, setOffline] = useState(false);
  const [failures, setFailures] = useState(0);
  const [round, setRound] = useState(0); // Retry bumps it: restart polling and the give-up clock
  const status = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (up) return; // also stops this loop when another gate got the answer first
    let gone = false; // unmounted, or the app is up: nothing may run any more
    let polling = true; // false once the loop gave up or succeeded
    let inFlight = false;
    let ctrl: AbortController | undefined;
    let wait: ReturnType<typeof setTimeout> | undefined;
    let attempt = 0;
    let failed = 0;
    const first = setTimeout(() => setWaking(true), FIRST_MS);
    const giveUp = setTimeout(() => {
      polling = false; // no abort: a check already running keeps its own TIMEOUT_MS, and a 200 still opens the app
      clearTimeout(first);
      clearTimeout(wait);
      setSlow(true);
    }, GIVE_UP_MS);
    const stop = () => {
      gone = true;
      polling = false;
      document.removeEventListener("visibilitychange", onVisible);
      ctrl?.abort();
      clearTimeout(first);
      clearTimeout(wait);
      clearTimeout(giveUp);
    };
    // One health check. Never two at once: callers test inFlight first.
    const attemptOnce = async () => {
      inFlight = true;
      const c = (ctrl = new AbortController());
      const timeout = setTimeout(() => c.abort(), TIMEOUT_MS);
      const r = await check(c.signal);
      clearTimeout(timeout);
      inFlight = false;
      return r;
    };
    const poll = async () => {
      const r = await attemptOnce();
      if (gone) return;
      if (r.ok) {
        stop();
        markReady();
        return;
      }
      if (!polling) return; // gave up while this check ran, and it failed: the stopped screen stays
      clearTimeout(first); // a fast failure shows the screen now, not at FIRST_MS
      setWaking(true);
      setOffline(navigator.onLine === false);
      setFailures(++failed);
      const delay = DELAYS[Math.min(attempt++, DELAYS.length - 1)];
      // Capped at the give-up time: setTimeout overflows (fires at once) above 2^31 ms.
      wait = setTimeout(poll, Math.min(GIVE_UP_MS, Math.max(delay, (r.retryAfter ?? 0) * 1000)));
    };
    // After the give-up: one check, no polling, no new clock. Success opens the app; a failure leaves
    // the stopped screen as it is.
    const probe = async () => {
      const r = await attemptOnce();
      if (gone || polling || !r.ok) return;
      stop();
      markReady();
    };
    // The tab came back (a sleeping tab's timers run late, and after the give-up nothing runs): check
    // now. Skipped while a check is running.
    function onVisible() {
      if (document.visibilityState !== "visible" || gone || inFlight) return;
      if (polling) {
        clearTimeout(wait); // the pending wait is replaced by this check; poll() sets the next one
        void poll();
      } else void probe();
    }
    document.addEventListener("visibilitychange", onVisible);
    void poll();
    return stop;
  }, [round, up]);

  // The live region mounts empty and gets its text after mount, so screen readers announce it.
  const [said, setSaid] = useState(false);
  useEffect(() => {
    if (!waking) return;
    let live = true;
    queueMicrotask(() => {
      if (live) setSaid(true);
    });
    return () => {
      live = false;
    };
  }, [waking]);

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
        {said ? (slow ? SLOW : offline ? OFFLINE : failures >= HINT_AFTER ? STILL : ASLEEP) : ""}
      </p>
      {(slow || (failures >= HINT_AFTER && !offline)) && <WakeLink className="mt-2 focus-visible:outline-bar-text" />}
      {slow && (
        <div className="mt-4 flex gap-3">
          <button
            type="button"
            onClick={() => {
              setSlow(false);
              setFailures(0);
              setRound((r) => r + 1);
              status.current?.focus(); // the button goes away: keep focus off <body>
            }}
            className="min-h-11 min-w-11 rounded-sm border border-bar-text px-4 text-body-medium focus-visible:outline-bar-text"
          >
            Retry
          </button>
          <button
            type="button"
            onClick={markReady}
            className="min-h-11 min-w-11 rounded-sm border border-bar-text px-4 text-body-medium focus-visible:outline-bar-text"
          >
            Continue anyway
          </button>
        </div>
      )}
    </div>
  );
}
