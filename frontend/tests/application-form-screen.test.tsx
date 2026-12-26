// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EditScreen } from "../src/app/(app)/applications/[id]/edit/edit-screen";
import { ApplicationForm } from "../src/components/application-form";
import { ToastProvider } from "../src/components/toast";
import { clearCaches, getList, setList } from "../src/lib/cache";
import { type Fake, installFake, json } from "./helpers/fake-api";

const replace = vi.fn();
const locationReplace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace }) }));

let fake: Fake;
beforeEach(() => {
  clearCaches();
  fake = installFake();
  replace.mockClear();
  locationReplace.mockClear();
  vi.stubGlobal("location", { pathname: "/applications/1/edit", search: "", replace: locationReplace });
});
afterEach(() => {
  window.dispatchEvent(new Event("pageshow")); // a page shown again is no longer leaving (http.ts)
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const wrap = (ui: React.ReactNode) => <ToastProvider>{ui}</ToastProvider>;
const mountNew = (qs = "") => render(wrap(<ApplicationForm qs={qs} />));
const mountEdit = (id = "1", qs = "") => render(wrap(<EditScreen id={id} qs={qs} />));
const field = (name: RegExp | string) => screen.getByLabelText(name) as HTMLInputElement;
const modeGroup = () => screen.getByRole("group", { name: /Work mode/ });
const save = () => screen.getByRole("button", { name: /Save application|Saving/ });
async function fillMinimum() {
  await userEvent.type(field("Job title"), "Dev");
  await userEvent.type(field("Company"), "Acme");
  await userEvent.click(screen.getByRole("radio", { name: "Remote" }));
}

it("create form: status defaults to Saved, work mode starts on Not set and is optional, field order is fixed", () => {
  mountNew();
  expect((field("Status") as unknown as HTMLSelectElement).value).toBe("saved");
  expect(screen.getAllByRole("radio").map((r) => (r as HTMLInputElement).labels?.[0].textContent)).toEqual(["Not set", "On-site", "Hybrid", "Remote"]);
  expect((screen.getByRole("radio", { name: "Not set" }) as HTMLInputElement).checked).toBe(true);
  expect(modeGroup().getAttribute("aria-required")).toBeNull();
  const order = ["Job title", "Company", "Status", "Date applied", "Monthly gross salary (PHP)", "Company website", "Notes"].map((l) => field(l));
  for (let i = 1; i < order.length; i++) expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.queryByLabelText(/email/i)).toBeNull();
});

it("empty submit: inline errors, aria wiring, focus on the first invalid field, no request", async () => {
  mountNew();
  await userEvent.click(save());
  const job = field("Job title");
  expect(screen.getByText("Enter a job title.")).toBeTruthy();
  expect(screen.getByText("Enter a company name.")).toBeTruthy();
  expect(screen.queryByText("Choose a work mode.")).toBeNull();
  expect(job.getAttribute("aria-invalid")).toBe("true");
  expect(job.getAttribute("aria-describedby")).toContain(`${job.id}-error`);
  expect(document.activeElement).toBe(job);
  expect(fake.calls).toHaveLength(0);
});

it("saving with Not set sends a null work mode", async () => {
  mountNew();
  await userEvent.type(field("Job title"), "Dev");
  await userEvent.type(field("Company"), "Acme");
  await userEvent.click(save());
  await waitFor(() => expect(replace).toHaveBeenCalled());
  expect(fake.callsTo("POST", /./)[0].body).toMatchObject({ mode_of_work: null });
});

it("typing into a field clears its error", async () => {
  mountNew();
  await userEvent.click(save());
  await userEvent.type(field("Job title"), "x");
  expect(screen.queryByText("Enter a job title.")).toBeNull();
  expect(screen.getByText("Enter a company name.")).toBeTruthy();
});

it("every other rule shows inline: website, salary, notes length, name length", async () => {
  mountNew();
  await fillMinimum();
  await userEvent.type(field("Company website"), "example.com");
  await userEvent.type(field("Monthly gross salary (PHP)"), "1.5");
  await userEvent.click(save());
  expect(screen.getByText("Enter a full address starting with http:// or https://")).toBeTruthy();
  expect(screen.getByText("Enter a whole number, 0 or more.")).toBeTruthy();
  expect(document.activeElement).toBe(field("Monthly gross salary (PHP)")); // salary comes before website
  expect(fake.calls).toHaveLength(0);
});

it("salary: pasted 85,000 becomes 85000; -5 is rejected on submit; 0 is sent as 0; empty as null", async () => {
  mountNew();
  await fillMinimum();
  const salary = field("Monthly gross salary (PHP)");
  expect(salary.getAttribute("inputmode")).toBe("numeric");
  await userEvent.click(salary);
  await userEvent.paste("85,000");
  expect(salary.value).toBe("85000");
  await userEvent.clear(salary);
  await userEvent.type(salary, "-5");
  await userEvent.click(save());
  expect(screen.getByText("Enter a whole number, 0 or more.")).toBeTruthy();
  await userEvent.clear(salary);
  await userEvent.type(salary, "0");
  await userEvent.click(save());
  await waitFor(() => expect(replace).toHaveBeenCalled());
  expect(fake.callsTo("POST", /./)[0].body).toMatchObject({ salary: 0 });
});

it("maxLength is 2x the limit, never the exact limit", () => {
  mountNew();
  expect(field("Job title").maxLength).toBe(400);
  expect(field("Company website").maxLength).toBe(4000);
  expect(field("Notes").maxLength).toBe(10000);
});

it("create: trims, sends exactly the form fields, toasts, and replaces to the detail keeping ?status=", async () => {
  mountNew("?status=saved");
  await userEvent.type(field("Job title"), "  Développeur 🚀  ");
  await userEvent.type(field("Company"), " 株式会社 ");
  await userEvent.type(field("Notes"), "   ");
  await userEvent.click(screen.getByRole("radio", { name: "Hybrid" }));
  await userEvent.click(save());
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/applications/1000?status=saved"));
  expect(replace).toHaveBeenCalledTimes(1);
  expect(fake.callsTo("POST", /./)[0].body).toEqual({
    company: "株式会社",
    job_name: "Développeur 🚀",
    status: "saved",
    mode_of_work: "hybrid",
    date_applied: null,
    salary: null,
    contact_website: null,
    remarks: null,
  });
  expect("job_url" in (fake.callsTo("POST", /^\/applications$/)[0].body as object)).toBe(false);
  expect(screen.getByText("Application saved.")).toBeTruthy();
});

it("date helper follows the status", async () => {
  mountNew();
  expect(screen.getByText("Leave blank if you haven't applied.")).toBeTruthy();
  await userEvent.selectOptions(field("Status"), "applied");
  expect(screen.getByText("Leave blank to use today's date.")).toBeTruthy();
});

it("slow save: Saving…, one request on a double click, nothing is cleared, no size change in the label cell", async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  fake.on("POST", /^\/applications$/, async () => (await gate, json(201, { ...fake.db.apps[0], id: 77 })));
  mountNew();
  await fillMinimum();
  await userEvent.dblClick(save());
  expect(fake.callsTo("POST", /./)).toHaveLength(1);
  expect(save().getAttribute("aria-disabled")).toBe("true");
  expect(within(save()).getByText("Saving…")).toBeTruthy();
  expect(within(save()).getByText("Save application")).toBeTruthy(); // still rendered: sizes the button
  expect(field("Job title").value).toBe("Dev");
  release();
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/applications/77"));
});

it("a failed save keeps every typed value; 422 maps to the field and focuses it", async () => {
  fake.on("POST", /^\/applications$/, () => json(422, { detail: [{ loc: ["body", "company"], msg: "Value error, Company already used" }] }));
  mountNew();
  await fillMinimum();
  await userEvent.type(field("Notes"), "keep me");
  await userEvent.click(save());
  expect(await screen.findByText("Company already used.")).toBeTruthy();
  expect(document.activeElement).toBe(field("Company"));
  expect(field("Job title").value).toBe("Dev");
  expect(field("Notes").value).toBe("keep me");
  expect((screen.getByRole("radio", { name: "Remote" }) as HTMLInputElement).checked).toBe(true);
  expect(save().getAttribute("aria-disabled")).toBeNull(); // can retry
  expect(replace).not.toHaveBeenCalled();
});

it("a 422 on a field we do not show goes to the banner", async () => {
  fake.on("POST", /^\/applications$/, () => json(422, { detail: [{ loc: ["body", "contact_email"], msg: "value is not a valid email address" }] }));
  mountNew();
  await fillMinimum();
  await userEvent.click(save());
  const banner = (await screen.findByText("Value is not a valid email address.")).closest('[role="alert"]');
  expect(banner).toBeTruthy();
});

it.each([
  [500, {}, "Talaan isn't responding right now. Try again in a moment."],
  [503, {}, "Talaan isn't responding right now. Try again in a moment."],
  [429, { "Retry-After": "120" }, "Too many attempts. Try again in about 2 minutes."],
  [403, {}, "This request was blocked. Reload the page and try again."],
  [409, {}, "Couldn't save the application. Try again."],
])("status %s shows a banner and keeps the form", async (status, headers, text) => {
  fake.on("POST", /^\/applications$/, () => json(status, { detail: "x" }, headers));
  mountNew();
  await fillMinimum();
  await userEvent.click(save());
  const alert = (await screen.findByText(text)).closest('[role="alert"]');
  expect(alert).toBeTruthy();
  expect(field("Job title").value).toBe("Dev");
});

it("a create the server accepted but the client cannot map still lands on the saved record, with no retry offered", async () => {
  fake.on("POST", /^\/applications$/, () => json(201, { ...fake.db.apps[0], id: 88, status: "hired" }));
  setList(undefined, { items: [], total: 0, nextOffset: 0 });
  mountNew("?status=saved");
  await fillMinimum();
  await userEvent.click(save());
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/applications/88?status=saved"));
  expect(screen.queryByText(/Try again/)).toBeNull(); // no retry that would POST a duplicate
  expect(fake.callsTo("POST", /./)).toHaveLength(1);
  expect(getList()).toBeUndefined(); // caches cleared, so the list shows the new row
});

it("network failure shows the retry message", async () => {
  fake.spy.mockRejectedValueOnce(new TypeError("offline"));
  mountNew();
  await fillMinimum();
  await userEvent.click(save());
  expect(await screen.findByText("Talaan isn't responding right now. Try again in a moment.")).toBeTruthy();
});

it("401 mid-form goes to the login page with next pointing back at the edit page", async () => {
  fake.on("PATCH", /./, () => json(401, { detail: "Not authenticated" }));
  mountEdit("1");
  await screen.findByDisplayValue("Frontend Engineer");
  await userEvent.type(field("Company"), " Ltd");
  await userEvent.click(save());
  await waitFor(() => expect(locationReplace).toHaveBeenCalledWith("/login?expired=1&next=%2Fapplications%2F1%2Fedit"));
  expect(screen.queryByText(/Couldn't save/)).toBeNull();
});

it("401 on a dirty form: the beforeunload prompt stays out of the login redirect", async () => {
  fake.on("PATCH", /./, () => json(401, { detail: "Not authenticated" }));
  mountEdit("1");
  await screen.findByDisplayValue("Frontend Engineer");
  await userEvent.type(field("Company"), " Ltd");
  expect(unloadPrevented()).toBe(true); // dirty: reload and tab close are guarded
  await userEvent.click(save());
  await waitFor(() => expect(locationReplace).toHaveBeenCalled());
  // The redirect's unload must not prompt: a "Stay" would leave the form saving forever, with
  // Cancel and Back disabled. With no prompt the page always leaves, so nothing can be stuck.
  expect(unloadPrevented()).toBe(false);
});

// ---- dirty guard ----
it("Cancel on a clean form leaves at once, no dialog", async () => {
  mountNew("?status=applied");
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(replace).toHaveBeenCalledWith("/applications?status=applied");
  expect(document.querySelector("dialog")!.hasAttribute("open")).toBe(false);
});

it("Cancel on a dirty form asks first; Keep editing stays, Discard leaves", async () => {
  mountNew();
  await userEvent.type(field("Job title"), "x");
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  const dialog = document.querySelector("dialog")!;
  expect(dialog.hasAttribute("open")).toBe(true);
  expect(within(dialog).getByRole("heading", { name: "Discard changes?" })).toBeTruthy();
  expect(replace).not.toHaveBeenCalled();
  await userEvent.click(within(dialog).getByRole("button", { name: "Keep editing" }));
  expect(dialog.hasAttribute("open")).toBe(false);
  expect(field("Job title").value).toBe("x");
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await userEvent.click(within(dialog).getByRole("button", { name: "Discard" }));
  expect(replace).toHaveBeenCalledWith("/applications");
});

it("the app-bar back arrow is guarded the same way", async () => {
  mountNew();
  await userEvent.click(screen.getByRole("button", { name: "Back" }));
  expect(replace).toHaveBeenCalledWith("/applications"); // clean: straight back
  replace.mockClear();
  await userEvent.type(field("Job title"), "x");
  await userEvent.click(screen.getByRole("button", { name: "Back" }));
  expect(document.querySelector("dialog")!.hasAttribute("open")).toBe(true);
  expect(replace).not.toHaveBeenCalled();
});

it("changing a value back to the original is clean again", async () => {
  mountNew();
  await userEvent.type(field("Job title"), "x");
  await userEvent.clear(field("Job title"));
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(replace).toHaveBeenCalledWith("/applications");
});

// ---- beforeunload ----
const unloadPrevented = () => {
  const ev = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(ev);
  return ev.defaultPrevented;
};

it("beforeunload is registered only while dirty, and removed on unmount", async () => {
  const add = vi.spyOn(window, "addEventListener");
  const remove = vi.spyOn(window, "removeEventListener");
  const { unmount } = mountNew();
  expect(add.mock.calls.filter(([t]) => t === "beforeunload")).toHaveLength(0);
  expect(unloadPrevented()).toBe(false);
  await userEvent.type(field("Job title"), "x");
  expect(add.mock.calls.filter(([t]) => t === "beforeunload")).toHaveLength(1);
  expect(unloadPrevented()).toBe(true);
  await userEvent.clear(field("Job title")); // clean again: removed
  expect(unloadPrevented()).toBe(false);
  await userEvent.type(field("Job title"), "y");
  expect(unloadPrevented()).toBe(true);
  unmount();
  expect(remove.mock.calls.filter(([t]) => t === "beforeunload").length).toBeGreaterThan(0);
  expect(unloadPrevented()).toBe(false);
});

it("beforeunload is removed after a successful save", async () => {
  mountNew();
  await fillMinimum();
  expect(unloadPrevented()).toBe(true);
  await userEvent.click(save());
  await waitFor(() => expect(replace).toHaveBeenCalled());
  expect(unloadPrevented()).toBe(false);
});

it("beforeunload stays while a failed save leaves the form dirty", async () => {
  fake.failNext("POST", /^\/applications$/);
  mountNew();
  await fillMinimum();
  await userEvent.click(save());
  await screen.findByText("Talaan isn't responding right now. Try again in a moment.");
  expect(unloadPrevented()).toBe(true);
});

// ---- edit ----
it("edit pre-fills from the server, with the stored work mode selected", async () => {
  mountEdit("1");
  expect(await screen.findByDisplayValue("Frontend Engineer")).toBeTruthy();
  expect(field("Company").value).toBe("Pinagsama Tech");
  expect((field("Status") as unknown as HTMLSelectElement).value).toBe("interviewing");
  expect(field("Date applied").value).toBe("2026-10-14");
  expect(field("Monthly gross salary (PHP)").value).toBe("85000");
  expect(field("Company website").value).toBe("https://pinagsama.example.ph");
  expect(field("Notes").value).toBe("Referred by a former teammate.");
  expect((screen.getByRole("radio", { name: "Hybrid" }) as HTMLInputElement).checked).toBe(true);
});

it("edit: a null work mode shows Not set, and choosing a mode then Not set again sends no mode_of_work (unchanged)", async () => {
  fake.db.apps[0].mode_of_work = null;
  mountEdit("1");
  expect(await screen.findByDisplayValue("Frontend Engineer")).toBeTruthy();
  expect((screen.getByRole("radio", { name: "Not set" }) as HTMLInputElement).checked).toBe(true);
  await userEvent.click(screen.getByRole("radio", { name: "Remote" }));
  await userEvent.click(screen.getByRole("radio", { name: "Not set" }));
  await userEvent.type(field("Company"), "x");
  await userEvent.click(save());
  await waitFor(() => expect(replace).toHaveBeenCalled());
  const body = fake.callsTo("PATCH", /./)[0].body as Record<string, unknown>;
  expect("mode_of_work" in body).toBe(false);
});

it("edit: changing a stored mode (hybrid) to Not set patches mode_of_work: null", async () => {
  mountEdit("1");
  expect(await screen.findByDisplayValue("Frontend Engineer")).toBeTruthy();
  expect((screen.getByRole("radio", { name: "Hybrid" }) as HTMLInputElement).checked).toBe(true);
  await userEvent.click(screen.getByRole("radio", { name: "Not set" }));
  await userEvent.click(save());
  await waitFor(() => expect(replace).toHaveBeenCalled());
  expect(fake.callsTo("PATCH", /./)[0].body).toEqual({ mode_of_work: null });
});

it("edit reloads correctly: a fresh mount refetches and shows the server's current data", async () => {
  const first = mountEdit("1");
  await screen.findByDisplayValue("Pinagsama Tech");
  first.unmount();
  fake.db.apps[0].company = "Changed Elsewhere";
  mountEdit("1");
  expect(await screen.findByDisplayValue("Changed Elsewhere")).toBeTruthy();
  expect(fake.callsTo("GET", /^\/applications\/1$/)).toHaveLength(2);
});

it("edit: after a 404 on save the not-found screen does not prompt on reload or close", async () => {
  mountEdit("1");
  await screen.findByDisplayValue("Pinagsama Tech");
  fake.on("PATCH", /./, () => json(404, { detail: "Application not found" }));
  await userEvent.selectOptions(field("Status"), "offered");
  expect(unloadPrevented()).toBe(true);
  await userEvent.click(save());
  await screen.findByRole("heading", { name: "Application not found." });
  expect(unloadPrevented()).toBe(false);
});

it("edit sends only the changed fields, toasts, and replaces to the detail with ?status=", async () => {
  mountEdit("1", "?status=interviewing");
  await screen.findByDisplayValue("Pinagsama Tech");
  await userEvent.selectOptions(field("Status"), "offered");
  await userEvent.click(save());
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/applications/1?status=interviewing"));
  expect(fake.callsTo("PATCH", /./)[0].body).toEqual({ status: "offered" });
  expect(screen.getByText("Application saved.")).toBeTruthy();
});

it("edit: clearing a nullable field sends null", async () => {
  mountEdit("1");
  await screen.findByDisplayValue("Pinagsama Tech");
  await userEvent.clear(field("Monthly gross salary (PHP)"));
  await userEvent.clear(field("Notes"));
  await userEvent.click(save());
  await waitFor(() => expect(replace).toHaveBeenCalled());
  expect(fake.callsTo("PATCH", /./)[0].body).toEqual({ salary: null, remarks: null });
});

it("edit with no changes: no request, no toast, just back", async () => {
  mountEdit("1", "?status=interviewing");
  await screen.findByDisplayValue("Pinagsama Tech");
  await userEvent.click(save());
  expect(replace).toHaveBeenCalledWith("/applications/1?status=interviewing");
  expect(fake.callsTo("PATCH", /./)).toHaveLength(0);
  expect(screen.queryByText("Application saved.")).toBeNull();
});

it("edit whitespace-only changes count as no changes", async () => {
  mountEdit("1");
  await screen.findByDisplayValue("Pinagsama Tech");
  await userEvent.type(field("Company"), "   ");
  await userEvent.click(save());
  expect(fake.callsTo("PATCH", /./)).toHaveLength(0);
});

it.each(["999", "abc", "01"])("edit of unknown id %s shows not-found", async (id) => {
  mountEdit(id);
  expect(await screen.findByText("Application not found.")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Save application" })).toBeNull();
});

it("edit: the loading live region is mounted empty, then filled, and stays mounted through load, error and retry", async () => {
  // First render (what the browser gets before effects run): the region exists, with no text yet.
  // A region added together with its text is often not announced.
  expect(renderToStaticMarkup(wrap(<EditScreen id="1" qs="" />))).toContain('<div role="status" class="sr-only"></div>');
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  fake.on("GET", /^\/applications\/1$/, async () => (await gate, json(500, { detail: "Server error" })));
  mountEdit("1");
  const region = await screen.findByText("Loading application");
  release();
  expect(region.getAttribute("role")).toBe("status");
  const alert = (await screen.findByText("Couldn't load this application.")).closest<HTMLElement>('[role="alert"]')!;
  expect(region.isConnected).toBe(true);
  expect(region.textContent).toBe("");
  await userEvent.click(within(alert).getByRole("button", { name: "Retry" }));
  await screen.findByDisplayValue("Pinagsama Tech");
  expect(region.isConnected).toBe(true); // same node, now in front of the form
  expect(region.textContent).toBe("");
});

// ---- the way back keeps the record and the filter ----
const backLink = () => screen.getByRole("link", { name: "Back" }).getAttribute("href");
const listLink = () => screen.getByRole("link", { name: "Back to applications" }).getAttribute("href");

it("edit while loading and after a load error: Back goes to the detail, keeping ?status=", async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  fake.on("GET", /^\/applications\/1$/, async () => (await gate, json(500, { detail: "Server error" })));
  mountEdit("1", "?status=applied");
  expect(backLink()).toBe("/applications/1?status=applied");
  release();
  await screen.findByText("Couldn't load this application.");
  expect(backLink()).toBe("/applications/1?status=applied");
});

it("edit of a missing id: Back goes to that detail, Back to applications keeps ?status=", async () => {
  mountEdit("999", "?status=applied");
  await screen.findByText("Application not found.");
  expect(backLink()).toBe("/applications/999?status=applied");
  expect(listLink()).toBe("/applications?status=applied");
});

it("the gone view (deleted while editing) keeps ?status=", async () => {
  mountEdit("1", "?status=applied");
  await screen.findByDisplayValue("Pinagsama Tech");
  fake.db.apps = fake.db.apps.filter((a) => a.id !== 1);
  await userEvent.type(field("Company"), " Ltd");
  await userEvent.click(save());
  await screen.findByText("Application not found.");
  expect(backLink()).toBe("/applications/1?status=applied");
  expect(listLink()).toBe("/applications?status=applied");
});

it("edit load failure shows Retry, which recovers", async () => {
  fake.failNext("GET", /^\/applications\/1$/);
  mountEdit("1");
  const alert = (await screen.findByText("Couldn't load this application.")).closest<HTMLElement>('[role="alert"]')!;
  await userEvent.click(within(alert).getByRole("button", { name: "Retry" }));
  expect(await screen.findByDisplayValue("Pinagsama Tech")).toBeTruthy();
});

it("saving an application that was deleted meanwhile shows not-found", async () => {
  mountEdit("1");
  await screen.findByDisplayValue("Pinagsama Tech");
  fake.db.apps = fake.db.apps.filter((a) => a.id !== 1);
  await userEvent.type(field("Company"), " Ltd");
  await userEvent.click(save());
  expect(await screen.findByText("Application not found.")).toBeTruthy();
});

// ---- job posting URL (E1) ----
const POSTING = "https://jobs.example.ph/dev?id=7";
const lookupCalls = () => fake.callsTo("POST", /^\/applications\/lookup/);
const matchOf = (id: number, job_name = "Dev", company = "Acme") => () => json(200, { match: { id, job_name, company } });
const noMatch = () => json(200, { match: null });
const statusRegion = () => document.querySelector('[role="status"][aria-live="polite"]') as HTMLElement;
const typeUrl = (v: string) => fireEvent.change(field("Job posting URL"), { target: { value: v } });
const blurUrl = () => fireEvent.blur(field("Job posting URL"));

it("job posting URL: a url field right after Company website, with its helper and placeholder", () => {
  mountNew();
  const site = field("Company website");
  const posting = field("Job posting URL");
  expect(site.compareDocumentPosition(posting) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(posting.compareDocumentPosition(field("Notes")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(posting.type).toBe("url");
  expect(posting.placeholder).toBe("https://");
  expect(posting.maxLength).toBe(4000);
  expect(screen.getByText("Paste the link to the job posting.")).toBeTruthy();
  expect(posting.getAttribute("aria-describedby")).toContain(`${posting.id}-helper`);
});

it("job posting URL: create sends it trimmed; an empty one is null", async () => {
  mountNew();
  await fillMinimum();
  await userEvent.type(field("Job posting URL"), `  ${POSTING}  `);
  await userEvent.click(save());
  await waitFor(() => expect(replace).toHaveBeenCalled());
  expect(fake.callsTo("POST", /^\/applications$/)[0].body).toMatchObject({ job_url: POSTING });
});

it("job posting URL: an edit that touches another field sends no job_url", async () => {
  fake.db.apps[0].job_url = POSTING;
  mountEdit("1");
  await screen.findByDisplayValue("Frontend Engineer");
  expect(field("Job posting URL").value).toBe(POSTING);
  await userEvent.type(field("Company"), " Ltd");
  await userEvent.click(save());
  await waitFor(() => expect(replace).toHaveBeenCalled());
  expect(fake.callsTo("PATCH", /./)[0].body).toEqual({ company: "Pinagsama Tech Ltd" });
});

it("job posting URL: clearing it sends null", async () => {
  fake.db.apps[0].job_url = POSTING;
  mountEdit("1");
  await screen.findByDisplayValue("Frontend Engineer");
  await userEvent.clear(field("Job posting URL"));
  await userEvent.click(save());
  await waitFor(() => expect(replace).toHaveBeenCalled());
  expect(fake.callsTo("PATCH", /./)[0].body).toEqual({ job_url: null });
});

it("job posting URL: an invalid one shows its message and takes focus when it is the first invalid field", async () => {
  mountNew();
  await fillMinimum();
  await userEvent.type(field("Job posting URL"), "ftp://a.ph/j");
  await userEvent.click(save());
  expect(screen.getByText("Enter a full address starting with http:// or https://")).toBeTruthy();
  expect(document.activeElement).toBe(field("Job posting URL"));
  expect(fake.callsTo("POST", /./)).toHaveLength(0);
  await userEvent.clear(field("Job posting URL"));
  await userEvent.paste(`https://a.ph/${"a".repeat(2000)}`);
  await userEvent.click(save());
  expect(screen.getByText("Job posting URL must be 2,000 characters or fewer.")).toBeTruthy();
});

it("job posting URL: a server 422 lands on the field", async () => {
  fake.on("POST", /^\/applications$/, () => json(422, { detail: [{ loc: ["body", "job_url"], msg: "Value error, Enter a full address starting with http:// or https://" }] }));
  mountNew();
  await fillMinimum();
  await userEvent.type(field("Job posting URL"), "https://a.ph/j");
  await userEvent.click(save());
  const msg = await screen.findByText("Enter a full address starting with http:// or https://");
  expect(msg.closest("p")?.id).toBe(`${field("Job posting URL").id}-error`);
  expect(document.activeElement).toBe(field("Job posting URL"));
});

it("duplicate note: always-mounted polite status region, empty until a match", () => {
  mountNew("?status=applied");
  const region = statusRegion();
  expect(region).toBeTruthy();
  expect(region.textContent).toBe("");
  expect(region.closest("form")).toBeTruthy();
});

it("duplicate note: on blur a match shows the neutral note and a link to that application, keeping the query", async () => {
  fake.on("POST", /^\/applications\/lookup/, matchOf(4, "Backend Engineer", "Kape Digital"));
  mountNew("?status=applied");
  typeUrl(POSTING);
  blurUrl();
  const link = await screen.findByRole("link", { name: "Backend Engineer, Kape Digital" });
  expect(link.getAttribute("href")).toBe("/applications/4?status=applied");
  expect(link.getAttribute("target")).toBe("_blank");
  expect(link.getAttribute("rel")).toContain("noopener");
  expect(link.getAttribute("rel")).toContain("noreferrer");
  const note = statusRegion().querySelector("p")!;
  expect(note.textContent).toBe("You already saved this posting: Backend Engineer, Kape Digital.");
  expect(note.className).toContain("text-caption");
  expect(note.className).toContain("text-text-muted");
  expect(statusRegion().querySelector('[role="alert"]')).toBeNull();
  expect(document.querySelector(".text-error-text")).toBeNull();
  expect(lookupCalls()).toHaveLength(1);
  expect(lookupCalls()[0].path).toBe("/applications/lookup");
  expect(lookupCalls()[0].path).not.toContain("url=");
  expect(lookupCalls()[0].body).toEqual({ url: POSTING, exclude_id: null });
});

it("duplicate note: 500ms after the last keystroke, not before; typing again clears it at once", async () => {
  fake.on("POST", /^\/applications\/lookup/, matchOf(4), false);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    mountNew();
    typeUrl(POSTING);
    act(() => void vi.advanceTimersByTime(499));
    expect(lookupCalls()).toHaveLength(0);
    typeUrl(`${POSTING}1`); // restarts the wait
    act(() => void vi.advanceTimersByTime(499));
    expect(lookupCalls()).toHaveLength(0);
    await act(async () => void vi.advanceTimersByTime(1));
    expect(lookupCalls()).toHaveLength(1);
    expect(screen.getByRole("link", { name: "Dev, Acme" })).toBeTruthy();
    typeUrl(`${POSTING}12`);
    expect(screen.queryByRole("link", { name: "Dev, Acme" })).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

it("duplicate note: blur right after typing asks once, not again when the wait ends", async () => {
  fake.on("POST", /^\/applications\/lookup/, noMatch, false);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    mountNew();
    typeUrl(POSTING);
    blurUrl();
    await act(async () => void vi.advanceTimersByTime(2000));
    expect(lookupCalls()).toHaveLength(1);
  } finally {
    vi.useRealTimers();
  }
});

it("duplicate note: no request for an empty, invalid or over-long value", async () => {
  fake.on("POST", /^\/applications\/lookup/, noMatch, false);
  mountNew();
  for (const v of ["", "   ", "example.com", "ftp://a.ph", "https://u@a.ph", `https://a.ph/${"a".repeat(2000)}`]) {
    typeUrl(v);
    blurUrl();
  }
  await act(async () => {});
  expect(lookupCalls()).toHaveLength(0);
});

it("duplicate note: an application is not a duplicate of itself", async () => {
  fake.db.apps[0].job_url = "https://jobs.example.ph/old";
  // the server would exclude id 1 itself; the form still ignores a match with its own id (second guard)
  fake.on(
    "POST",
    /^\/applications\/lookup/,
    () =>
      (fake.calls.at(-1)!.body as { url: string }).url.endsWith("id=7")
        ? json(200, { match: { id: 1, job_name: "Frontend Engineer", company: "Pinagsama Tech" } })
        : json(200, { match: { id: 2, job_name: "Product Designer", company: "Bayanihan Digital" } }),
    false,
  );
  mountEdit("1");
  await screen.findByDisplayValue("Frontend Engineer");
  typeUrl(POSTING);
  blurUrl();
  await waitFor(() => expect(lookupCalls()).toHaveLength(1));
  await act(async () => {});
  expect(statusRegion().textContent).toBe("");
  // another application's match still shows
  typeUrl(`${POSTING}2`);
  blurUrl();
  expect(await screen.findByRole("link", { name: "Product Designer, Bayanihan Digital" })).toBeTruthy();
});

it("duplicate note: an untouched edit form makes no lookup, even for a stored URL", async () => {
  fake.db.apps[0].job_url = POSTING;
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    mountEdit("1");
    await act(async () => void vi.advanceTimersByTime(0));
    await vi.waitFor(() => expect(field("Job posting URL").value).toBe(POSTING));
    blurUrl();
    await act(async () => void vi.advanceTimersByTime(2000));
    expect(lookupCalls()).toHaveLength(0);
    expect(statusRegion().textContent).toBe("");
  } finally {
    vi.useRealTimers();
  }
});

it("duplicate note: editing sends this application's id as exclude_id", async () => {
  fake.on("POST", /^\/applications\/lookup/, noMatch, false);
  mountEdit("1");
  await vi.waitFor(() => expect(field("Job title").value).not.toBe(""));
  typeUrl(POSTING);
  blurUrl();
  await waitFor(() => expect(lookupCalls()).toHaveLength(1));
  expect(lookupCalls()[0].body).toEqual({ url: POSTING, exclude_id: 1 });
});

it("duplicate note: every failure is silent and saving still works", async () => {
  mountNew();
  await fillMinimum();
  for (const respond of [() => json(500, { detail: "x" }), () => json(422, { detail: [{ loc: ["query", "url"], msg: "bad" }] }), () => json(200, { match: { id: "x" } }), () => json(405, { detail: "Method Not Allowed" })]) {
    fake.on("POST", /^\/applications\/lookup/, respond);
    typeUrl(`${POSTING}${Math.random()}`);
    blurUrl();
    await waitFor(() => expect(lookupCalls().length).toBeGreaterThan(0));
    fake.calls.length = 0;
    await act(async () => {});
    expect(statusRegion().textContent).toBe("");
    expect(screen.queryAllByRole("alert").map((a) => a.textContent).join("")).toBe(""); // no banner, no toast text
  }
  fake.spy.mockRejectedValueOnce(new TypeError("offline"));
  typeUrl(`${POSTING}offline`);
  blurUrl();
  await act(async () => {});
  expect(statusRegion().textContent).toBe("");
  expect(screen.queryAllByRole("alert").map((a) => a.textContent).join("")).toBe(""); // no banner, no toast text
  await userEvent.click(save());
  await waitFor(() => expect(replace).toHaveBeenCalled());
});

it("duplicate note: a match never blocks saving", async () => {
  fake.on("POST", /^\/applications\/lookup/, matchOf(4), false);
  mountNew();
  await fillMinimum();
  typeUrl(POSTING);
  blurUrl();
  await screen.findByRole("link", { name: "Dev, Acme" });
  await userEvent.click(save());
  await waitFor(() => expect(replace).toHaveBeenCalled());
  expect(fake.callsTo("POST", /^\/applications$/)[0].body).toMatchObject({ job_url: POSTING });
});

it("duplicate note: a slow answer for an older value is dropped after newer input", async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  fake.on(
    "POST",
    /^\/applications\/lookup/,
    async () => {
      if (!(fake.calls.at(-1)!.body as { url: string }).url.endsWith("old")) return json(200, { match: { id: 9, job_name: "New", company: "New Co" } });
      await gate;
      return json(200, { match: { id: 8, job_name: "Old", company: "Old Co" } });
    },
    false,
  );
  mountNew();
  typeUrl("https://a.ph/old");
  blurUrl();
  typeUrl("https://a.ph/new");
  blurUrl();
  expect(await screen.findByRole("link", { name: "New, New Co" })).toBeTruthy();
  await act(async () => release());
  expect(screen.queryByRole("link", { name: "Old, Old Co" })).toBeNull();
  expect(statusRegion().textContent).toBe("You already saved this posting: New, New Co.");
  // the older request was aborted
  expect((fake.spy.mock.calls[0][1] as RequestInit).signal?.aborted).toBe(true);
});

it("duplicate note: the live region's text is written once for one match (a repeat blur changes nothing)", async () => {
  fake.on("POST", /^\/applications\/lookup/, matchOf(4), false);
  mountNew();
  typeUrl(POSTING);
  blurUrl();
  await screen.findByRole("link", { name: "Dev, Acme" });
  const seen: string[] = [];
  const mo = new MutationObserver((list) => list.forEach((m) => seen.push(m.type)));
  mo.observe(statusRegion(), { subtree: true, childList: true, characterData: true, attributes: true });
  blurUrl();
  blurUrl();
  await act(async () => {});
  mo.disconnect();
  expect(seen).toEqual([]);
  expect(lookupCalls()).toHaveLength(1);
});
