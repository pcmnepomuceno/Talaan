// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AccountScreen } from "../src/app/(app)/account/account-screen";
import { ToastProvider } from "../src/components/toast";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/account" }));

const user = { id: 1, email: "ana@example.ph", account_name: "Ana Cruz", is_admin: false };
const url = (format: string, activeOnly = false, salary = true, contacts = true) =>
  `/api/v1/export?format=${format}&active_only=${activeOnly}&include_salary=${salary}&include_contacts=${contacts}`;
const MD = "# Talaan export\n\n- Company: \"Acme\"\n";
// Odd spacing, a \u escape, a trailing .0 and a trailing newline: any parse + stringify would differ.
const JSON_TEXT = '{ "schema_version" : 1,\n\n  "note":"Salamat po, ñ \\u00f1 🎉",  "salary": 1.0 }\n';

const md = () => new Response(MD, { headers: { "Content-Type": "text/markdown; charset=utf-8" } });
const backup = () => new Response(JSON_TEXT, { headers: { "Content-Type": "application/json" } });

let reply: () => Response | Promise<Response>;
let blobs: { parts: unknown[]; type?: string }[];
let anchors: { download: string; href: string }[];
const writeText = vi.fn<(text: string) => Promise<void>>();
const exportCalls = () => vi.mocked(globalThis.fetch).mock.calls.filter(([p]) => String(p).startsWith("/api/v1/export"));
const setClipboard = (value: unknown) => Object.defineProperty(navigator, "clipboard", { value, configurable: true });

beforeEach(() => {
  blobs = [];
  anchors = [];
  writeText.mockReset().mockResolvedValue(undefined);
  setClipboard({ writeText });
  reply = () => (String(vi.mocked(globalThis.fetch).mock.lastCall![0]).includes("format=json") ? backup() : md());
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) =>
    String(input) === "/api/v1/me"
      ? new Response(JSON.stringify(user), { status: 200 })
      : String(input) === "/api/v1/tokens"
        ? new Response(JSON.stringify({ items: [] }), { status: 200 })
        : reply(),
  );
  vi.stubGlobal(
    "Blob",
    class {
      constructor(parts: unknown[], opts?: { type?: string }) {
        blobs.push({ parts, type: opts?.type });
      }
    },
  );
  URL.createObjectURL = vi.fn(() => "blob:talaan-export");
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    anchors.push({ download: this.download, href: this.href });
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const open = () =>
  render(
    <ToastProvider>
      <AccountScreen />
    </ToastProvider>,
  );
const copy = () => screen.getByRole("button", { name: /Copy for AI chat|Copying/ });
const download = () => screen.getByRole("button", { name: /Download JSON backup|Preparing/ });
const box = (name: string) => screen.getByRole("checkbox", { name }) as HTMLInputElement;
const fallback = () => screen.queryByRole("textbox", { name: "Your export" }) as HTMLTextAreaElement | null;
const HELP = "Couldn't copy automatically. Select all and copy it yourself.";
const checkAll = () => ["Active applications only", "Leave out salary", "Leave out contact emails"].forEach((n) => fireEvent.click(box(n)));

describe("export section", () => {
  it("sits above Delete account with the intro and 44px checkbox rows", () => {
    open();
    const heading = screen.getByRole("heading", { name: "Export my data" });
    const danger = screen.getByRole("heading", { name: "Delete account" });
    expect(heading.compareDocumentPosition(danger) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(
      screen.getByText(
        "Copy a summary to paste into Claude or another AI chat, or download a full backup. Talaan doesn't send it anywhere; you paste it yourself.",
      ),
    ).toBeTruthy();
    for (const n of ["Active applications only", "Leave out salary", "Leave out contact emails"]) {
      expect(box(n).checked).toBe(false);
      expect(box(n).closest("label")!.className).toContain("min-h-11");
    }
  });

  it("each button POSTs the default options with no body", async () => {
    open();
    fireEvent.click(copy());
    await screen.findByText("Copied. Paste it into your chat.");
    fireEvent.click(download());
    await waitFor(() => expect(anchors).toHaveLength(1));
    expect(exportCalls().map(([p, i]) => [p, i?.method, i?.body])).toEqual([
      [url("markdown"), "POST", undefined],
      [url("json"), "POST", undefined],
    ]);
  });

  it("each button POSTs the checked options", async () => {
    open();
    checkAll();
    fireEvent.click(copy());
    await screen.findByText("Copied. Paste it into your chat.");
    fireEvent.click(download());
    await waitFor(() => expect(anchors).toHaveLength(1));
    expect(exportCalls().map(([p]) => p)).toEqual([url("markdown", true, false, false), url("json", true, false, false)]);
  });

  it("one action at a time, with busy labels and the checkboxes locked", async () => {
    let resolve!: (r: Response) => void;
    reply = () => new Promise<Response>((r) => (resolve = r));
    open();
    fireEvent.click(copy());
    expect(copy().textContent).toBe("Copying…");
    expect(download().getAttribute("aria-disabled")).toBe("true");
    expect(box("Leave out salary").closest("fieldset")!.disabled).toBe(true);
    fireEvent.click(download());
    fireEvent.click(copy());
    expect(exportCalls()).toHaveLength(1);
    await act(async () => resolve(md()));
    reply = () => new Promise<Response>((r) => (resolve = r));
    fireEvent.click(download());
    expect(download().textContent).toBe("Preparing…");
    await act(async () => resolve(backup()));
  });

  it("links to restore", () => {
    open();
    expect(screen.getByRole("link", { name: "Restore from a backup" }).getAttribute("href")).toBe("/restore");
  });

  it.each([
    [3_670_016, false],
    [3_670_017, true],
  ])("a downloaded backup of %i bytes: too large to restore is %s", async (size, warned) => {
    reply = () => new Response("x".repeat(size), { headers: { "Content-Type": "application/json" } });
    open();
    fireEvent.click(download());
    await waitFor(() => expect(anchors).toHaveLength(1));
    await waitFor(() => expect(download().textContent).toBe("Download JSON backup"));
    expect(screen.queryByText(/too large to restore here/) !== null).toBe(warned);
  });

  it("copy success writes the server text and toasts, with no fallback", async () => {
    open();
    fireEvent.click(copy());
    expect(await screen.findByText("Copied. Paste it into your chat.")).toBeTruthy();
    expect(writeText).toHaveBeenCalledWith(MD);
    expect(fallback()).toBeNull();
  });

  it.each([
    ["writeText rejects", () => writeText.mockRejectedValue(new Error("denied"))],
    ["navigator.clipboard is undefined", () => setClipboard(undefined)],
  ])("%s: shows the text, focused and selected", async (_, arrange) => {
    arrange();
    open();
    fireEvent.click(copy());
    const area = (await screen.findByRole("textbox", { name: "Your export" })) as HTMLTextAreaElement;
    expect(area.value).toBe(MD);
    expect(area.readOnly).toBe(true);
    expect(screen.getByText(HELP)).toBeTruthy();
    // findByRole resolves on the DOM insertion, which can be before React flushes the focusing effect
    await waitFor(() => {
      expect(document.activeElement).toBe(area);
      expect([area.selectionStart, area.selectionEnd]).toEqual([0, MD.length]);
    });
    area.setSelectionRange(0, 0);
    fireEvent.click(screen.getByRole("button", { name: "Select all" }));
    expect([area.selectionStart, area.selectionEnd]).toEqual([0, MD.length]);
    expect(screen.queryByText("Copied. Paste it into your chat.")).toBeNull();
  });

  it("the fallback is cleared when a checkbox changes and when a new export starts", async () => {
    setClipboard(undefined);
    open();
    fireEvent.click(copy());
    await waitFor(() => expect(fallback()).not.toBeNull());
    fireEvent.click(box("Leave out salary"));
    expect(fallback()).toBeNull();
    fireEvent.click(copy());
    await waitFor(() => expect(fallback()).not.toBeNull());
    reply = backup;
    fireEvent.click(download());
    expect(fallback()).toBeNull();
    await waitFor(() => expect(anchors).toHaveLength(1));
  });

  it.each([
    [429, "Too many attempts. Try again later.", { "Retry-After": "600" }, "Too many attempts. Try again in about 10 minutes."],
    [500, "boom", {}, "Talaan isn't responding right now. Try again in a moment."],
    [409, "Too many records to export. Email me and I'll send you a full copy.", {}, "Too many records to export. Email me and I'll send you a full copy."],
    [422, "bad", {}, "Couldn't export your data. Try again."],
  ])("%i shows its message, and the next export clears it", async (status, detail, headers, message) => {
    reply = () => new Response(JSON.stringify({ detail }), { status, headers: headers as Record<string, string> });
    open();
    for (const button of [copy, download]) {
      fireEvent.click(button());
      expect(await screen.findByText(message)).toBeTruthy();
    }
    expect(writeText).not.toHaveBeenCalled();
    expect(anchors).toHaveLength(0);
    reply = md;
    fireEvent.click(copy());
    expect(screen.queryByText(message)).toBeNull();
    await screen.findByText("Copied. Paste it into your chat.");
  });

  it("a 200 of the wrong type (proxy page) is not saved or copied", async () => {
    reply = () => new Response("<html>proxy</html>", { headers: { "Content-Type": "text/html" } });
    open();
    for (const button of [download, copy]) {
      fireEvent.click(button());
      expect(await screen.findByText("Talaan isn't responding right now. Try again in a moment.")).toBeTruthy();
    }
    expect(anchors).toHaveLength(0);
    expect(URL.createObjectURL).not.toHaveBeenCalled();
    expect(writeText).not.toHaveBeenCalled();
    expect(fallback()).toBeNull();
  });

  it("a failure that is not an API error shows the export message", async () => {
    URL.createObjectURL = vi.fn(() => {
      throw new Error("no object URLs");
    });
    open();
    fireEvent.click(download());
    expect(await screen.findByText("Couldn't export your data. Try again.")).toBeTruthy();
  });

  it("selecting also sets the range explicitly (iOS Safari ignores select() on a read-only box)", async () => {
    setClipboard(undefined);
    const range = vi.spyOn(HTMLTextAreaElement.prototype, "setSelectionRange");
    open();
    fireEvent.click(copy());
    await screen.findByRole("textbox", { name: "Your export" });
    await waitFor(() => expect(range).toHaveBeenCalledWith(0, MD.length));
    range.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Select all" }));
    expect(range).toHaveBeenCalledWith(0, MD.length);
  });

  it.each([
    ["2026-12-02T15:59:59Z", "talaan-export-2026-12-02.json"],
    ["2026-12-02T16:00:00Z", "talaan-export-2026-12-03.json"],
  ])("download at %s saves exactly the server text as %s", async (now, name) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(now));
    reply = backup;
    open();
    fireEvent.click(download());
    await waitFor(() => expect(anchors).toEqual([{ download: name, href: "blob:talaan-export" }]));
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    expect(blobs).toEqual([{ parts: [JSON_TEXT], type: "application/json" }]);
    expect(document.querySelector("a[download]")).toBeNull();
  });
});

// Safari allows a clipboard write only inside the click, so copy hands clipboard.write a pending blob.
describe("copy with ClipboardItem", () => {
  class FakeItem {
    constructor(public items: Record<string, Promise<Blob>>) {}
  }
  type Write = (data: FakeItem[]) => Promise<void>;
  const consume = async ([item]: FakeItem[]) => {
    await item.items["text/plain"];
  };
  const install = (write: Write) => {
    vi.stubGlobal("ClipboardItem", FakeItem);
    setClipboard({ write, writeText });
  };
  const COPIED = "Copied. Paste it into your chat.";

  it("starts clipboard.write in the click, before the export resolves, and writes the markdown", async () => {
    const write = vi.fn<Write>(consume);
    install(write);
    let resolve!: (r: Response) => void;
    reply = () => new Promise<Response>((r) => (resolve = r));
    open();
    fireEvent.click(copy());
    expect(write).toHaveBeenCalledTimes(1);
    const [items] = write.mock.calls[0];
    expect(items).toHaveLength(1);
    expect(items[0]).toBeInstanceOf(FakeItem);
    await act(async () => resolve(md()));
    await items[0].items["text/plain"];
    expect(blobs).toEqual([{ parts: [MD], type: "text/plain" }]);
    expect(await screen.findByText(COPIED)).toBeTruthy();
    expect(writeText).not.toHaveBeenCalled();
    expect(fallback()).toBeNull();
  });

  it.each([
    [429, "Too many attempts. Try again later.", { "Retry-After": "600" }, "Too many attempts. Try again in about 10 minutes."],
    [500, "boom", {}, "Talaan isn't responding right now. Try again in a moment."],
    [409, "Too many records to export. Email me and I'll send you a full copy.", {}, "Too many records to export. Email me and I'll send you a full copy."],
  ])("%i shows its message, no fallback, no toast", async (status, detail, headers, message) => {
    install(vi.fn<Write>(consume));
    reply = () => new Response(JSON.stringify({ detail }), { status, headers: headers as Record<string, string> });
    open();
    fireEvent.click(copy());
    expect(await screen.findByText(message)).toBeTruthy();
    expect(fallback()).toBeNull();
    expect(screen.queryByText(COPIED)).toBeNull();
  });

  it("a refused write after a good export shows the fallback without a second request", async () => {
    install(
      vi.fn<Write>(async ([item]) => {
        await item.items["text/plain"];
        throw new DOMException("denied", "NotAllowedError");
      }),
    );
    open();
    fireEvent.click(copy());
    const area = await screen.findByRole("textbox", { name: "Your export" });
    expect((area as HTMLTextAreaElement).value).toBe(MD);
    expect(exportCalls()).toHaveLength(1);
    expect(screen.queryByText(COPIED)).toBeNull();
    // The toast region also has role="alert", so check the Banner by its text.
    expect(screen.queryByText("Couldn't export your data. Try again.")).toBeNull();
    expect(screen.queryByText("Talaan isn't responding right now. Try again in a moment.")).toBeNull();
  });

  it.each([
    ["ClipboardItem missing", false, { write: vi.fn<Write>(consume), writeText }],
    ["clipboard.write missing", true, { writeText }],
  ])("%s: falls back to writeText", async (_, hasItem, clipboard) => {
    if (hasItem) vi.stubGlobal("ClipboardItem", FakeItem);
    setClipboard(clipboard);
    open();
    fireEvent.click(copy());
    expect(await screen.findByText(COPIED)).toBeTruthy();
    expect(writeText).toHaveBeenCalledWith(MD);
    if ("write" in clipboard) expect(clipboard.write).not.toHaveBeenCalled();
  });

  it("neither write nor writeText: shows the fallback", async () => {
    vi.stubGlobal("ClipboardItem", FakeItem);
    setClipboard({});
    open();
    fireEvent.click(copy());
    const area = await screen.findByRole("textbox", { name: "Your export" });
    expect((area as HTMLTextAreaElement).value).toBe(MD);
  });
});
