// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RestoreScreen } from "../src/app/(app)/restore/restore-screen";
import { cacheVersion } from "../src/lib/cache";
import { MAX_BYTES } from "../src/lib/restore";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/restore" }));

const PREVIEW = "/api/v1/restore/preview";
const RESTORE = "/api/v1/restore";
const app = (company: string) => ({ company, job_name: "Engineer", interviews: [] });
const file = { schema_version: 1, applications: [app("Acme Test Co"), app("Beta Test Co")] };
const answer = {
  exported_at: "2026-12-01T00:00:00Z",
  options: { active_only: false, include_salary: true, include_contacts: true },
  new_applications: 1,
  new_interviews: 2,
  existing_applications: 1,
  interviews_not_added: 0,
  items: [
    { index: 0, match: null },
    { index: 1, match: { id: 7, company: "Beta Test Co.", job_name: "engineer" } },
  ],
};
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
let reply: (path: string) => Response | Promise<Response>;
const sent = (path: string) => vi.mocked(globalThis.fetch).mock.calls.filter(([p]) => p === path);
const input = () => screen.getByLabelText("Backup file") as HTMLInputElement;
const choose = (text: string) => fireEvent.change(input(), { target: { files: [new File([text], "b.json")] } });
const restoreButton = (n = "Restore 1 application") => screen.findByRole("button", { name: n }) as Promise<HTMLButtonElement>;

beforeEach(() => {
  vi.stubGlobal("location", { pathname: "/restore", search: "", replace: vi.fn() });
  reply = () => json(200, answer);
  vi.spyOn(globalThis, "fetch").mockImplementation(async (p) => reply(String(p)));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("choosing a file", () => {
  it("previews the file as it is and restores nothing yet", async () => {
    render(<RestoreScreen />);
    choose(JSON.stringify(file));
    await restoreButton();
    expect(sent(PREVIEW).map(([, i]) => JSON.parse(String(i?.body)))).toEqual([file]);
    expect(sent(RESTORE)).toHaveLength(0);
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Check the backup" }));
  });

  it("refuses a file that is not JSON without a request", async () => {
    render(<RestoreScreen />);
    choose('{"schema_version":1,');
    expect(await screen.findByText("This file is not valid JSON. It may be cut off.")).toBeTruthy();
    expect(input().getAttribute("aria-invalid")).toBe("true");
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it("refuses a file over the limit without a request, and takes one at the limit", async () => {
    render(<RestoreScreen />);
    choose(`"${"x".repeat(MAX_BYTES - 1)}"`);
    expect(await screen.findByText(/over 3.5 MB/)).toBeTruthy();
    expect(globalThis.fetch).not.toHaveBeenCalled();
    reply = () => json(422, { detail: [{ loc: ["body"], msg: "This is not a Talaan backup." }] });
    choose(`"${"x".repeat(MAX_BYTES - 2)}"`);
    expect(await screen.findByText("This is not a Talaan backup.")).toBeTruthy();
    expect(sent(PREVIEW)).toHaveLength(1);
  });

  it("mirrors the API's size limit", () => {
    expect(readFileSync("../app/imports/restore.py", "utf8")).toContain("MAX_BODY = 3_670_016");
    expect(MAX_BYTES).toBe(3_670_016);
  });

  it("names the bad record and field", async () => {
    reply = () =>
      json(422, {
        detail: [
          { loc: ["body", "applications", 2, "status"], msg: "Input should be 'saved'", type: "enum", input: null },
          { loc: ["body", "applications", 4, "interviews", 0, "mode"], msg: "Field required", type: "missing", input: null },
          { loc: ["body", "applications", 5, "job_url"], msg: "Value error, Enter a full address", type: "value_error", input: null },
        ],
      });
    render(<RestoreScreen />);
    choose(JSON.stringify(file));
    expect(await screen.findByText("Nothing was restored. Some records in this file are not valid.")).toBeTruthy();
    expect(screen.getAllByRole("listitem").map((l) => l.textContent)).toEqual([
      "Application 3, status: Input should be 'saved'",
      "Application 5, interview 1, mode: Field required",
      "Application 6, job url: Enter a full address",
    ]);
  });

  it.each([
    [422, { detail: [{ loc: ["body"], msg: "This is not a Talaan backup." }] }, "This is not a Talaan backup."],
    [409, { detail: "You can have at most 2000 applications." }, "You can have at most 2000 applications."],
    [413, { detail: "Request body is too large." }, /over 3.5 MB/],
    [500, {}, "Talaan isn't responding right now. Try again in a moment."],
  ])("%i shows a plain message", async (status, body, text) => {
    reply = () => json(status, body);
    render(<RestoreScreen />);
    choose(JSON.stringify(file));
    expect(await screen.findByText(text)).toBeTruthy();
  });
});

describe("preview", () => {
  const open = async (over: object = {}, button?: string) => {
    reply = () => json(200, { ...answer, ...over });
    render(<RestoreScreen />);
    choose(JSON.stringify(file));
    return restoreButton(button);
  };

  it("lists what is new and links what exists to the match", async () => {
    await open();
    expect(screen.getByText("1 new application, with 2 interviews")).toBeTruthy();
    expect(screen.getByText("1 already in your account, left as it is")).toBeTruthy();
    expect(screen.getByText("Acme Test Co")).toBeTruthy();
    const link = screen.getByRole("link", { name: "Beta Test Co. engineer" });
    expect(link.getAttribute("href")).toBe("/applications/7");
  });

  it("shows no warning for a full backup", async () => {
    await open();
    expect(screen.queryByText(/left out|only active|won't be added/)).toBeNull();
  });

  it("warns about everything the file lacks and the interviews not added", async () => {
    await open({ options: { active_only: true, include_salary: false, include_contacts: false }, interviews_not_added: 3 });
    for (const t of [/only active applications/, /Salaries were left out/, /Contact emails were left out/, /3 interviews in the backup/])
      expect(screen.getByText(t)).toBeTruthy();
  });

  it("nothing new: no way to restore", async () => {
    const b = await open({ new_applications: 0, new_interviews: 0 }, "Nothing to restore");
    expect(b.disabled).toBe(true);
  });
});

describe("restore", () => {
  it("sends the file once, clears the caches and says what was added", async () => {
    render(<RestoreScreen />);
    choose(JSON.stringify(file));
    const b = await restoreButton();
    const version = cacheVersion();
    fireEvent.click(b);
    fireEvent.click(b);
    expect(await screen.findByText("Added 1 application and 2 interviews.")).toBeTruthy();
    expect(sent(RESTORE).map(([, i]) => JSON.parse(String(i?.body)))).toEqual([file]);
    expect(cacheVersion()).not.toBe(version);
  });

  it("no answer: says it is safe to try again, and keeps the preview", async () => {
    render(<RestoreScreen />);
    choose(JSON.stringify(file));
    const b = await restoreButton();
    reply = () => Promise.reject(new TypeError("network"));
    fireEvent.click(b);
    expect(await screen.findByText(/It is safe to try again/)).toBeTruthy();
    await waitFor(() => expect(b.disabled).toBe(false));
  });

  it.each([
    ["the connection drops", () => Promise.reject(new TypeError("network"))],
    ["the proxy answers 504", () => json(504, {})],
    ["the server answers 500", () => json(500, {})],
    ["the answer is cut off", () => new Response('{"new_app', { status: 200 })],
  ])("clears the caches when %s, because the restore may have been saved", async (_, answers) => {
    render(<RestoreScreen />);
    choose(JSON.stringify(file));
    const b = await restoreButton();
    const version = cacheVersion();
    reply = answers;
    fireEvent.click(b);
    expect(await screen.findByText(/may have gone through/)).toBeTruthy();
    expect(cacheVersion()).not.toBe(version);
  });
});
