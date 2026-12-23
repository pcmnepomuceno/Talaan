// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AccountScreen } from "../src/app/(app)/account/account-screen";
import { ToastProvider } from "../src/components/toast";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/account" }));

const json = (status: number, body?: unknown, headers?: Record<string, string>) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status, headers });
type Handler = (init?: RequestInit) => Response | Promise<Response>;
const ME = "GET /api/v1/me";
const LIST = "GET /api/v1/tokens";
const CREATE = "POST /api/v1/tokens";
const revokePath = (id: number) => `DELETE /api/v1/tokens/${id}`;
const SECRET = `tlk_${"Ab3-".repeat(10)}Zq9`; // fake; 43 characters like the real thing
const user = { id: 1, email: "ana@example.ph", account_name: "Ana Cruz", is_admin: false };

const tok = (over: Partial<Record<string, unknown>> = {}) => ({
  id: 1,
  name: "Apps Script",
  last4: "Zq9x",
  scopes: ["suggestions:write"],
  created_at: "2026-11-20T18:00:00+00:00", // Nov 21 in Manila
  expires_at: "2027-02-18T18:00:00+00:00", // Feb 19 in Manila
  last_used_at: null,
  revoked_at: null,
  status: "active",
  ...over,
});
const created = (token = SECRET, over: Partial<Record<string, unknown>> = {}) => ({ ...tok(over), token });

let handlers: Record<string, Handler>;
const keyOf = (input: unknown, init?: RequestInit) => `${init?.method ?? "GET"} ${String(input)}`;
const calls = (key: string) => vi.mocked(globalThis.fetch).mock.calls.filter(([p, init]) => keyOf(p, init) === key);
const bodyOf = (key: string, n = 0) => JSON.parse(String(calls(key)[n][1]?.body));
const writeText = vi.fn<(text: string) => Promise<void>>();
const setClipboard = (value: unknown) => Object.defineProperty(navigator, "clipboard", { value, configurable: true });

beforeEach(() => {
  writeText.mockReset().mockResolvedValue(undefined);
  setClipboard({ writeText });
  handlers = { [ME]: () => json(200, user), [LIST]: () => json(200, { items: [] }) };
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const h = handlers[keyOf(input, init)];
    if (!h) throw new Error(`unexpected fetch ${keyOf(input, init)}`);
    return h(init);
  });
});
let stopFocusLog = () => {}; // removes the focusin listener of a test that fails before it finishes
afterEach(() => {
  stopFocusLog();
  stopFocusLog = () => {};
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
});

const mount = () =>
  render(
    <ToastProvider>
      <AccountScreen />
    </ToastProvider>,
  );
const tokenList = () => screen.getByRole("list", { name: "Your tokens" });
const nameBox = () => screen.getByLabelText("Name") as HTMLInputElement;
const suggestionsBox = () => screen.getByRole("checkbox", { name: "Add suggestions to my inbox" }) as HTMLInputElement;
const exportBox = () => screen.getByRole("checkbox", { name: "Read my export" }) as HTMLInputElement;
const expiry = () => screen.getByLabelText("Expires in") as HTMLSelectElement;
const passwordBox = () => screen.getByLabelText("Your password") as HTMLInputElement;
const submit = () => screen.getByRole("button", { name: /Create token|Creating/ }) as HTMLButtonElement;
const tokenField = () => screen.queryByLabelText("Token") as HTMLInputElement | null;
const dialog = () => document.querySelector("dialog")!;
// The toast region is always mounted and empty; a banner is an alert with text.
const banners = () => screen.queryAllByRole("alert").filter((el) => el.textContent);
const banner = async () => {
  await waitFor(() => expect(banners()).toHaveLength(1));
  return banners()[0];
};
const COPY_FAILED = "Couldn't copy. Select it and copy it yourself.";
const describedBy = (el: HTMLElement) =>
  (el.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .map((id) => document.getElementById(id)?.textContent ?? "")
    .join(" ");
const sectionHeading = () => screen.getByRole("heading", { name: "Access tokens" });

async function fill({ name = "Apps Script", scopes = ["suggestions:write"], days = "90", password = "Secret1!" } = {}) {
  await userEvent.type(nameBox(), name);
  if (scopes.includes("suggestions:write")) await userEvent.click(suggestionsBox());
  if (scopes.includes("export:read")) await userEvent.click(exportBox());
  await userEvent.selectOptions(expiry(), days);
  await userEvent.type(passwordBox(), password);
}
async function open() {
  mount();
  await screen.findByRole("heading", { name: "Access tokens" });
  await waitFor(() => expect(calls(LIST)).toHaveLength(1));
}
async function make(token = SECRET) {
  handlers[CREATE] = () => json(201, created(token));
  await fill();
  await userEvent.click(submit());
  await screen.findByRole("heading", { name: "New token, shown once" });
}

describe("section", () => {
  it("links to the Gmail script guide, in a new tab, inside the tokens section", async () => {
    mount();
    const link = await screen.findByRole("link", { name: /^Set up the Gmail script/ });
    expect(link.textContent).toBe("Set up the Gmail script (opens in a new tab)");
    expect(link.getAttribute("href")).toBe("https://github.com/pcmnepomuceno/Talaan/blob/main/docs/GMAIL_SCRIPT.md");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    expect(sectionHeading().parentElement?.contains(link)).toBe(true);
  });

  it("sits above Export my data with a plain explanation", async () => {
    await open();
    const heading = screen.getByRole("heading", { name: "Access tokens" });
    const exportHeading = screen.getByRole("heading", { name: "Export my data" });
    expect(heading.compareDocumentPosition(exportHeading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText(/read your export or add suggestions/i)).toBeTruthy();
  });

  it("form fields carry the right autocomplete attributes", async () => {
    await open();
    expect(nameBox().getAttribute("autocomplete")).toBe("off");
    expect(passwordBox().getAttribute("autocomplete")).toBe("current-password");
  });

  it("offers 30, 90 and 365 days with 90 selected", async () => {
    await open();
    expect([...expiry().options].map((o) => [o.value, o.textContent])).toEqual([
      ["30", "30 days"],
      ["90", "90 days"],
      ["365", "365 days"],
    ]);
    expect(expiry().value).toBe("90");
  });
});

describe("list", () => {
  it("shows a loading state, then the empty state", async () => {
    let release!: (r: Response) => void;
    handlers[LIST] = () => new Promise<Response>((r) => (release = r));
    mount();
    expect(await screen.findByText("Loading access tokens")).toBeTruthy();
    await act(async () => release(json(200, { items: [] })));
    expect(await screen.findByText("No tokens yet.")).toBeTruthy();
  });

  it("shows a load error with Retry", async () => {
    handlers[LIST] = () => json(500, { detail: "boom" });
    await open();
    const alert = await screen.findByText("Couldn't load your tokens.");
    expect(alert).toBeTruthy();
    handlers[LIST] = () => json(200, { items: [tok()] });
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Apps Script")).toBeTruthy();
    expect(calls(LIST)).toHaveLength(2);
  });

  it("keeps the newer list when two list requests resolve out of order", async () => {
    const pending: ((r: Response) => void)[] = [];
    handlers[LIST] = () => new Promise<Response>((r) => pending.push(r));
    mount();
    await waitFor(() => expect(pending).toHaveLength(1));
    handlers[CREATE] = () => json(201, created());
    await fill();
    await userEvent.click(submit()); // the create refreshes the list: a second request
    await waitFor(() => expect(pending).toHaveLength(2));
    await act(async () => pending[1](json(200, { items: [tok({ name: "Newer" })] })));
    await act(async () => pending[0](json(200, { items: [tok({ name: "Older" })] })));
    expect(await within(tokenList()).findByText("Newer")).toBeTruthy();
    expect(screen.queryByText("Older")).toBeNull();
  });

  it("shows name, last four, plain-language scopes, dates and status, never a token", async () => {
    handlers[LIST] = () =>
      json(200, {
        items: [
          tok({ id: 2, name: "Digest", scopes: ["suggestions:write", "export:read"], last_used_at: "2026-11-25T10:00:00+00:00" }),
          tok({ id: 1 }),
        ],
      });
    await open();
    const rows = within(await screen.findByRole("list", { name: "Your tokens" })).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    const first = within(rows[0]);
    expect(first.getByText("Digest")).toBeTruthy();
    expect(first.getByText("…Zq9x")).toBeTruthy();
    expect(first.getByText("Add suggestions to my inbox, Read my export")).toBeTruthy();
    expect(first.getByText(/Created Nov 21, 2026/)).toBeTruthy();
    expect(first.getByText(/Expires Feb 19, 2027/)).toBeTruthy();
    expect(first.getByText(/Last used Nov 25, 2026/)).toBeTruthy();
    expect(first.getByText("Active")).toBeTruthy();
    expect(within(rows[1]).getByText(/Never used/)).toBeTruthy();
    expect(within(rows[1]).getByText("Add suggestions to my inbox")).toBeTruthy();
    expect(document.body.innerHTML).not.toContain("tlk_");
  });

  it("offers Revoke only on active rows", async () => {
    handlers[LIST] = () =>
      json(200, {
        items: [
          tok({ id: 3, name: "Live" }),
          tok({ id: 2, name: "Old", status: "expired" }),
          tok({ id: 1, name: "Gone", status: "revoked", revoked_at: "2026-11-22T00:00:00+00:00" }),
        ],
      });
    await open();
    await screen.findByText("Live");
    expect(screen.getAllByRole("button", { name: /^Revoke token/ }).map((b) => b.getAttribute("aria-label"))).toEqual(["Revoke token, Live"]);
    expect(within(tokenList()).getByText("Expired")).toBeTruthy();
    expect(within(tokenList()).getByText(/Expired Feb 19, 2027/)).toBeTruthy();
    expect(within(tokenList()).getByText("Revoked")).toBeTruthy();
  });
});

describe("row date line", () => {
  const line = (name: string) => within(tokenList()).getByText(name).closest("li")!.textContent!;
  it("says Revoked with revoked_at on a revoked row, never Expires", async () => {
    handlers[LIST] = () =>
      json(200, { items: [tok({ name: "Gone", status: "revoked", revoked_at: "2026-11-22T10:00:00+00:00" })] });
    await open();
    await screen.findByText("Gone");
    expect(line("Gone")).toContain("Revoked Nov 22, 2026");
    expect(line("Gone")).not.toContain("Expires");
    expect(line("Gone")).not.toContain("Feb 19, 2027");
  });

  it("a revoked row past its expiry still says Revoked, not Expired", async () => {
    handlers[LIST] = () =>
      json(200, {
        items: [tok({ name: "Gone", status: "revoked", revoked_at: "2026-11-22T10:00:00+00:00", expires_at: "2026-01-10T10:00:00+00:00" })],
      });
    await open();
    await screen.findByText("Gone");
    expect(line("Gone")).toContain("Revoked Nov 22, 2026");
    expect(line("Gone")).not.toContain("Expired ");
    expect(line("Gone")).not.toContain("Jan 10, 2026");
  });

  it("says Expired with expires_at on an expired row, no Revoked line", async () => {
    handlers[LIST] = () => json(200, { items: [tok({ name: "Old", status: "expired" })] });
    await open();
    await screen.findByText("Old");
    expect(line("Old")).toContain("Expired Feb 19, 2027");
    expect(line("Old")).not.toContain("Revoked ");
  });

  it("says Expires on an active row", async () => {
    handlers[LIST] = () => json(200, { items: [tok({ name: "Live" })] });
    await open();
    await screen.findByText("Live");
    expect(line("Live")).toContain("Expires Feb 19, 2027");
    expect(line("Live")).not.toContain("Revoked ");
  });
});

describe("create", () => {
  it("sends exactly name, scopes, expires_in_days (a number) and password, shows the token and refreshes the list", async () => {
    await open();
    handlers[CREATE] = () => json(201, created());
    await fill({ name: "  Apps Script  ", scopes: ["suggestions:write", "export:read"], days: "365" });
    handlers[LIST] = () => json(200, { items: [tok()] });
    await userEvent.click(submit());
    expect(await screen.findByRole("heading", { name: "New token, shown once" })).toBeTruthy();
    expect(bodyOf(CREATE)).toEqual({
      name: "Apps Script",
      scopes: ["suggestions:write", "export:read"],
      expires_in_days: 365,
      password: "Secret1!",
    });
    expect(Object.keys(bodyOf(CREATE)).sort()).toEqual(["expires_in_days", "name", "password", "scopes"]);
    expect(tokenField()!.value).toBe(SECRET);
    await waitFor(() => expect(calls(LIST)).toHaveLength(2));
    expect(await within(tokenList()).findByText("…Zq9x")).toBeTruthy();
  });

  it("ignores a second submit while the first is in flight", async () => {
    await open();
    let release!: (r: Response) => void;
    handlers[CREATE] = () => new Promise<Response>((r) => (release = r));
    await fill();
    fireEvent.submit(submit().closest("form")!);
    fireEvent.submit(submit().closest("form")!);
    expect(submit().textContent).toBe("Creating…");
    await act(async () => release(json(201, created())));
    expect(calls(CREATE)).toHaveLength(1);
  });

  it("hides the create form while the show-once panel is open", async () => {
    await open();
    await make();
    expect(tokenField()!.value).toBe(SECRET);
    expect(screen.queryByLabelText("Name")).toBeNull();
    expect(screen.queryByRole("checkbox", { name: "Read my export" })).toBeNull();
    expect(screen.queryByRole("checkbox", { name: "Add suggestions to my inbox" })).toBeNull();
    expect(screen.queryByLabelText("Expires in")).toBeNull();
    expect(screen.queryByLabelText("Your password")).toBeNull();
    expect(screen.queryByRole("button", { name: /Create token|Creating/ })).toBeNull();
  });

  it("brings the form back empty after Done, with focus on the heading", async () => {
    await open();
    await fill({ scopes: ["suggestions:write", "export:read"], days: "365" });
    handlers[CREATE] = () => json(201, created());
    await userEvent.click(submit());
    await screen.findByRole("heading", { name: "New token, shown once" });
    await userEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(nameBox().value).toBe("");
    expect(passwordBox().value).toBe("");
    expect(suggestionsBox().checked).toBe(false);
    expect(exportBox().checked).toBe(false);
    expect(expiry().value).toBe("90");
    expect(tokenField()).toBeNull();
    expect(document.body.innerHTML).not.toContain(SECRET);
    expect(document.activeElement).toBe(sectionHeading());
  });
});

describe("show-once panel", () => {
  it("shows the token and the warning, and moves focus to Copy token", async () => {
    await open();
    await make();
    expect(tokenField()!.readOnly).toBe(true);
    expect(tokenField()!.value).toBe(SECRET);
    expect(screen.getByText("You won't be able to see this again.")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Copy token" }));
    const live = document.querySelector("[aria-live='polite']")!;
    expect(live.textContent).toMatch(/created/i);
    expect(live.textContent).toMatch(/shown once/i);
    expect(live.textContent).not.toMatch(/below the form/i);
    expect(live.textContent).not.toContain("tlk_");
    expect(live.textContent).not.toContain(SECRET);
  });

  it("selects the whole token when the field is focused", async () => {
    await open();
    await make();
    const field = tokenField()!;
    fireEvent.focus(field);
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, SECRET.length]);
  });

  it("Done removes the token from the DOM, storage, the URL and every later request", async () => {
    await open();
    await make();
    const before = vi.mocked(globalThis.fetch).mock.calls.length;
    await userEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(tokenField()).toBeNull();
    expect(document.activeElement).toBe(sectionHeading());
    expect(screen.queryByRole("heading", { name: "New token, shown once" })).toBeNull();
    expect(document.body.innerHTML).not.toContain(SECRET);
    expect(JSON.stringify({ ...localStorage })).not.toContain(SECRET);
    expect(JSON.stringify({ ...sessionStorage })).not.toContain(SECRET);
    expect(window.location.href).not.toContain(SECRET);
    // A refresh after Done sends nothing that carries the token.
    handlers["POST /api/v1/logout"] = () => json(204);
    await userEvent.click(screen.getByRole("button", { name: "Log out" }));
    await waitFor(() => expect(calls("POST /api/v1/logout")).toHaveLength(1));
    expect(JSON.stringify(vi.mocked(globalThis.fetch).mock.calls.slice(before))).not.toContain(SECRET);
  });

  it("copies the token and says so", async () => {
    await open();
    await make();
    await userEvent.click(screen.getByRole("button", { name: "Copy token" }));
    expect(writeText).toHaveBeenCalledWith(SECRET);
    expect(await screen.findByText("Token copied.")).toBeTruthy();
    expect(screen.queryByText(COPY_FAILED)).toBeNull();
  });

  it("falls back to selecting the field when the clipboard write is refused", async () => {
    writeText.mockRejectedValue(new Error("denied"));
    await open();
    await make();
    // What a screen reader would announce on arrival: the description at the moment focus lands.
    let describedWhenFocused: string | null = null;
    const onFocusIn = (e: Event) => {
      if (e.target === tokenField()) describedWhenFocused = describedBy(e.target as HTMLElement);
    };
    document.addEventListener("focusin", onFocusIn);
    await userEvent.click(screen.getByRole("button", { name: "Copy token" }));
    expect(await screen.findByText(COPY_FAILED)).toBeTruthy();
    document.removeEventListener("focusin", onFocusIn);
    expect(describedWhenFocused).toContain(COPY_FAILED);
    const field = tokenField()!;
    expect(document.activeElement).toBe(field);
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, SECRET.length]);
    expect(describedBy(field)).toContain(COPY_FAILED);
  });

  it("falls back the same way when there is no clipboard", async () => {
    setClipboard(undefined);
    await open();
    await make();
    await userEvent.click(screen.getByRole("button", { name: "Copy token" }));
    expect(await screen.findByText(COPY_FAILED)).toBeTruthy();
    expect(document.activeElement).toBe(tokenField());
    expect(describedBy(tokenField()!)).toContain(COPY_FAILED);
  });
});

describe("revoke", () => {
  const oneRow = () => {
    handlers[LIST] = () => json(200, { items: [tok({ id: 7, name: "Digest" })] });
  };
  const askRevoke = async () => {
    await open();
    await userEvent.click(await screen.findByRole("button", { name: "Revoke token, Digest" }));
  };

  it("says a revoked token stops working for new requests, not for requests in progress", async () => {
    handlers[LIST] = () => json(200, { items: [tok({ id: 7, name: "Digest", last4: "ab12" })] });
    await askRevoke();
    expect(
      within(dialog()).getByText(
        "The token Digest (…ab12) stops working for new requests right away. A request already in progress may still finish. This cannot be undone.",
      ),
    ).toBeTruthy();
  });

  it("asks first, names the token, and sends DELETE only after confirming", async () => {
    oneRow();
    handlers[revokePath(7)] = () => json(204);
    await askRevoke();
    expect(calls(revokePath(7))).toHaveLength(0);
    const d = within(dialog());
    expect(d.getByRole("heading", { name: "Revoke this token?" })).toBeTruthy();
    expect(d.getByText(/Digest/)).toBeTruthy();
    handlers[LIST] = () => json(200, { items: [tok({ id: 7, name: "Digest", status: "revoked" })] });
    await userEvent.click(d.getByRole("button", { name: "Revoke token" }));
    expect(await screen.findByText("Token revoked.")).toBeTruthy();
    expect(calls(revokePath(7))).toHaveLength(1);
    await waitFor(() => expect(calls(LIST)).toHaveLength(2));
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Revoke token/ })).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(sectionHeading()));
  });

  // The refresh after a confirmed revoke is held open, so the old Revoke button stays on screen meanwhile.
  const revokeWithSlowRefresh = async () => {
    oneRow();
    handlers[revokePath(7)] = () => json(204);
    await askRevoke();
    let release!: (r: Response) => void;
    handlers[LIST] = () => new Promise<Response>((r) => (release = r));
    const seen: string[] = [];
    const onFocusIn = (e: Event) => seen.push((e.target as HTMLElement).getAttribute("aria-label") ?? (e.target as HTMLElement).textContent ?? "");
    document.addEventListener("focusin", onFocusIn);
    stopFocusLog = () => document.removeEventListener("focusin", onFocusIn);
    await userEvent.click(within(dialog()).getByRole("button", { name: "Revoke token" }));
    await waitFor(() => expect(calls(LIST)).toHaveLength(2));
    await waitFor(() => expect(screen.queryByText("Revoke this token?")).toBeNull());
    const finish = async () => {
      await act(async () => release(json(200, { items: [tok({ id: 7, name: "Digest", status: "revoked" })] })));
      stopFocusLog();
    };
    return { seen, finish };
  };

  it("after a confirmed revoke focus goes to the heading and never back to the stale Revoke button", async () => {
    const { seen, finish } = await revokeWithSlowRefresh();
    await finish();
    await waitFor(() => expect(document.activeElement).toBe(sectionHeading()));
    expect(seen).not.toContain("Revoke token, Digest");
    expect(seen.at(-1)).toBe("Access tokens");
  });

  it("a slow refresh does not steal focus from an element outside the section", async () => {
    const { finish } = await revokeWithSlowRefresh();
    const other = screen.getByRole("button", { name: "Log out" });
    other.focus();
    await finish();
    expect(document.activeElement).toBe(other);
  });

  it("does nothing on Cancel", async () => {
    oneRow();
    await askRevoke();
    await userEvent.click(within(dialog()).getByRole("button", { name: "Cancel" }));
    expect(calls(revokePath(7))).toHaveLength(0);
    expect(calls(LIST)).toHaveLength(1);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Revoke token, Digest" })));
  });

  it("treats a 404 as already gone and refreshes", async () => {
    oneRow();
    handlers[revokePath(7)] = () => json(404, { detail: "Token not found." });
    await askRevoke();
    handlers[LIST] = () => json(200, { items: [] });
    await userEvent.click(within(dialog()).getByRole("button", { name: "Revoke token" }));
    expect(await screen.findByText("No tokens yet.")).toBeTruthy();
    expect(calls(LIST)).toHaveLength(2);
  });

  it("keeps the dialog open and toasts the message on a failure", async () => {
    oneRow();
    handlers[revokePath(7)] = () => json(429, { detail: "slow down" }, { "Retry-After": "120" });
    await askRevoke();
    await userEvent.click(within(dialog()).getByRole("button", { name: "Revoke token" }));
    expect(await screen.findByText("Too many attempts. Try again in about 2 minutes.")).toBeTruthy();
    expect(dialog().hasAttribute("open")).toBe(true);
  });
});

describe("create errors", () => {
  it("shows the limit detail in a banner and creates nothing", async () => {
    await open();
    const detail = "You already have 5 active tokens. Revoke one first.";
    handlers[CREATE] = () => json(409, { detail });
    await fill();
    await userEvent.click(submit());
    expect((await banner()).textContent).toContain(detail);
    expect(tokenField()).toBeNull();
    expect(screen.queryByRole("heading", { name: "New token, shown once" })).toBeNull();
    expect(passwordBox().value).toBe("");
  });

  it("puts a wrong password on the field, clears it and refocuses it, with no banner", async () => {
    await open();
    handlers[CREATE] = () => json(403, { detail: "Incorrect password." });
    await fill();
    await userEvent.click(submit());
    expect(await screen.findByText("Incorrect password.")).toBeTruthy();
    expect(banners()).toHaveLength(0);
    expect(passwordBox().value).toBe("");
    await waitFor(() => expect(document.activeElement).toBe(passwordBox()));
    expect(nameBox().value).toBe("Apps Script"); // the rest of the form is kept
  });

  it("treats any other 403 as the blocked-request banner", async () => {
    await open();
    handlers[CREATE] = () => json(403, { detail: "Forbidden" });
    await fill();
    await userEvent.click(submit());
    expect((await banner()).textContent).toContain("This request was blocked");
    expect(screen.queryByText("Incorrect password.")).toBeNull();
  });

  it("shows the rate-limit text for a 429 with Retry-After", async () => {
    await open();
    handlers[CREATE] = () => json(429, { detail: "Too many" }, { "Retry-After": "600" });
    await fill();
    await userEvent.click(submit());
    expect((await banner()).textContent).toContain("Too many attempts. Try again in about 10 minutes.");
    expect(passwordBox().value).toBe("");
  });

  it("puts 422 field errors on their fields", async () => {
    await open();
    handlers[CREATE] = () =>
      json(422, {
        detail: [
          { loc: ["body", "name"], msg: "Value error, Name is not valid." },
          { loc: ["body", "scopes"], msg: "List should have at least 1 item." },
          { loc: ["body", "expires_in_days"], msg: "Input should be 30, 90 or 365." },
          { loc: ["body", "password"], msg: "Field required" },
        ],
      });
    await fill();
    await userEvent.click(submit());
    expect(await screen.findByText("Name is not valid.")).toBeTruthy();
    expect(screen.getByText("List should have at least 1 item.")).toBeTruthy();
    expect(screen.getByText("Input should be 30, 90 or 365.")).toBeTruthy();
    expect(screen.getByText("Field required")).toBeTruthy();
    expect(banners()).toHaveLength(0);
    expect(passwordBox().value).toBe("");
  });

  it("falls back to a banner for an unrecognised failure", async () => {
    await open();
    handlers[CREATE] = () => json(503, { detail: "x" });
    await fill();
    await userEvent.click(submit());
    expect((await banner()).textContent).toContain("Talaan isn't responding");
  });
});

describe("validation", () => {
  it("rejects an empty name without a request", async () => {
    await open();
    await userEvent.click(suggestionsBox());
    await userEvent.type(passwordBox(), "Secret1!");
    await userEvent.click(submit());
    expect(await screen.findByText("Enter a name.")).toBeTruthy();
    expect(calls(CREATE)).toHaveLength(0);
    expect(document.activeElement).toBe(nameBox());
  });

  it("rejects a blank (spaces only) name", async () => {
    await open();
    await userEvent.type(nameBox(), "   ");
    await userEvent.click(suggestionsBox());
    await userEvent.type(passwordBox(), "Secret1!");
    await userEvent.click(submit());
    expect(await screen.findByText("Enter a name.")).toBeTruthy();
    expect(calls(CREATE)).toHaveLength(0);
  });

  it("rejects a name over 100 characters without a request", async () => {
    await open();
    fireEvent.change(nameBox(), { target: { value: "x".repeat(101) } });
    await userEvent.click(suggestionsBox());
    await userEvent.type(passwordBox(), "Secret1!");
    await userEvent.click(submit());
    expect(await screen.findByText("Name must be 100 characters or fewer.")).toBeTruthy();
    expect(calls(CREATE)).toHaveLength(0);
  });

  it("rejects no ticked scope without a request", async () => {
    await open();
    await userEvent.type(nameBox(), "Apps Script");
    await userEvent.type(passwordBox(), "Secret1!");
    await userEvent.click(submit());
    expect(await screen.findByText("Choose at least one thing the token can do.")).toBeTruthy();
    expect(calls(CREATE)).toHaveLength(0);
    expect(document.activeElement).toBe(suggestionsBox());
  });

  it("rejects an empty password without a request", async () => {
    await open();
    await userEvent.type(nameBox(), "Apps Script");
    await userEvent.click(suggestionsBox());
    await userEvent.click(submit());
    expect(await screen.findByText("Enter your password.")).toBeTruthy();
    expect(calls(CREATE)).toHaveLength(0);
  });

  it("groups the scopes under the legend 'What it can do'", async () => {
    await open();
    const group = screen.getByRole("group", { name: "What it can do" });
    expect(within(group).getAllByRole("checkbox")).toHaveLength(2);
  });
});
