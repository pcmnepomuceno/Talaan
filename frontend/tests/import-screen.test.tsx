// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ImportScreen } from "../src/app/(app)/import/import-screen";
import { stampLabel } from "../src/components/status-stamp";
import { ToastProvider } from "../src/components/toast";
import { IMPORT_PROMPT } from "../src/lib/import-prompt";
import { cacheVersion } from "../src/lib/cache";
import { STATUSES } from "../src/lib/types";
import { asTsv, importSheet } from "./fixtures/import-sheet";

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
  fireEvent.change(screen.getByLabelText("Pasted table"), { target: { value: [HEADER, ...rows].join("\n") } });
const next = () => userEvent.click(screen.getByRole("button", { name: "Next" }));
const nextButton = () => screen.getByRole("button", { name: "Next" }) as HTMLButtonElement;
const toColumns = async (...rows: string[]) => {
  open();
  paste(...rows);
  await next();
  await screen.findByRole("heading", { name: "Match the columns" });
};
// Columns -> Next -> statuses -> Next -> preview.
const toStatusesFromColumns = async () => {
  await next();
  await screen.findByRole("heading", { name: "Match the statuses" });
};
const toPreviewFromColumns = async () => {
  await toStatusesFromColumns();
  await next();
  await screen.findByText(/rows? ticked/);
};
const toStatuses = async (...rows: string[]) => {
  await toColumns(...rows);
  await toStatusesFromColumns();
};
const toPreview = async (...rows: string[]) => {
  await toColumns(...rows);
  await toPreviewFromColumns();
};
// A paste with its own header; goes to the columns step.
const pasteTable = async (text: string) => {
  open();
  fireEvent.change(screen.getByLabelText("Pasted table"), { target: { value: text } });
  await next();
  await screen.findByRole("heading", { name: "Match the columns" });
};
const col = (label: string) => screen.getByLabelText(label) as HTMLSelectElement;
const tick = (n: number) => screen.getByRole("checkbox", { name: `Import row ${n}` }) as HTMLInputElement;
const modeSelect = (n: number) => screen.getByLabelText(`Mode, row ${n}`) as HTMLSelectElement;
const importButton = () => screen.getByRole("button", { name: /^Import \d+ applications?$/ }) as HTMLButtonElement;

describe("paste", () => {
  it("has a labelled textarea, Copy prompt and Next (disabled while empty)", () => {
    open();
    expect(screen.getByRole("heading", { name: "Import applications" })).toBeTruthy();
    expect(nextButton().disabled).toBe(true);
    paste(A);
    expect(nextButton().disabled).toBe(false);
  });

  it("says which tables can be pasted and labels the box Pasted table", () => {
    open();
    expect(screen.getByText(/Paste a table from Sheets, Excel or a CSV, or the table your AI chat gave you\./)).toBeTruthy();
    expect(screen.getByLabelText("Pasted table")).toBeTruthy();
    expect(screen.queryByLabelText("Pasted CSV")).toBeNull();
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
    fireEvent.change(screen.getByLabelText("Pasted table"), { target: { value: "job_name,status" } });
    await next();
    expect(screen.getByText("Paste a table with a header line and at least one row.")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Import applications" })).toBeTruthy();
    expect(sent("/api/v1/import/preview")).toEqual([]);
  });

  it("shows a header as plain text in the columns step", async () => {
    await pasteTable(`${HEADER},<b>x</b>\n${A},1`);
    expect(screen.getByLabelText("<b>x</b>")).toBeTruthy();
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
    expect(screen.queryByText(/Mode set to/)).toBeNull();
    expect(modeSelect(1).value).toBe("remote");
    expect(modeSelect(2).value).toBe("not_set"); // row 2 had no mode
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

  it("shows a near match as a chip; the row starts unticked and can be ticked", async () => {
    const near = { id: 9, company: "Acme Corp", job_name: "Backend Engineer" };
    preview = (b) => json(200, flags(b.items, { 0: { near } }));
    await toPreview(A, B);
    expect(screen.getByText("Might be the same as: Acme Corp - Backend Engineer")).toBeTruthy();
    expect(tick(1).checked).toBe(false);
    await userEvent.click(tick(1));
    expect(tick(1).checked).toBe(true);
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

  // The status step makes a missing status impossible here, so this uses a status picked there and a missing date.
  it("a row with a missing date needs a fix: unticked, and the import is blocked until it is fixed", async () => {
    await toStatuses("Acme Test Co,Engineer,,remote,,,");
    await userEvent.selectOptions(screen.getByLabelText("(blank)"), "applied");
    await next();
    await screen.findByText(/rows? ticked/);
    expect(screen.getByText("Needs fix")).toBeTruthy();
    expect(screen.getByText("Date applied: Required unless the status is saved.")).toBeTruthy();
    expect(tick(1).checked).toBe(false);
    await userEvent.click(tick(1)); // ticking is allowed...
    expect(importButton().disabled).toBe(true); // ...but the import is not
    await userEvent.selectOptions(screen.getByLabelText("Status, row 1"), "saved");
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
    await toPreview("Acme Test Co,Engineer,applied,remote,,June 10,");
    expect(screen.getByText("Date applied: Pick a date: the pasted one could not be read.")).toBeTruthy();
    await userEvent.click(tick(1));
    expect(importButton().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Date applied, row 1"), { target: { value: "2026-06-10" } });
    expect(importButton().disabled).toBe(false);
  });

  it("a pasted date that is not YYYY-MM-DD shows as text and needs a pick, even when saved", async () => {
    await toPreview("Acme Test Co,Engineer,saved,remote,,June 10,");
    expect((screen.getByLabelText("Date applied, row 1") as HTMLInputElement).value).toBe("");
    expect(screen.getByText("Pasted: June 10")).toBeTruthy();
    expect(screen.getByText("Needs fix")).toBeTruthy();
    await userEvent.click(tick(1));
    expect(importButton().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Date applied, row 1"), { target: { value: "2026-06-10" } });
    expect(screen.queryByText("Needs fix")).toBeNull();
    expect(importButton().disabled).toBe(false);
    await userEvent.click(importButton());
    expect(sent("/api/v1/import")[0].items[0]).toMatchObject({ date_applied: "2026-06-10" });
  });

  it("an unrecognised mode is a fix, not a default; choosing Not set clears it", async () => {
    await toPreview("Acme Test Co,Engineer,applied,flexible,,2026-06-10,");
    expect(screen.getByText("Mode: Choose a mode.")).toBeTruthy();
    expect(modeSelect(1).value).toBe(""); // the placeholder, not Not set
    expect(importButton().disabled).toBe(true);
    await userEvent.selectOptions(modeSelect(1), "not_set");
    expect(screen.queryByText("Mode: Choose a mode.")).toBeNull();
    await userEvent.click(tick(1)); // a row with an error starts unticked
    expect(importButton().disabled).toBe(false);
    await userEvent.click(importButton());
    await screen.findByText(/Created/);
    expect(sent("/api/v1/import")[0].items[0].mode_of_work).toBeNull();
  });

  it("a dash in the mode column is blank: Not set, no Choose a mode", async () => {
    await toPreview("Acme Test Co,Engineer,applied,-,,2026-06-10,");
    expect(modeSelect(1).value).toBe("not_set");
    expect(screen.queryByText("Mode: Choose a mode.")).toBeNull();
  });

  it("Tick all valid rows ticks only rows with no error and no duplicate flag", async () => {
    preview = (b) => json(200, flags(b.items, { 1: { tracked: true } }));
    await toPreview(A, A, B, "Gamma Test Co,Dev,applied,remote,,,");
    await userEvent.click(tick(1)); // untick a valid one
    await userEvent.click(screen.getByRole("button", { name: "Tick all valid rows" }));
    expect([1, 2, 3, 4].map((n) => tick(n).checked)).toEqual([true, false, true, false]);
    expect(screen.getByText("2 of 4 rows ticked")).toBeTruthy();
  });

  it("shows a server error without leaving the paste", async () => {
    preview = () => json(429, { detail: "Too many attempts. Try again later." });
    await toStatuses(A);
    await next();
    expect(await screen.findByText("Too many attempts. Try again later.")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Match the statuses" })).toBeTruthy();
  });

  it("a 413 on the preview asks to split the paste", async () => {
    preview = () => json(413, { detail: "Request body is too large." });
    await toStatuses(A);
    await next();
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
      screen.getByText("Preview sends only company, job title and link to check for duplicates. An import stores only the rows you tick."),
    ).toBeTruthy();
  });

  it("Back clears the error banner", async () => {
    commit = () => json(409, { detail: "You can have at most 2000 applications. Import fewer rows." });
    await toPreview(A);
    await userEvent.click(importButton());
    await screen.findByText(/at most 2000/);
    await userEvent.click(screen.getByRole("button", { name: "Back" }));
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
    expect((screen.getByLabelText("Pasted table") as HTMLTextAreaElement).value).toBe("");
  });

  it("keeps web storage empty through paste, columns, preview and commit", async () => {
    const empty = () => {
      expect(localStorage.length).toBe(0);
      expect(sessionStorage.length).toBe(0);
      expect(document.cookie).toBe("");
    };
    open();
    paste(A);
    empty();
    await next();
    await screen.findByRole("heading", { name: "Match the columns" });
    empty();
    await toStatusesFromColumns();
    empty();
    await next();
    await screen.findByText(/rows? ticked/);
    empty();
    await userEvent.click(importButton());
    await screen.findByText(/Created/);
    empty();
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
    await toStatuses(BARE);
    await userEvent.selectOptions(screen.getByLabelText("(blank)"), "saved"); // a blank status is picked by hand on the status step
    await next();
    await screen.findByText(/rows? ticked/);
    expect(screen.getByText("Only company and job name")).toBeTruthy();
    expect(tick(1).checked).toBe(false);
    await userEvent.click(tick(1));
    expect(tick(1).checked).toBe(true);
    expect(screen.queryByText("Needs fix")).toBeNull();
    expect(screen.getByText("Only company and job name")).toBeTruthy();
    expect(importButton().disabled).toBe(false);
  });

  it("Tick all valid rows ticks bare rows too, but not rows with errors", async () => {
    await toStatuses(BARE, "Beta Test Co,Designer,,,,,", "Gamma Test Co,Writer,,,https://jobs.example.test/3,,", "Delta Test Co,Tester,,,not a link,,");
    await userEvent.selectOptions(screen.getByLabelText("(blank)"), "saved");
    await next();
    await screen.findByText(/rows? ticked/);
    expect([1, 2, 3, 4].map((n) => tick(n).checked)).toEqual([false, false, true, false]);
    await userEvent.click(screen.getByRole("button", { name: "Tick all valid rows" }));
    expect([1, 2, 3, 4].map((n) => tick(n).checked)).toEqual([true, true, true, false]);
  });
});

describe("column step", () => {
  const H4 = "company,job_name,status,date_applied";
  const MODE_Q = "No work-mode column: set all rows to";
  const DATE_Q = "Dates like 03/04/2026 are";

  it("blocks Next with no company column until one is chosen", async () => {
    await pasteTable("name,job_name,status\nAcme Test Co,Engineer,applied");
    expect(screen.getByText("Map a column to company.")).toBeTruthy();
    expect(nextButton().disabled).toBe(true);
    await userEvent.selectOptions(col("name"), "company");
    expect(screen.queryByText("Map a column to company.")).toBeNull();
    expect(nextButton().disabled).toBe(false);
  });

  it("blocks Next with no job name column", async () => {
    await pasteTable("company,title2,status\nAcme Test Co,Engineer,applied");
    expect(screen.getByText("Map a column to job name.")).toBeTruthy();
    expect(nextButton().disabled).toBe(true);
  });

  it("names a field mapped twice and blocks Next", async () => {
    await pasteTable("company,job_name,status,stage\nAcme Test Co,Engineer,applied,applied");
    expect(nextButton().disabled).toBe(false);
    await userEvent.selectOptions(col("stage"), "status");
    expect(screen.getByText("Only one column can be Status.")).toBeTruthy();
    expect(nextButton().disabled).toBe(true);
    await userEvent.selectOptions(col("stage"), "ignore");
    expect(screen.queryByText("Only one column can be Status.")).toBeNull();
    expect(nextButton().disabled).toBe(false);
  });

  it("lets remarks and source columns repeat", async () => {
    await pasteTable("company,job_name,notes,comments,platform,site\nAcme Test Co,Engineer,a,b,c,d");
    expect(col("notes").value).toBe("remarks");
    expect(col("comments").value).toBe("remarks");
    expect(col("platform").value).toBe("source");
    expect(col("site").value).toBe("source");
    expect(screen.queryByText(/Only one column can be/)).toBeNull();
    expect(nextButton().disabled).toBe(false);
  });

  it("offers the nine targets", async () => {
    await pasteTable(`${H4}\nAcme Test Co,Engineer,applied,2026-06-10`);
    const opts = [...col("company").options].map((o) => [o.value, o.textContent]);
    expect(opts).toEqual([
      ["company", "Company"],
      ["job_name", "Job name"],
      ["status", "Status"],
      ["mode_of_work", "Mode of work"],
      ["job_url", "Job URL"],
      ["date_applied", "Date applied"],
      ["remarks", "Remarks"],
      ["source", 'Remarks as "Source: …"'],
      ["ignore", "Ignore"],
    ]);
  });

  it("shows an unmapped header as Ignore", async () => {
    await pasteTable(`${HEADER},Latest Update Date\n${A},2026-06-11`);
    expect(col("Latest Update Date").value).toBe("ignore");
  });

  it("labels a blank header Column N", async () => {
    await pasteTable("company,job_name,,status\nAcme Test Co,Engineer,x,applied");
    expect(col("Column 3").value).toBe("ignore");
  });

  it("clips a long header and never shows it whole", async () => {
    const long = "h".repeat(120);
    await pasteTable(`company,job_name,${long}\nAcme Test Co,Engineer,x`);
    expect(screen.getByLabelText(`${"h".repeat(40)}...`)).toBeTruthy();
    expect(document.body.textContent).not.toContain(long);
  });

  it("reads status guesses from the mapping chosen on this step", async () => {
    await pasteTable("company,job_name,state\nAcme Test Co,Engineer,Submitted");
    await userEvent.selectOptions(col("state"), "status");
    await toStatusesFromColumns();
    expect((screen.getByLabelText("Submitted") as HTMLSelectElement).value).toBe("applied");
  });

  it("announces the step-level errors in an alert", async () => {
    await pasteTable("name,job_name,status\nAcme Test Co,Engineer,applied");
    expect(screen.getByText("Map a column to company.").closest('[role="alert"]')).not.toBeNull();
  });

  it("a one-column paste says so, with no company or job name message, and blocks Next", async () => {
    await pasteTable("Company\nAcme\nBeta");
    expect(screen.getByText("Only one column was found. Paste a table with separate company and job name columns, with a header row.")).toBeTruthy();
    expect(screen.queryByText("Map a column to job name.")).toBeNull();
    expect(screen.queryByText("Map a column to company.")).toBeNull();
    expect(nextButton().disabled).toBe(true);
  });

  describe("work mode", () => {
    const NOMODE = `${H4}\nAcme Test Co,Engineer,applied,2026-06-10\nBeta Test Co,Designer,saved,`;

    it("asks once for a default, Not set, and sends null for every row", async () => {
      await pasteTable(NOMODE);
      expect(screen.getAllByLabelText(MODE_Q)).toHaveLength(1);
      expect(col(MODE_Q).value).toBe("");
      expect(col(MODE_Q).selectedOptions[0].textContent).toBe("Not set");
      expect(Array.from(col(MODE_Q).options).map((o) => o.textContent)).toEqual(["Not set", "On-site", "Hybrid", "Remote"]);
      await toPreviewFromColumns();
      expect(screen.queryByText(/Mode set to/)).toBeNull();
      await userEvent.click(importButton());
      await screen.findByText(/Created/);
      expect(sent("/api/v1/import")[0].items.map((i) => i.mode_of_work)).toEqual([null, null]);
    });

    it("sends the chosen default", async () => {
      await pasteTable(NOMODE);
      await userEvent.selectOptions(col(MODE_Q), "remote");
      await toPreviewFromColumns();
      await userEvent.click(importButton());
      await screen.findByText(/Created/);
      expect(sent("/api/v1/import")[0].items.map((i) => i.mode_of_work)).toEqual(["remote", "remote"]);
    });

    it("is not asked when a mode column is mapped", async () => {
      await pasteTable(`${HEADER}\n${A}`);
      expect(screen.queryByLabelText(MODE_Q)).toBeNull();
    });
  });

  describe("date order", () => {
    const dates = (...d: string[]) => `${H4}\n${d.map((x, i) => `Co ${i + 1},Job ${i + 1},applied,${x}`).join("\n")}`;

    it("asks once when the dates cannot settle the order, and blocks Next until answered", async () => {
      await pasteTable(dates("03/04/2026", "05/06/2026"));
      expect(screen.getAllByLabelText(DATE_Q)).toHaveLength(1);
      expect(col(DATE_Q).value).toBe("");
      expect([...col(DATE_Q).options].map((o) => o.textContent)).toEqual(expect.arrayContaining(["Day/month (3 April)", "Month/day (4 March)"]));
      expect(screen.getByText("Choose how to read the dates.")).toBeTruthy();
      expect(nextButton().disabled).toBe(true);
      await userEvent.selectOptions(col(DATE_Q), "dmy");
      expect(screen.queryByText("Choose how to read the dates.")).toBeNull();
      expect(nextButton().disabled).toBe(false);
      await toPreviewFromColumns();
      await userEvent.click(importButton());
      await screen.findByText(/Created/);
      expect(sent("/api/v1/import")[0].items.map((i) => i.date_applied)).toEqual(["2026-04-03", "2026-06-05"]);
    });

    it("month/day reads the same dates the other way", async () => {
      await pasteTable(dates("03/04/2026"));
      await userEvent.selectOptions(col(DATE_Q), "mdy");
      await toPreviewFromColumns();
      expect((screen.getByLabelText("Date applied, row 1") as HTMLInputElement).value).toBe("2026-03-04");
    });

    it("a column settled by one value shows a caption and no question", async () => {
      await pasteTable(dates("14/10/2026", "03/04/2026"));
      expect(screen.getByText("Dates read as day/month")).toBeTruthy();
      expect(screen.queryByLabelText(DATE_Q)).toBeNull();
      expect(screen.queryByText("Choose how to read the dates.")).toBeNull();
      expect(nextButton().disabled).toBe(false);
      await toPreviewFromColumns();
      expect((screen.getByLabelText("Date applied, row 2") as HTMLInputElement).value).toBe("2026-04-03");
    });

    it("says month/day when a middle part above 12 settles it", async () => {
      await pasteTable(dates("10/14/2026", "03/04/2026"));
      expect(screen.getByText("Dates read as month/day")).toBeTruthy();
    });

    it("the day/month answer survives a change to an unrelated column, and goes when the date column changes", async () => {
      await pasteTable(`${H4},notes\nCo 1,Job 1,applied,03/04/2026,a\nCo 2,Job 2,applied,05/06/2026,b`);
      await userEvent.selectOptions(col(DATE_Q), "dmy");
      await userEvent.selectOptions(col("notes"), "ignore");
      expect(col(DATE_Q).value).toBe("dmy");
      expect(nextButton().disabled).toBe(false);
      await userEvent.selectOptions(col("date_applied"), "ignore");
      await userEvent.selectOptions(col("date_applied"), "date_applied");
      expect(col(DATE_Q).value).toBe("");
    });

    it("a conflict says so, sets no order and does not block Next", async () => {
      await pasteTable(dates("14/10/2026", "10/14/2026"));
      expect(
        screen.getByText("Some dates read as day/month and others as month/day. Unclear ones need a pick in the preview."),
      ).toBeTruthy();
      expect(screen.queryByText(/^Dates read as/)).toBeNull();
      expect(screen.queryByLabelText(DATE_Q)).toBeNull();
      expect(nextButton().disabled).toBe(false);
    });

    it("an ISO-only column shows neither the caption nor the question", async () => {
      await pasteTable(dates("2026-06-10", "2026-06-11"));
      expect(screen.queryByText(/^Dates read as/)).toBeNull();
      expect(screen.queryByLabelText(DATE_Q)).toBeNull();
      expect(screen.queryByText("Choose how to read the dates.")).toBeNull();
    });

    it("ignores the dates of a skipped row when it settles the order", async () => {
      // Row 2 has no company, so its 14/10/2026 is junk and must not settle the order for the kept 03/04/2026.
      await pasteTable(`${H4}\nAcme Test Co,Engineer,applied,03/04/2026\n,Orphan,applied,14/10/2026`);
      expect(screen.queryByText(/^Dates read as/)).toBeNull();
      expect(screen.getAllByLabelText(DATE_Q)).toHaveLength(1);
    });
  });
});

describe("steps", () => {
  it("Back from columns returns to paste with the text kept", async () => {
    await toColumns(A);
    await userEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole("heading", { name: "Import applications" })).toBeTruthy();
    expect((screen.getByLabelText("Pasted table") as HTMLTextAreaElement).value).toBe([HEADER, A].join("\n"));
  });

  it("Back from preview returns to statuses, and Back again to columns with the changed mapping kept", async () => {
    await toColumns(A);
    await userEvent.selectOptions(col("remarks"), "ignore");
    await toPreviewFromColumns();
    await userEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole("heading", { name: "Match the statuses" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole("heading", { name: "Match the columns" })).toBeTruthy();
    expect(col("remarks").value).toBe("ignore");
  });

  it("each stage has its own heading", async () => {
    open();
    expect(screen.getByRole("heading", { name: "Import applications" })).toBeTruthy();
    paste(A);
    await next();
    expect(await screen.findByRole("heading", { name: "Match the columns" })).toBeTruthy();
    await next();
    expect(await screen.findByRole("heading", { name: "Match the statuses" })).toBeTruthy();
    await next();
    expect(await screen.findByRole("heading", { name: "Check the rows" })).toBeTruthy();
    await userEvent.click(importButton());
    expect(await screen.findByRole("heading", { name: "Import finished" })).toBeTruthy();
  });

  it("guards leaving on the columns step, not on the paste step", async () => {
    const add = vi.spyOn(window, "addEventListener");
    const guarded = () => add.mock.calls.some(([t]) => t === "beforeunload");
    open();
    paste(A);
    expect(guarded()).toBe(false);
    await next();
    await screen.findByRole("heading", { name: "Match the columns" });
    expect(guarded()).toBe(true);
  });

  it("guards leaving on the statuses step too", async () => {
    await toStatuses(A);
    const leave = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(leave);
    expect(leave.defaultPrevented).toBe(true);
  });

  it("a preview that fails stays on the statuses step with the banner", async () => {
    preview = () => json(429, { detail: "Too many attempts. Try again later." });
    await toStatuses(A);
    await next();
    expect(await screen.findByText("Too many attempts. Try again later.")).toBeTruthy();
    expect(nextButton().disabled).toBe(false);
  });
});

describe("skipped rows", () => {
  const H = "company,job_name,status,date_applied";
  const GOODROW = "Acme Test Co,Engineer,applied,2026-06-10";

  it("says how many were skipped and shows no card for them", async () => {
    open();
    fireEvent.change(screen.getByLabelText("Pasted table"), {
      target: { value: [H, GOODROW, ",Orphan,applied,2026-06-10", "## Summary,,,", "Applied,64,applied,2026-06-10"].join("\n") },
    });
    await next();
    await toPreviewFromColumns();
    expect(screen.getByText("3 rows have no company or role, or come after a heading, and were skipped")).toBeTruthy();
    expect(screen.getByText("1 of 1 rows ticked")).toBeTruthy();
    expect(screen.queryByText("Orphan")).toBeNull();
    expect(screen.queryByText("64")).toBeNull();
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
  });

  it("shows no skipped line for blank rows", async () => {
    open();
    fireEvent.change(screen.getByLabelText("Pasted table"), { target: { value: [H, GOODROW, ",,,", ",,,", " , , , "].join("\n") } });
    await next();
    await toPreviewFromColumns();
    expect(screen.queryByText(/were skipped|was skipped/)).toBeNull();
  });

  it("uses the singular for one row", async () => {
    open();
    fireEvent.change(screen.getByLabelText("Pasted table"), { target: { value: [H, GOODROW, ",Orphan,applied,2026-06-10"].join("\n") } });
    await next();
    await toPreviewFromColumns();
    expect(screen.getByText("1 row has no company or role, or comes after a heading, and was skipped")).toBeTruthy();
  });

  it("shows no skipped line when nothing was skipped, and no Ignored columns note", async () => {
    await toPreview(`${A}`);
    expect(screen.queryByText(/skipped/)).toBeNull();
    expect(screen.queryByText(/Ignored columns/)).toBeNull();
  });
});

describe("status step", () => {
  const WORDS = ["Submitted", "Under Review", "Rejected", "Action Required", "Interview / Exam", "(blank)"];
  const DATE_LABEL = "No date-applied column: set all rows to";
  const NO_STATUS = "No status column: set all rows to";
  const row = (...cells: string[]) => cells.join("\t");
  // "Application Status" and "Applied On" are aliases; "Platform" becomes a Source remark.
  const sheet = (...rows: string[]) => [row("Company", "Role", "Application Status", "Applied On", "Platform"), ...rows].join("\n");
  const toWords = async (...rows: string[]) => {
    await pasteTable(sheet(...rows));
    await toStatusesFromColumns();
  };
  const sel = (label: string) => screen.getByLabelText(label) as HTMLSelectElement;
  const keep = (word: string) => screen.queryByRole("checkbox", { name: `Keep "${word}" in remarks` }) as HTMLInputElement | null;
  const finish = async () => {
    await next();
    await screen.findByText(/rows? ticked/);
    await userEvent.click(importButton());
    await screen.findByText(/Created/);
    return sent("/api/v1/import")[0].items;
  };
  const described = (el: HTMLElement) =>
    (el.getAttribute("aria-describedby") ?? "").split(" ").map((id) => document.getElementById(id)?.textContent ?? "").join(" ");

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-06T04:00:00Z")); // noon in Manila: tomorrow is 2026-12-07
  });
  afterEach(() => vi.useRealTimers());

  it("shows one row per distinct word of the fixture TSV, with its count and a guess", async () => {
    await pasteTable(asTsv(importSheet()));
    await toStatusesFromColumns();
    expect(screen.getAllByRole("combobox")).toHaveLength(6);
    expect(WORDS.map((w) => sel(w).value)).toEqual(["applied", "applied", "rejected", "applied", "interviewing", ""]);
    expect(screen.getAllByText("15 rows")).toHaveLength(6);
    expect([...sel("Submitted").options].map((o) => o.textContent)).toEqual(["Choose a status", ...STATUSES.map(stampLabel)]);
  });

  it("says 1 row for a single row", async () => {
    await toWords(row("Acme Test Co", "Engineer", "Submitted", "2026-06-10", ""));
    expect(screen.getByText("1 row")).toBeTruthy();
  });

  it("a blank word has an empty select and blocks Next until a status is chosen", async () => {
    await pasteTable(asTsv(importSheet()));
    await toStatusesFromColumns();
    expect(sel("(blank)").value).toBe("");
    expect(nextButton().disabled).toBe(true);
    await userEvent.selectOptions(sel("(blank)"), "applied");
    expect(nextButton().disabled).toBe(false);
  });

  it("keeps the word in remarks by default when the status differs from it, never for a blank", async () => {
    await pasteTable(asTsv(importSheet()));
    await toStatusesFromColumns();
    expect(keep("Submitted")?.checked).toBe(true);
    expect(keep("Interview / Exam")?.checked).toBe(true);
    expect(keep("Rejected")?.checked).toBe(false); // the word already is the status
    expect(screen.getAllByRole("checkbox")).toHaveLength(5); // no box for (blank)
  });

  it("does not keep a word that already is its status", async () => {
    await toWords(row("Acme Test Co", "Engineer", "applied", "2026-06-10", ""));
    expect(keep("applied")?.checked).toBe(false);
  });

  it("the keep default follows the chosen status until the box is touched", async () => {
    await toWords(row("Acme Test Co", "Engineer", "Rejected", "2026-06-10", ""));
    expect(keep("Rejected")?.checked).toBe(false);
    await userEvent.selectOptions(sel("Rejected"), "applied");
    expect(keep("Rejected")?.checked).toBe(true);
    await userEvent.click(keep("Rejected")!);
    await userEvent.selectOptions(sel("Rejected"), "rejected");
    expect(keep("Rejected")?.checked).toBe(false);
    await userEvent.selectOptions(sel("Rejected"), "applied");
    expect(keep("Rejected")?.checked).toBe(false); // touched: no longer follows
  });

  it("a ticked keep puts the word in that row's remarks; unticking leaves it out", async () => {
    await toWords(row("Acme Test Co", "Engineer", "Submitted", "2026-06-10", "LinkedIn"), row("Beta Test Co", "Designer", "applied", "2026-06-11", ""));
    expect((await finish()).map((i) => i.remarks)).toEqual(["Source: LinkedIn. Status: Submitted", null]);
  });

  it("unticking keep leaves the word out of the remarks", async () => {
    await toWords(row("Acme Test Co", "Engineer", "Submitted", "2026-06-10", "LinkedIn"));
    await userEvent.click(keep("Submitted")!);
    expect((await finish()).map((i) => i.remarks)).toEqual(["Source: LinkedIn"]);
  });

  it("with no status column there are no word rows, one select with Applied, and its choice is sent", async () => {
    await pasteTable([row("Company", "Role", "Applied On"), row("Acme Test Co", "Engineer", "2026-06-10")].join("\n"));
    await toStatusesFromColumns();
    expect(screen.getAllByRole("combobox")).toHaveLength(1);
    expect(sel(NO_STATUS).value).toBe("applied");
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
    await userEvent.selectOptions(sel(NO_STATUS), "screening");
    expect((await finish()).map((i) => i.status)).toEqual(["screening"]);
  });

  it("the keep box is disabled until a status is chosen", async () => {
    await toWords(row("Acme Test Co", "Engineer", "Waiting on HM", "2026-06-10", ""));
    expect(sel("Waiting on HM").value).toBe("");
    expect(keep("Waiting on HM")?.disabled).toBe(true);
    await userEvent.selectOptions(sel("Waiting on HM"), "screening");
    expect(keep("Waiting on HM")?.disabled).toBe(false);
  });

  describe("no kept row", () => {
    const NO_ROWS = "No row has both a company and a job name.";

    it("blocks Next, says why and sends no preview request", async () => {
      await toWords(row("Acme Test Co", "", "Submitted", "2026-06-10", ""));
      expect(nextButton().disabled).toBe(true);
      expect(screen.getAllByRole("alert").map((a) => a.textContent)).toContain(NO_ROWS);
      await userEvent.click(nextButton());
      expect(sent("/api/v1/import/preview")).toHaveLength(0);
    });

    it("does not block a table with kept rows and no status column", async () => {
      await pasteTable([row("Company", "Role", "Applied On"), row("Acme Test Co", "Engineer", "2026-06-10")].join("\n"));
      await toStatusesFromColumns();
      expect(nextButton().disabled).toBe(false);
      expect(screen.queryByText(NO_ROWS)).toBeNull();
    });
  });

  describe("no date column", () => {
    const noDate = (...rows: string[]) =>
      pasteTable([row("Company", "Role", "Application Status"), ...rows].join("\n")).then(toStatusesFromColumns);
    const ERR_REQUIRED = "Enter a date, or set every status to saved.";
    const ERR_WINDOW = "Must be between 2000-01-01 and tomorrow.";
    const date = () => screen.getByLabelText(DATE_LABEL) as HTMLInputElement;

    it("is required, blocks Next, and says so in the control's description", async () => {
      await noDate(row("Acme Test Co", "Engineer", "Submitted"));
      expect(date().type).toBe("date");
      expect(date().value).toBe("");
      expect(nextButton().disabled).toBe(true);
      expect(screen.getByText(ERR_REQUIRED)).toBeTruthy();
      expect(date().getAttribute("aria-invalid")).toBe("true");
      expect(described(date())).toContain(ERR_REQUIRED);
    });

    it("announces the date error as an alert", async () => {
      await noDate(row("Acme Test Co", "Engineer", "Submitted"));
      expect(screen.getAllByRole("alert").map((a) => a.textContent)).toContainEqual(expect.stringContaining(ERR_REQUIRED));
    });

    it("is not required when every status is saved", async () => {
      await noDate(row("Acme Test Co", "Engineer", "Submitted"));
      await userEvent.selectOptions(sel("Submitted"), "saved");
      expect(screen.queryByText(ERR_REQUIRED)).toBeNull();
      expect(nextButton().disabled).toBe(false);
    });

    it("blocks a date outside 2000-01-01 .. tomorrow", async () => {
      await noDate(row("Acme Test Co", "Engineer", "Submitted"));
      for (const bad of ["1999-12-31", "2026-12-08"]) {
        fireEvent.change(date(), { target: { value: bad } });
        expect(screen.getByText(ERR_WINDOW)).toBeTruthy();
        expect(described(date())).toContain(ERR_WINDOW);
        expect(nextButton().disabled).toBe(true);
      }
      fireEvent.change(date(), { target: { value: "2026-12-07" } }); // tomorrow in Manila
      expect(screen.queryByText(ERR_WINDOW)).toBeNull();
      expect(nextButton().disabled).toBe(false);
    });

    it("a valid date reaches every row's date_applied", async () => {
      await noDate(row("Acme Test Co", "Engineer", "Submitted"), row("Beta Test Co", "Designer", "Rejected"));
      fireEvent.change(date(), { target: { value: "2026-06-10" } });
      expect((await finish()).map((i) => i.date_applied)).toEqual(["2026-06-10", "2026-06-10"]);
    });

    it("is not shown when a date column is mapped", async () => {
      await toWords(row("Acme Test Co", "Engineer", "Submitted", "2026-06-10", ""));
      expect(screen.queryByLabelText(DATE_LABEL)).toBeNull();
    });
  });

  it("Back and forward keeps a status and a keep box changed by hand", async () => {
    await toWords(row("Acme Test Co", "Engineer", "Submitted", "2026-06-10", ""));
    await userEvent.selectOptions(sel("Submitted"), "screening");
    await userEvent.click(keep("Submitted")!); // default on -> off
    await userEvent.click(screen.getByRole("button", { name: "Back" }));
    await screen.findByRole("heading", { name: "Match the columns" });
    await toStatusesFromColumns();
    expect(sel("Submitted").value).toBe("screening");
    expect(keep("Submitted")?.checked).toBe(false);
  });

  it("recomputes the words after a mapping change: a gone word is dropped, a new one gets its guess", async () => {
    await pasteTable([row("Company", "Role", "Stage 2", "Phase", "Applied On"), row("Acme Test Co", "Engineer", "Submitted", "Rejected", "2026-06-10")].join("\n"));
    await userEvent.selectOptions(col("Stage 2"), "status");
    await toStatusesFromColumns();
    expect(sel("Submitted").value).toBe("applied");
    await userEvent.click(screen.getByRole("button", { name: "Back" }));
    await screen.findByRole("heading", { name: "Match the columns" });
    await userEvent.selectOptions(col("Stage 2"), "ignore");
    await userEvent.selectOptions(col("Phase"), "status");
    await toStatusesFromColumns();
    expect(screen.queryByLabelText("Submitted")).toBeNull();
    expect(sel("Rejected").value).toBe("rejected");
  });
});

describe("notes cut", () => {
  it("shows a Notes shortened chip when the joined notes exceed 5,000 characters", async () => {
    const cell = (c: string) => c.repeat(2000);
    const text = ["company,job_name,status,notes,comments,next steps", `Acme Test Co,Engineer,saved,${cell("a")},${cell("b")},${cell("c")}`].join("\n");
    await pasteTable(text);
    await toPreviewFromColumns();
    expect(screen.getByText("Notes shortened")).toBeTruthy();
    expect(screen.queryByText("Needs fix")).toBeNull();
  });
});
