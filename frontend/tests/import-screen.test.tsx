// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ImportScreen } from "../src/app/(app)/import/import-screen";
import { ToastProvider } from "../src/components/toast";
import { IMPORT_PROMPT } from "../src/lib/import-prompt";
import { cacheVersion } from "../src/lib/cache";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/import" }));

const HEADER = "company,job_name,status,mode_of_work,job_url,date_applied,remarks";
const A = 'Acme Test Co,Engineer,applied,remote,https://jobs.example.test/1,2026-06-10,"Source: LinkedIn, easy apply"';
const B = "Beta Test Co,Designer,saved,,https://jobs.example.test/2,,";
const SENTINEL = "ZqxSentinel";
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

type Handler = (body: { items: Record<string, unknown>[] }) => Response;
let preview: Handler;
let commit: Handler;
const sent = (path: string) =>
  vi
    .mocked(globalThis.fetch)
    .mock.calls.filter(([p]) => p === path)
    .map(([, init]) => JSON.parse(String(init?.body)) as { items: Record<string, unknown>[] });

const flags = (items: unknown[], over: Record<number, object> = {}) => ({
  results: items.map((_, index) => ({ index, tracked: false, repeat_of: null, errors: [], ...over[index] })),
});

beforeEach(() => {
  vi.stubGlobal("location", { pathname: "/import", search: "", replace: vi.fn() });
  preview = (b) => json(200, flags(b.items));
  commit = (b) =>
    json(200, { results: b.items.map((_, index) => ({ index, status: "created", id: index + 1 })), created: b.items.length });
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const body = JSON.parse(String(init?.body ?? "{}"));
    if (input === "/api/v1/import/preview") return preview(body);
    if (input === "/api/v1/import") return commit(body);
    throw new Error(`unexpected fetch ${String(input)}`);
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
});

const open = () =>
  render(
    <ToastProvider>
      <ImportScreen />
    </ToastProvider>,
  );
const paste = (...rows: string[]) =>
  fireEvent.change(screen.getByLabelText("Pasted CSV"), { target: { value: [HEADER, ...rows].join("\n") } });
const toPreview = async (...rows: string[]) => {
  open();
  paste(...rows);
  await userEvent.click(screen.getByRole("button", { name: "Preview" }));
  await screen.findByText(/rows? ticked/);
};
const tick = (n: number) => screen.getByRole("checkbox", { name: `Import row ${n}` }) as HTMLInputElement;
const importButton = () => screen.getByRole("button", { name: /^Import \d+ applications?$/ }) as HTMLButtonElement;

describe("paste", () => {
  it("has a labelled textarea, Copy prompt and Preview (disabled while empty)", () => {
    open();
    expect(screen.getByRole("heading", { name: "Import applications" })).toBeTruthy();
    expect((screen.getByRole("button", { name: "Preview" }) as HTMLButtonElement).disabled).toBe(true);
    paste(A);
    expect((screen.getByRole("button", { name: "Preview" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("Copy prompt writes IMPORT_PROMPT", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    open();
    await userEvent.click(screen.getByRole("button", { name: "Copy prompt" }));
    expect(writeText).toHaveBeenCalledWith(IMPORT_PROMPT);
    expect(await screen.findByText("Prompt copied.")).toBeTruthy();
  });

  it("shows the prompt to select when the clipboard is refused", async () => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: vi.fn().mockRejectedValue(new Error("no")) }, configurable: true });
    open();
    await userEvent.click(screen.getByRole("button", { name: "Copy prompt" }));
    expect(((await screen.findByLabelText("Prompt")) as HTMLTextAreaElement).value).toBe(IMPORT_PROMPT);
  });

  it("shows a paste-level error and sends nothing", async () => {
    open();
    fireEvent.change(screen.getByLabelText("Pasted CSV"), { target: { value: "job_name,status\nEngineer,applied" } });
    await userEvent.click(screen.getByRole("button", { name: "Preview" }));
    expect(screen.getByText("Map a column to company and one to job name.")).toBeTruthy();
    expect(sent("/api/v1/import/preview")).toEqual([]);
  });

  it("lists ignored columns as plain text", async () => {
    open();
    fireEvent.change(screen.getByLabelText("Pasted CSV"), {
      target: { value: `${HEADER},<b>x</b>\n${A},1` },
    });
    await userEvent.click(screen.getByRole("button", { name: "Preview" }));
    expect(await screen.findByText("Ignored columns: <b>x</b>.")).toBeTruthy();
    expect(document.querySelector("b")).toBeNull();
  });
});

describe("preview", () => {
  it("sends identity fields only and shows each row", async () => {
    await toPreview(A, B);
    expect(sent("/api/v1/import/preview")).toEqual([
      {
        items: [
          { company: "Acme Test Co", job_name: "Engineer", job_url: "https://jobs.example.test/1" },
          { company: "Beta Test Co", job_name: "Designer", job_url: "https://jobs.example.test/2" },
        ],
      },
    ]);
    expect(screen.getByText("2 of 2 rows ticked")).toBeTruthy();
    expect(screen.getByText("Acme Test Co")).toBeTruthy();
    expect(screen.getByText("Mode set to on-site")).toBeTruthy(); // row 2 had no mode
    expect(importButton().disabled).toBe(false);
    expect(importButton().textContent).toBe("Import 2 applications");
  });

  it("starts a tracked row and a repeated row unticked, with chips", async () => {
    preview = (b) => json(200, flags(b.items, { 0: { tracked: true }, 1: { repeat_of: 0 } }));
    await toPreview(A, A, B);
    expect([1, 2, 3].map((n) => tick(n).checked)).toEqual([false, false, true]);
    expect(screen.getByText("Already tracked")).toBeTruthy();
    expect(screen.getByText("Repeated in paste (row 1)")).toBeTruthy();
    expect(screen.getByText("1 of 3 rows ticked")).toBeTruthy();
  });

  it("says that only reloading or closing the tab is guarded", async () => {
    await toPreview(A);
    expect(
      screen.getByText("Reloading or closing the tab asks first. Leaving this screen another way drops the preview."),
    ).toBeTruthy();
  });

  it("ticking a tracked row sends allow_duplicate", async () => {
    preview = (b) => json(200, flags(b.items, { 0: { tracked: true } }));
    await toPreview(A);
    expect(importButton().disabled).toBe(true); // nothing ticked
    await userEvent.click(tick(1));
    await userEvent.click(importButton());
    await screen.findByText(/Created 1 application/);
    expect(sent("/api/v1/import")[0].items[0]).toMatchObject({ allow_duplicate: true });
  });

  it("a row with a missing status needs a fix: unticked, and the import is blocked until it is fixed", async () => {
    await toPreview("Acme Test Co,Engineer,,remote,,2026-06-10,");
    expect(screen.getByText("Needs fix")).toBeTruthy();
    expect(screen.getByText("Status: Choose a status.")).toBeTruthy();
    expect(tick(1).checked).toBe(false);
    await userEvent.click(tick(1)); // ticking is allowed...
    expect(importButton().disabled).toBe(true); // ...but the import is not
    await userEvent.selectOptions(screen.getByLabelText("Status, row 1"), "applied");
    expect(screen.queryByText("Needs fix")).toBeNull();
    expect(importButton().disabled).toBe(false);
  });

  it("clips a long pasted date under the date input", async () => {
    const long = "x".repeat(60);
    await toPreview(`Acme Test Co,Engineer,saved,remote,,${long},`);
    expect(screen.getByText(`Pasted: ${"x".repeat(40)}...`)).toBeTruthy();
    expect(screen.queryByText(new RegExp(long))).toBeNull();
  });

  it("fixing a bad date enables the import", async () => {
    await toPreview("Acme Test Co,Engineer,applied,remote,,10/06/2026,");
    expect(screen.getByText("Date applied: Pick a date: the pasted one could not be read.")).toBeTruthy();
    await userEvent.click(tick(1));
    expect(importButton().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Date applied, row 1"), { target: { value: "2026-06-10" } });
    expect(importButton().disabled).toBe(false);
  });

  it("a pasted date that is not YYYY-MM-DD shows as text and needs a pick, even when saved", async () => {
    await toPreview("Acme Test Co,Engineer,saved,remote,,10/06/2026,");
    expect((screen.getByLabelText("Date applied, row 1") as HTMLInputElement).value).toBe("");
    expect(screen.getByText("Pasted: 10/06/2026")).toBeTruthy();
    expect(screen.getByText("Needs fix")).toBeTruthy();
    await userEvent.click(tick(1));
    expect(importButton().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Date applied, row 1"), { target: { value: "2026-06-10" } });
    expect(screen.queryByText("Needs fix")).toBeNull();
    expect(importButton().disabled).toBe(false);
    await userEvent.click(importButton());
    expect(sent("/api/v1/import")[0].items[0]).toMatchObject({ date_applied: "2026-06-10" });
  });

  it("an unrecognised mode is a fix, not a default", async () => {
    await toPreview("Acme Test Co,Engineer,applied,flexible,,2026-06-10,");
    expect(screen.getByText("Mode: Choose a mode.")).toBeTruthy();
    expect(screen.queryByText("Mode set to on-site")).toBeNull();
  });

  it("Tick all valid rows ticks only rows with no error and no duplicate flag", async () => {
    preview = (b) => json(200, flags(b.items, { 1: { tracked: true } }));
    await toPreview(A, A, B, "Gamma Test Co,Dev,,remote,,,");
    await userEvent.click(tick(1)); // untick a valid one
    await userEvent.click(screen.getByRole("button", { name: "Tick all valid rows" }));
    expect([1, 2, 3, 4].map((n) => tick(n).checked)).toEqual([true, false, true, false]);
    expect(screen.getByText("2 of 4 rows ticked")).toBeTruthy();
  });

  it("shows a server error without leaving the paste", async () => {
    preview = () => json(429, { detail: "Too many attempts. Try again later." });
    open();
    paste(A);
    await userEvent.click(screen.getByRole("button", { name: "Preview" }));
    expect(await screen.findByText("Too many attempts. Try again later.")).toBeTruthy();
    expect(screen.getByLabelText("Pasted CSV")).toBeTruthy();
  });

  it("a 413 on the preview asks to split the paste", async () => {
    preview = () => json(413, { detail: "Request body is too large." });
    open();
    paste(A);
    await userEvent.click(screen.getByRole("button", { name: "Preview" }));
    expect(await screen.findByText(/split the paste/i)).toBeTruthy();
  });

  it("guards leaving while the preview holds data", async () => {
    const add = vi.spyOn(window, "addEventListener");
    await toPreview(A);
    expect(add.mock.calls.some(([t]) => t === "beforeunload")).toBe(true);
  });
});

describe("preview rules", () => {
  it("keeps a server error on an uneditable field after the user edits another field", async () => {
    preview = (b) => json(200, flags(b.items, { 0: { errors: [{ field: "job_url", reason: "Enter a full address starting with http:// or https://" }] } }));
    await toPreview(A);
    expect(screen.getByText("Needs fix")).toBeTruthy();
    await userEvent.selectOptions(screen.getByLabelText("Status, row 1"), "screening");
    expect(screen.getByText("Needs fix")).toBeTruthy();
    expect(screen.getByText(/Job URL: Enter a full address/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Tick all valid rows" }));
    expect(tick(1).checked).toBe(false);
  });

  it("Tick all valid rows only adds ticks: a tracked row ticked on purpose stays ticked", async () => {
    preview = (b) => json(200, flags(b.items, { 0: { tracked: true } }));
    await toPreview(A, B);
    await userEvent.click(tick(1));
    await userEvent.click(screen.getByRole("button", { name: "Tick all valid rows" }));
    expect([tick(1).checked, tick(2).checked]).toEqual([true, true]);
  });

  it("says what the preview sends and what an import stores", () => {
    open();
    expect(
      screen.getByText("Preview sends only company, job title and link to check for duplicates. An import stores only the rows you tick.", { exact: false }),
    ).toBeTruthy();
  });

  it("Back to paste clears the error banner", async () => {
    commit = () => json(409, { detail: "You can have at most 2000 applications. Import fewer rows." });
    await toPreview(A);
    await userEvent.click(importButton());
    await screen.findByText(/at most 2000/);
    await userEvent.click(screen.getByRole("button", { name: "Back to paste" }));
    expect(screen.queryByText(/at most 2000/)).toBeNull();
  });
});

describe("commit", () => {
  it("shows the result with counts, clears caches and offers another paste", async () => {
    commit = () =>
      json(200, {
        results: [
          { index: 0, status: "created", id: 1 },
          { index: 1, status: "skipped", reason: "tracked" },
          { index: 2, status: "skipped", reason: "repeat" },
        ],
        created: 1,
      });
    await toPreview(A, A, B);
    const before = cacheVersion();
    await userEvent.click(importButton());
    expect(await screen.findByText("Created 1 application.")).toBeTruthy();
    expect(screen.getByText("Skipped 1 already tracked and 1 repeated in the paste.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "View applications" }).getAttribute("href")).toBe("/applications");
    expect(cacheVersion()).toBeGreaterThan(before);
    await userEvent.click(screen.getByRole("button", { name: "Paste another" }));
    expect((screen.getByLabelText("Pasted CSV") as HTMLTextAreaElement).value).toBe("");
  });

  it("keeps web storage empty through paste, preview and commit", async () => {
    await toPreview(A);
    await userEvent.click(importButton());
    await screen.findByText(/Created/);
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
    expect(document.cookie).toBe("");
  });

  it("409 shows the server's fixed text and keeps the preview", async () => {
    commit = () => json(409, { detail: "You can have at most 2000 applications. Import fewer rows." });
    await toPreview(A);
    await userEvent.click(importButton());
    expect(await screen.findByText("You can have at most 2000 applications. Import fewer rows.")).toBeTruthy();
    expect(screen.getByText("1 of 1 rows ticked")).toBeTruthy();
  });

  it("422 names the row and field and never a cell value", async () => {
    commit = () =>
      json(422, {
        detail: [
          { loc: ["body", "items", 1, "date_applied"], msg: "Must be between 2000-01-01 and tomorrow.", type: "value_error", input: null },
          { loc: ["body", "items", 0], msg: "Input should be a valid dictionary", type: "x", input: null },
        ],
      });
    await toPreview(`${SENTINEL} Co,Engineer,applied,remote,,2026-06-10,${SENTINEL}`, B);
    await userEvent.click(importButton());
    const alert = (await screen.findByText("Fix the rows marked Needs fix, then try again.")).closest('[role="alert"]')!;
    expect(alert.textContent).toContain("Row 2, date applied: Must be between 2000-01-01 and tomorrow.");
    expect(alert.textContent).toContain("Row 1: Input should be a valid dictionary");
    expect(alert.textContent).not.toContain(SENTINEL);
    // The row is marked, so the cause is visible where the user fixes it.
    expect(screen.getAllByText("Needs fix")).toHaveLength(2);
    expect(screen.getByText("Date applied: Must be between 2000-01-01 and tomorrow.")).toBeTruthy();
  });

  it("a 422 on remarks keeps the row blocked after an edit", async () => {
    commit = () =>
      json(422, {
        detail: [{ loc: ["body", "items", 0, "remarks"], msg: "Value error, Must not contain null characters.", type: "value_error", input: null }],
      });
    await toPreview(A);
    await userEvent.click(importButton());
    await screen.findByText("Fix the rows marked Needs fix, then try again.");
    await userEvent.selectOptions(screen.getByLabelText("Status, row 1"), "screening");
    expect(screen.getByText("Remarks: Must not contain null characters.")).toBeTruthy();
    expect(screen.getByText("Needs fix")).toBeTruthy();
    expect((importButton() as HTMLButtonElement).disabled).toBe(true);
  });

  it("429 shows the wait", async () => {
    commit = () => new Response(JSON.stringify({ detail: "x" }), { status: 429, headers: { "Retry-After": "120" } });
    await toPreview(A);
    await userEvent.click(importButton());
    expect(await screen.findByText(/Try again in about 2 minutes/)).toBeTruthy();
  });

  it("a commit with no answer says the import may have gone through and keeps the preview", async () => {
    commit = () => {
      throw new TypeError("Failed to fetch");
    };
    await toPreview(A);
    await userEvent.click(importButton());
    expect(await screen.findByText(/check Applications before trying again/)).toBeTruthy();
    expect(screen.getByText("1 of 1 rows ticked")).toBeTruthy();
  });

  it("a commit answered 503 says the import may have gone through", async () => {
    commit = () => new Response(JSON.stringify({ detail: "Service unavailable" }), { status: 503 });
    await toPreview(A);
    await userEvent.click(importButton());
    expect(await screen.findByText(/check Applications before trying again/)).toBeTruthy();
  });

  it("does not send twice on a double click", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    vi.mocked(globalThis.fetch).mockImplementation(async (input, init) => {
      const body = JSON.parse(String(init?.body ?? "{}"));
      if (input === "/api/v1/import/preview") return preview(body);
      await gate;
      return commit(body);
    });
    await toPreview(A);
    const btn = importButton();
    fireEvent.click(btn);
    fireEvent.click(btn);
    release();
    await screen.findByText(/Created 1 application/);
    expect(sent("/api/v1/import")).toHaveLength(1);
  });
});

describe("cell count", () => {
  const MANY = "A,B,applied,remote,,2026-06-10,Referred by Ana, follow up";
  const FEW = "A,B,saved,remote,,";

  it("too many cells: chip, starts unticked, a hand tick enables Import", async () => {
    await toPreview(MANY);
    expect(screen.getByText("Row has 8 cells, expected 7")).toBeTruthy();
    expect(tick(1).checked).toBe(false);
    await userEvent.click(tick(1));
    expect(tick(1).checked).toBe(true);
    expect(importButton().disabled).toBe(false);
  });

  it("Tick all valid rows leaves a too-many row unticked", async () => {
    await toPreview(MANY, B);
    await userEvent.click(screen.getByRole("button", { name: "Tick all valid rows" }));
    expect([1, 2].map((n) => tick(n).checked)).toEqual([false, true]);
  });

  it("too few cells: chip only, still ticked", async () => {
    await toPreview(FEW);
    expect(screen.getByText("Row has 6 cells, expected 7")).toBeTruthy();
    expect(tick(1).checked).toBe(true);
  });

  it("an exact row shows no such chip", async () => {
    await toPreview(A, B);
    expect(screen.queryByText(/^Row has \d+ cells/)).toBeNull();
  });
});

describe("bare row", () => {
  const BARE = "Acme Test Co,Engineer,,,,,";

  it("shows the chip, starts unticked, and a hand tick enables Import", async () => {
    await toPreview(BARE);
    expect(screen.getByText("Only company and job name")).toBeTruthy();
    expect(tick(1).checked).toBe(false);
    // The screen reads a blank status as an error until Phase 5 adds the status choice; pick one by hand.
    await userEvent.selectOptions(screen.getByLabelText("Status, row 1"), "saved");
    expect(tick(1).checked).toBe(false);
    await userEvent.click(tick(1));
    expect(tick(1).checked).toBe(true);
    expect(screen.queryByText("Needs fix")).toBeNull();
    expect(screen.getByText("Only company and job name")).toBeTruthy();
    expect(importButton().disabled).toBe(false);
  });
});
