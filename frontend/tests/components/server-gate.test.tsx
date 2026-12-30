// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Gate = typeof import("../../src/components/server-gate");
let gate: Gate;
let fetchMock: ReturnType<typeof vi.fn>;

const APP = "App content";
const HEADING = "Waking up Talaan...";
const ASLEEP = "The server was asleep. The first visit can take up to a minute.";
const STILL = "The server is still not answering. Open its page to wake it, then come back. Talaan keeps checking.";
const GAVE_UP = "The server hasn't answered yet. Wake it, then choose Retry.";

// Only setTimeout is faked (see tests/waking-up-screen.test.tsx): Response bodies still read on real I/O.
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  vi.resetModules(); // fresh module: the in-memory `ready` flag starts false
  gate = await import("../../src/components/server-gate");
  fetchMock = vi.fn(hang);
  vi.stubGlobal("fetch", fetchMock);
  document.title = "Log in · Talaan";
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const ok = () => json(200, { status: "ok" });
/** What Render itself answers for a sleeping service: plain text, never our JSON. */
const hibernate = (status: number, routing: string, headers: Record<string, string> = {}) => () =>
  new Response("Service is waking up", { status, headers: { "Content-Type": "text/plain", "x-render-routing": routing, ...headers } });
const rateLimited = hibernate(429, "hibernate-rate-limited");
const pendingWake = (retryAfter = "5") => hibernate(503, "hibernate-pending-wake", { "Retry-After": retryAfter });
const html404 = () => new Response("<html>Not found</html>", { status: 404, headers: { "Content-Type": "text/html" } });
const wakeLink = () => screen.queryByRole("link", { name: /Wake the server/ });
/** Fires visibilitychange on document with the given state. */
function visibility(state: "visible" | "hidden") {
  vi.spyOn(document, "visibilityState", "get").mockReturnValue(state);
  document.dispatchEvent(new Event("visibilitychange"));
}
/** A fetch that answers `make()` (or throws it) after `ms` of fake time. */
const after = (ms: number, make: () => Response) => () =>
  new Promise<Response>((res, rej) =>
    setTimeout(() => {
      try {
        res(make());
      } catch (e) {
        rej(e);
      }
    }, ms),
  );
/** A fetch that never answers until its signal aborts. */
function hang(_url: string, init?: RequestInit) {
  return new Promise<Response>((_, rej) =>
    init?.signal?.addEventListener("abort", () => rej(new DOMException("Aborted", "AbortError"))),
  );
}
async function tick(ms: number) {
  await act(() => vi.advanceTimersByTimeAsync(ms));
  // Let real I/O (Response.json) and the state updates after it settle.
  for (let i = 0; i < 5; i++) await act(() => new Promise((r) => setImmediate(r)));
}
const mount = () =>
  render(
    <gate.ServerGate>
      <p>{APP}</p>
    </gate.ServerGate>,
  );
const heading = () => screen.queryByRole("heading", { name: HEADING });

it("a warm server: children after the check, and the screen never shows", async () => {
  fetchMock.mockImplementationOnce(after(200, ok));
  mount();
  expect(screen.queryByText(APP)).toBeNull();
  await tick(200);
  expect(screen.getByText(APP)).toBeTruthy();
  await tick(2000);
  expect(screen.queryByRole("status")).toBeNull();
  expect(heading()).toBeNull();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(fetchMock.mock.calls[0][0]).toBe("/api/v1/health");
});

it("a slow first answer shows the screen at 1.5 s, then swaps to the app and stops polling", async () => {
  let release!: (r: Response) => void;
  fetchMock.mockImplementationOnce(() => new Promise<Response>((r) => (release = r)));
  mount();
  await tick(gate.FIRST_MS - 1);
  expect(heading()).toBeNull();
  await tick(1);
  expect(heading()).toBeTruthy();
  expect(screen.queryByText(APP)).toBeNull();
  release(ok());
  await tick(0);
  expect(screen.getByText(APP)).toBeTruthy();
  expect(heading()).toBeNull();
  await tick(10_000);
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

describe("not ready answers keep the screen and lead to another try", () => {
  const cases: [string, (url: string, init?: RequestInit) => Promise<Response>][] = [
    ["500", after(10, () => json(500, { detail: "Server error" }))],
    ["502", after(10, () => json(502, { detail: "Bad gateway" }))],
    ["503", after(10, () => json(503, { detail: "Database unavailable" }))],
    ["504", after(10, () => json(504, { detail: "Gateway timeout" }))],
    ["408", after(10, () => json(408, { detail: "Request timeout" }))],
    ["a 429 from Render (hibernate-rate-limited)", after(10, rateLimited)],
    ["a 503 from Render (hibernate-pending-wake)", after(10, pendingWake("1"))],
    ["a 429 with neither marker", after(10, () => new Response("slow down", { status: 429, headers: { "Content-Type": "text/plain" } }))],
    ["a 404 HTML page", after(10, html404)],
    [
      "a rejected fetch",
      after(10, () => {
        throw new TypeError("Failed to fetch");
      }),
    ],
    ["an HTML 200", after(10, () => new Response("<html></html>", { status: 200, headers: { "Content-Type": "text/html" } }))],
    ["a 200 with the wrong body", after(10, () => json(200, { status: "nope" }))],
    ["a request held past the timeout", hang],
  ];
  it.each(cases)("%s", async (_name, first) => {
    fetchMock.mockImplementationOnce(first);
    mount();
    await tick(gate.FIRST_MS);
    expect(heading()).toBeTruthy();
    await tick(gate.TIMEOUT_MS + gate.DELAYS[0]);
    expect(fetchMock.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(heading()).toBeTruthy();
    expect(screen.queryByText(APP)).toBeNull();
  });
});

describe("a 4xx from our API means the backend is awake", () => {
  it.each([
    ["404", () => json(404, { detail: "Not Found" })],
    ["401", () => json(401, { detail: "Not authenticated" })],
    ["403", () => json(403, { detail: "Forbidden" })],
    ["405", () => json(405, { detail: "Method Not Allowed" })],
    ["429", () => json(429, { detail: "Too many requests" })],
  ])("%s", async (_name, make) => {
    fetchMock.mockImplementationOnce(after(10, make));
    mount();
    await tick(10);
    expect(screen.getByText(APP)).toBeTruthy();
    expect(heading()).toBeNull();
    await tick(10_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("a first attempt that fails fast shows the screen at once", () => {
  it.each([
    ["503", after(100, () => json(503, { detail: "Database unavailable" }))],
    [
      "a rejected fetch",
      after(100, () => {
        throw new TypeError("Failed to fetch");
      }),
    ],
  ])("%s", async (_name, first) => {
    fetchMock.mockImplementationOnce(first);
    mount();
    await tick(100);
    expect(heading()).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe(ASLEEP);
  });
});

it("gives up at 90 s with a Retry button; Retry polls again and a 200 shows the app", async () => {
  fetchMock.mockImplementation(after(10, () => json(503, {})));
  mount();
  await tick(gate.GIVE_UP_MS);
  expect(screen.getByText(GAVE_UP)).toBeTruthy();
  const calls = fetchMock.mock.calls.length;
  await tick(30_000);
  expect(fetchMock).toHaveBeenCalledTimes(calls);
  fetchMock.mockImplementation(after(10, ok));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Retry" })));
  expect(fetchMock).toHaveBeenCalledTimes(calls + 1);
  expect(heading()).toBeTruthy();
  await tick(10);
  expect(screen.getByText(APP)).toBeTruthy();
  expect(heading()).toBeNull();
});

it("after 90 s, Retry and Continue anyway both show; Continue anyway renders the app and stops polling", async () => {
  fetchMock.mockImplementation(after(10, () => json(503, {})));
  mount();
  await tick(gate.GIVE_UP_MS);
  expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Continue anyway" })));
  expect(screen.getByText(APP)).toBeTruthy();
  expect(heading()).toBeNull();
  const calls = fetchMock.mock.calls.length;
  await tick(30_000);
  expect(fetchMock).toHaveBeenCalledTimes(calls);
});

it("dots stop for reduced motion, the line is a polite status, and the title says waking", async () => {
  let release!: (r: Response) => void;
  fetchMock.mockImplementationOnce(() => new Promise<Response>((r) => (release = r)));
  const { container } = mount();
  await tick(gate.FIRST_MS);
  const dots = container.querySelectorAll(".animate-ledger-pulse");
  expect(dots).toHaveLength(3);
  for (const d of dots) {
    expect(d.classList.contains("motion-reduce:animate-none")).toBe(true);
    expect(d.closest('[aria-hidden="true"]')).toBeTruthy();
  }
  const status = screen.getByRole("status");
  expect(status.getAttribute("aria-live")).toBe("polite");
  expect(status.textContent).toBe(ASLEEP);
  expect(document.title).toBe("Waking up · Talaan");
  release(ok());
  await tick(0);
  expect(document.title).toBe("Log in · Talaan");
});

it("the status line is inserted empty and gets its text after mount", async () => {
  const records: MutationRecord[] = [];
  const observer = new MutationObserver((r) => records.push(...r));
  observer.observe(document.body, { childList: true, subtree: true });
  mount();
  await tick(gate.FIRST_MS);
  records.push(...observer.takeRecords());
  observer.disconnect();
  const status = screen.getByRole("status");
  const texted = records.some(
    (r) => r.target === status && [...r.addedNodes].some((n) => n.nodeType === Node.TEXT_NODE),
  );
  expect(texted).toBe(true);
  expect(status.textContent).toBe(ASLEEP);
});

it("restores the title on unmount", async () => {
  const { unmount } = mount();
  await tick(gate.FIRST_MS);
  expect(document.title).toBe("Waking up · Talaan");
  unmount();
  expect(document.title).toBe("Log in · Talaan");
});

it("says so when the browser is offline", async () => {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  fetchMock.mockImplementation(
    after(10, () => {
      throw new TypeError("Failed to fetch");
    }),
  );
  mount();
  await tick(10);
  expect(screen.getByRole("status").textContent).toBe("You seem to be offline. Talaan will keep trying.");
});

it("once ready, a later gate renders its children at once without a check", async () => {
  fetchMock.mockImplementationOnce(after(0, ok));
  const first = mount();
  await tick(0);
  expect(screen.getByText(APP)).toBeTruthy();
  first.unmount();
  mount();
  expect(screen.getByText(APP)).toBeTruthy();
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

const failFast = after(10, () => json(503, {}));

it("StrictMode keeps one live polling loop (the first mount's request is aborted)", async () => {
  fetchMock.mockImplementation(failFast);
  render(
    <StrictMode>
      <gate.ServerGate>
        <p>{APP}</p>
      </gate.ServerGate>
    </StrictMode>,
  );
  await tick(20_000);
  // One loop: tries at 0, 2010, 5020, 10030 (each fails after 10 ms; the next is at 20040).
  const live = fetchMock.mock.calls.filter(([, init]) => !(init as RequestInit).signal?.aborted);
  expect(live).toHaveLength(4);
  expect(fetchMock.mock.calls.length).toBeLessThanOrEqual(5);
});

it("an unmount mid-poll aborts the request and makes no further fetch", async () => {
  fetchMock.mockImplementation(hang);
  const { unmount } = mount();
  await tick(3000);
  const calls = fetchMock.mock.calls.length;
  unmount();
  expect((fetchMock.mock.calls[calls - 1][1] as RequestInit).signal?.aborted).toBe(true);
  await tick(30_000);
  expect(fetchMock).toHaveBeenCalledTimes(calls);
});

it("Retry restarts the 90 s clock", async () => {
  fetchMock.mockImplementation(failFast);
  mount();
  await tick(gate.GIVE_UP_MS);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Retry" })));
  await tick(80_000); // 170 s: still polling
  const calls = fetchMock.mock.calls.length;
  expect(screen.queryByText(GAVE_UP)).toBeNull();
  await tick(5000);
  expect(fetchMock.mock.calls.length).toBeGreaterThan(calls);
  await tick(5000); // 180 s: 90 s after Retry
  expect(screen.getByText(GAVE_UP)).toBeTruthy();
});

it("Retry moves focus to the status line, not to the body", async () => {
  fetchMock.mockImplementation(failFast);
  mount();
  await tick(gate.GIVE_UP_MS);
  const retry = screen.getByRole("button", { name: "Retry" });
  retry.focus();
  await act(async () => fireEvent.click(retry));
  expect(document.activeElement).toBe(screen.getByRole("status"));
});

it("does not overwrite a title set while the screen showed", async () => {
  let release!: (r: Response) => void;
  fetchMock.mockImplementationOnce(() => new Promise<Response>((r) => (release = r)));
  mount();
  await tick(gate.FIRST_MS);
  expect(document.title).toBe("Waking up · Talaan");
  document.title = "Applications · Talaan";
  release(ok());
  await tick(0);
  expect(document.title).toBe("Applications · Talaan");
});

it("when one gate gets the answer, a gate already mounted shows its children and stops polling", async () => {
  fetchMock.mockImplementationOnce(after(10, ok)).mockImplementationOnce(hang);
  render(
    <>
      <gate.ServerGate>
        <p>{APP}</p>
      </gate.ServerGate>
      <gate.ServerGate>
        <p>{APP}</p>
      </gate.ServerGate>
    </>,
  );
  await tick(10);
  expect(screen.getAllByText(APP)).toHaveLength(2);
  expect((fetchMock.mock.calls[1][1] as RequestInit).signal?.aborted).toBe(true);
  await tick(10_000);
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

describe("a sleeping server (Render's own answer)", () => {
  it("a 429 hibernate answer waits and retries: it is not an awake server", async () => {
    fetchMock.mockImplementationOnce(after(10, rateLimited)).mockImplementation(after(10, ok));
    mount();
    await tick(10);
    expect(screen.queryByText(APP)).toBeNull();
    expect(heading()).toBeTruthy();
    await tick(gate.DELAYS[0]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await tick(10);
    expect(screen.getByText(APP)).toBeTruthy();
  });

  it("a 503 with Retry-After: 5 is not retried before 5 s", async () => {
    fetchMock.mockImplementationOnce(after(10, pendingWake("5"))).mockImplementation(after(10, ok));
    mount();
    await tick(10);
    await tick(4900); // 4910 ms: the 2 s delay has passed, the 5 s Retry-After has not
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await tick(100);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("a Retry-After over 90 s cannot trap anyone: the give-up still reaches Retry", async () => {
    fetchMock.mockImplementation(after(10, pendingWake("600")));
    mount();
    await tick(gate.GIVE_UP_MS);
    expect(screen.getByText(GAVE_UP)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("a huge Retry-After is capped: the wait cannot overflow setTimeout and fire at once", async () => {
    fetchMock.mockImplementation(after(10, pendingWake("99999999999")));
    mount();
    await tick(1000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await tick(60_000); // an overflowed timer would have fired already and kept hammering
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await tick(gate.GIVE_UP_MS);
    expect(screen.getByText(GAVE_UP)).toBeTruthy();
  });

  it("the delays are 2, 3, 5 then 10 s", () => {
    expect(gate.DELAYS).toEqual([2000, 3000, 5000, 10_000]);
  });
});

describe("the Wake the server link", () => {
  it("is absent after 2 failed tries and present after 3, opening in a new tab; polling goes on", async () => {
    fetchMock.mockImplementation(failFast);
    mount();
    await tick(2010); // try 2 has failed
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(heading()).toBeTruthy();
    expect(wakeLink()).toBeNull();
    expect(screen.getByRole("status").textContent).toBe(ASLEEP);
    await tick(3030); // try 3 has failed
    expect(fetchMock).toHaveBeenCalledTimes(3);
    const link = wakeLink()!;
    expect(link.getAttribute("href")).toBe("/wake");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    expect(link.className).toContain("min-h-11");
    expect(screen.getByRole("status").textContent).toBe(STILL);
    await tick(5000);
    expect(fetchMock.mock.calls.length).toBeGreaterThan(3);
  });

  it("does not show while offline, even after 3 failures", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    fetchMock.mockImplementation(
      after(10, () => {
        throw new TypeError("Failed to fetch");
      }),
    );
    mount();
    await tick(6000);
    expect(fetchMock.mock.calls.length).toBeGreaterThanOrEqual(3);
    expect(wakeLink()).toBeNull();
    expect(screen.getByRole("status").textContent).toBe("You seem to be offline. Talaan will keep trying.");
  });

  it("shows at the give-up with Retry and Continue anyway, and Retry takes it away again", async () => {
    fetchMock.mockImplementation(failFast);
    mount();
    await tick(gate.GIVE_UP_MS);
    expect(wakeLink()).toBeTruthy();
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Continue anyway" })).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Retry" })));
    expect(wakeLink()).toBeNull();
  });
});

describe("coming back to the tab", () => {
  it("while waiting: checks at once, drops the pending wait, and keeps one timer chain", async () => {
    fetchMock.mockImplementation(failFast);
    mount();
    await tick(100); // try 1 failed at 10 ms; the next is due at 2010
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => visibility("visible"));
    await tick(0);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await tick(2000); // the dropped wait would have fired at 2010
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await tick(1500); // 100 + 10 + DELAYS[1] = 3110 from the check made at 100
    expect(fetchMock).toHaveBeenCalledTimes(3);
    await tick(1000);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("does not stack on a check that is still running", async () => {
    fetchMock.mockImplementation(hang);
    mount();
    await tick(gate.FIRST_MS);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => visibility("visible"));
    await act(async () => visibility("visible"));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does nothing on a hidden-state event", async () => {
    fetchMock.mockImplementation(failFast);
    mount();
    await tick(100);
    await act(async () => visibility("hidden"));
    await tick(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("after the give-up: one check, no polling and no new clock; a failure leaves the stopped screen", async () => {
    fetchMock.mockImplementation(failFast);
    mount();
    await tick(gate.GIVE_UP_MS);
    const calls = fetchMock.mock.calls.length;
    await act(async () => visibility("visible"));
    await tick(50);
    expect(fetchMock).toHaveBeenCalledTimes(calls + 1);
    await tick(60_000);
    expect(fetchMock).toHaveBeenCalledTimes(calls + 1);
    expect(screen.getByText(GAVE_UP)).toBeTruthy();
    expect(screen.queryByText(APP)).toBeNull();
  });

  it("after the give-up: a success opens the app", async () => {
    fetchMock.mockImplementation(failFast);
    mount();
    await tick(gate.GIVE_UP_MS);
    fetchMock.mockImplementation(after(10, ok));
    await act(async () => visibility("visible"));
    await tick(10);
    expect(screen.getByText(APP)).toBeTruthy();
    expect(heading()).toBeNull();
  });

  it("after the give-up: a second event while the probe still runs makes no second check", async () => {
    fetchMock.mockImplementation(failFast);
    mount();
    await tick(gate.GIVE_UP_MS);
    const calls = fetchMock.mock.calls.length;
    fetchMock.mockImplementation(hang);
    await act(async () => visibility("visible"));
    await act(async () => visibility("visible"));
    expect(fetchMock).toHaveBeenCalledTimes(calls + 1);
  });

  // A return check that begins at 89 s runs across the 90 s give-up. Its fetch honours the abort signal
  // as a real one does, so aborting it at the give-up would show as a rejection.
  const slowAbortable = (ms: number, make: () => Response) => (_url: string, init?: RequestInit) =>
    new Promise<Response>((res, rej) => {
      const t = setTimeout(() => res(make()), ms);
      init?.signal?.addEventListener("abort", () => {
        clearTimeout(t);
        rej(new DOMException("Aborted", "AbortError"));
      });
    });

  it("a return check in flight at the 90 s give-up still finishes, and a 200 at 94 s opens the app", async () => {
    fetchMock.mockImplementation(failFast);
    mount();
    await tick(89_000);
    fetchMock.mockImplementation(slowAbortable(5000, ok));
    await act(async () => visibility("visible")); // starts at 89 s, answers at 94 s
    await tick(1000); // 90 s: the give-up fires while the check runs
    await tick(5000); // 95 s: the 200 has arrived
    expect(screen.getByText(APP)).toBeTruthy();
    expect(heading()).toBeNull();
  });

  it("a return check in flight at the 90 s give-up that fails at 94 s leaves the stopped screen and no more requests", async () => {
    fetchMock.mockImplementation(failFast);
    mount();
    await tick(89_000);
    fetchMock.mockImplementation(slowAbortable(5000, () => json(500, { detail: "down" })));
    await act(async () => visibility("visible"));
    await tick(1000); // 90 s: give-up
    await tick(5000); // 95 s: the check failed at 94 s
    const calls = fetchMock.mock.calls.length;
    expect(screen.getByText(GAVE_UP)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Continue anyway" })).toBeTruthy();
    expect(screen.queryByText(APP)).toBeNull();
    await tick(120_000);
    expect(fetchMock).toHaveBeenCalledTimes(calls);
  });

  it("an unmount removes the listener and aborts a check it started", async () => {
    fetchMock.mockImplementation(failFast);
    const { unmount } = mount();
    await tick(gate.GIVE_UP_MS);
    fetchMock.mockImplementation(hang);
    await act(async () => visibility("visible"));
    const calls = fetchMock.mock.calls.length;
    expect((fetchMock.mock.calls[calls - 1][1] as RequestInit).signal?.aborted).toBe(false);
    unmount();
    expect((fetchMock.mock.calls[calls - 1][1] as RequestInit).signal?.aborted).toBe(true);
    await act(async () => visibility("visible"));
    await tick(1000);
    expect(fetchMock).toHaveBeenCalledTimes(calls);
  });

  it("once the app is up, the event does nothing", async () => {
    fetchMock.mockImplementationOnce(after(10, ok));
    mount();
    await tick(10);
    await act(async () => visibility("visible"));
    await tick(10);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
