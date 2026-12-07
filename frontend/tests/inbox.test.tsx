// @vitest-environment jsdom
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InboxScreen } from "../src/app/(app)/inbox/inbox-screen";
import { ToastProvider } from "../src/components/toast";
import { getList, setList } from "../src/lib/cache";
import { getInboxCount, refreshInboxCount, setInboxCount } from "../src/lib/inbox-count";
import { APPLICATION_GONE, listApplicationChoices } from "../src/lib/suggestions";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/inbox" }));

const json = (status: number, body?: unknown, headers?: Record<string, string>) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status, headers });
type Handler = (init?: RequestInit) => Response | Promise<Response>;
const LIST = "GET /api/v1/suggestions?status=pending";
const COUNT = "GET /api/v1/suggestions/count";
const APPS = "GET /api/v1/applications?limit=100&sort=updated_at&order=desc";
const accept = (id: number) => `POST /api/v1/suggestions/${id}/accept`;
const dismiss = (id: number) => `POST /api/v1/suggestions/${id}/dismiss`;

const sug = (over: Partial<Record<string, unknown>> = {}) => ({
  id: 1,
  type: "new_application",
  status: "pending",
  company: "Acme",
  job_title: "Frontend developer",
  proposed_status: "applied",
  event_date: "2026-12-01",
  job_url: "https://www.jobstreet.com/job/123",
  source: "gmail_script",
  rule_label: "application received",
  from_domain: "jobstreet.com",
  created_at: "2026-12-02T01:00:00+00:00",
  decided_at: null,
  accepted_application_id: null,
  application: null,
  ...over,
});
const app = (id: number, company: string, job_name = `Job ${id}`) => ({ id, company, job_name, status: "applied" });

let handlers: Record<string, Handler>;
const keyOf = (input: unknown, init?: RequestInit) => `${init?.method ?? "GET"} ${String(input)}`;
const calls = (key: string) => vi.mocked(globalThis.fetch).mock.calls.filter(([p, init]) => keyOf(p, init) === key);
const listOf = (...items: unknown[]) => () => json(200, { items, pending_count: items.length });

beforeEach(() => {
  setInboxCount(null);
  handlers = { [LIST]: listOf(), [COUNT]: () => json(200, { pending: 0 }) };
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const h = handlers[keyOf(input, init)];
    if (!h) throw new Error(`unexpected fetch ${keyOf(input, init)}`);
    return h(init);
  });
});
afterEach(() => {
  vi.restoreAllMocks();
});

const mount = () =>
  render(
    <ToastProvider>
      <InboxScreen />
    </ToastProvider>,
  );
const card = (name: string | RegExp) => screen.getByRole("article", { name });
const banners = () => screen.queryAllByRole("alert").filter((el) => el.textContent);
const banner = async () => {
  await waitFor(() => expect(banners()).toHaveLength(1));
  return banners()[0];
};
const accepts = (c: HTMLElement) => within(c).getByRole("button", { name: "Accept" });

it("the picker asks for the 100 last-updated applications", async () => {
  vi.mocked(globalThis.fetch).mockResolvedValue(json(200, { items: [], total: 0 }));
  await listApplicationChoices();
  expect(String(vi.mocked(globalThis.fetch).mock.calls[0][0])).toBe("/api/v1/applications?limit=100&sort=updated_at&order=desc");
});

describe("list", () => {
  it("shows the type, title, company, status change, source and a safe job link", async () => {
    handlers[LIST] = listOf(
      sug(),
      sug({
        id: 2,
        type: "status_change",
        company: "Globex",
        job_title: "Data analyst",
        proposed_status: "interviewing",
        rule_label: "interview invitation",
        application: { id: 7, company: "Globex", job_name: "Data analyst", status: "applied" },
      }),
      sug({ id: 3, type: "discovered_job", company: "Initech", job_title: "QA engineer", proposed_status: null, from_domain: null, rule_label: null, source: "job_alert", job_url: null }),
    );
    mount();
    const first = await screen.findByRole("article", { name: /Frontend developer/ });
    const meta = (c: HTMLElement, text: string) => within(c).getByText(text).parentElement!;
    expect(meta(first, "New application").tagName).toBe("P");
    expect(meta(first, "New application").textContent).toContain("From jobstreet.com, rule: application received");
    expect(meta(first, "New application").textContent).toContain("Dec 1, 2026");
    expect(within(first).getByRole("heading").compareDocumentPosition(within(first).getByText("New application")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(first.textContent).toContain("Acme");
    expect(first.textContent).toContain("From jobstreet.com, rule: application received");
    expect(first.textContent).toContain("Dec 1, 2026");
    const link = within(first).getByRole("link", { name: /www\.jobstreet\.com/ });
    expect(link.getAttribute("href")).toBe("https://www.jobstreet.com/job/123");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");

    const second = card(/Data analyst/);
    expect(meta(second, "Status change").textContent).toContain("From jobstreet.com, rule: interview invitation");
    expect(second.textContent).toContain("Applied to Interviewing");
    expect(within(second).queryByLabelText("Application")).toBeNull();

    const third = card(/QA engineer/);
    expect(meta(third, "Job found").textContent).toContain("Job alert");
    expect(within(third).queryByRole("link")).toBeNull();
  });

  it("shows Already when the proposed status is the current one, and To for an unmatched card", async () => {
    handlers[LIST] = listOf(
      sug({ id: 1, type: "status_change", proposed_status: "interviewing", application: { id: 7, company: "Acme", job_name: "Frontend developer", status: "interviewing" } }),
      sug({ id: 2, type: "status_change", job_title: "Backend developer", proposed_status: "offered", from_domain: null }),
    );
    handlers[APPS] = () => json(200, { items: [], total: 0 });
    mount();
    expect((await screen.findByRole("article", { name: /Frontend developer/ })).textContent).toContain("Already Interviewing");
    const unmatched = card(/Backend developer/);
    expect(unmatched.textContent).toContain("To Offered");
    expect(unmatched.textContent).toContain("Rule: application received");
  });

  it("shows a near match on the card that has one, and nothing when near is null", async () => {
    handlers[LIST] = listOf(
      sug({ near: { id: 9, company: "Acme Corp", job_name: "Backend Engineer", kind: "near" } }),
      sug({ id: 2, job_title: "QA engineer", near: null }),
    );
    mount();
    const first = await screen.findByRole("article", { name: /Frontend developer/ });
    expect(within(first).getByText("Might be the same as: Acme Corp - Backend Engineer")).toBeTruthy();
    expect(card(/QA engineer/).textContent).not.toContain("Might be the same as");
  });

  it("says you already track the job when the flag is exact", async () => {
    handlers[LIST] = listOf(sug({ near: { id: 9, company: "Acme", job_name: "Frontend developer", kind: "exact" } }));
    mount();
    const c = await screen.findByRole("article", { name: /Frontend developer/ });
    expect(within(c).getByText("You already track this: Acme - Frontend developer")).toBeTruthy();
    expect(c.textContent).not.toContain("Might be the same as");
  });

  it("never renders a javascript: URL as a link", async () => {
    handlers[LIST] = listOf(sug({ job_url: "javascript:alert(1)" }));
    mount();
    const c = await screen.findByRole("article", { name: /Frontend developer/ });
    expect(within(c).queryByRole("link")).toBeNull();
    expect(c.innerHTML).not.toContain("javascript:");
  });

  it("shows the empty state", async () => {
    mount();
    expect(await screen.findByRole("heading", { name: "Nothing to review" })).toBeTruthy();
    expect(screen.getByText("Suggestions from your email script and bot show up here.")).toBeTruthy();
  });

  it("shows a load error with retry", async () => {
    handlers[LIST] = () => json(500, { detail: "boom" });
    mount();
    expect((await banner()).textContent).toContain("Couldn't load your inbox.");
    handlers[LIST] = listOf(sug());
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("article", { name: /Frontend developer/ })).toBeTruthy();
  });
});

describe("decisions", () => {
  it("accept removes the card, toasts, clears the count and focuses the next card", async () => {
    const rest = sug({ id: 2, job_title: "Backend developer" });
    let n = 0;
    // The accept created an application, so the list reloads: the server no longer has card 1.
    handlers[LIST] = () => (n++ === 0 ? listOf(sug(), rest)() : listOf(rest)());
    handlers[accept(1)] = () => json(200, sug({ status: "accepted" }));
    setList(undefined, { items: [], total: 0, nextOffset: 0 });
    mount();
    const c = await screen.findByRole("article", { name: /Frontend developer/ });
    await waitFor(() => expect(getInboxCount()).toBe(2));
    expect(getList()).toBeDefined();
    await userEvent.click(accepts(c));
    await waitFor(() => expect(screen.queryByRole("article", { name: /Frontend developer/ })).toBeNull());
    expect(await screen.findByText("Added to applications")).toBeTruthy();
    expect(getInboxCount()).toBe(1);
    expect(document.activeElement).toBe(within(card(/Backend developer/)).getByRole("heading"));
    expect(calls(accept(1))[0][1]?.body).toBeUndefined();
    expect(getList()).toBeUndefined();
  });

  it("an accept that created an application reloads the list, so a twin card gets its flag", async () => {
    const twin = sug({ id: 2, job_title: "Backend developer", near: null });
    let n = 0;
    handlers[LIST] = () =>
      n++ === 0
        ? json(200, { items: [sug(), twin], pending_count: 2 })
        : json(200, {
            items: [{ ...twin, near: { id: 9, company: "Acme", job_name: "Backend developer", kind: "exact" } }],
            pending_count: 1,
          });
    handlers[accept(1)] = () => json(200, { ...sug({ status: "accepted" }), already_tracked: false });
    mount();
    const c = await screen.findByRole("article", { name: /Frontend developer/ });
    await userEvent.click(accepts(c));
    expect(await screen.findByText("You already track this: Acme - Backend developer")).toBeTruthy();
    expect(calls(LIST)).toHaveLength(2);
  });

  it("an accept that linked, and a dismiss, do not reload the list", async () => {
    handlers[LIST] = listOf(sug(), sug({ id: 2, job_title: "Backend developer" }));
    handlers[accept(1)] = () => json(200, { ...sug({ status: "accepted" }), already_tracked: true });
    handlers[dismiss(2)] = () => json(200, sug({ id: 2, status: "dismissed" }));
    mount();
    await userEvent.click(accepts(await screen.findByRole("article", { name: /Frontend developer/ })));
    await screen.findByText("Already in your applications");
    await userEvent.click(within(card(/Backend developer/)).getByRole("button", { name: "Dismiss" }));
    await screen.findByRole("heading", { name: "Nothing to review" });
    expect(calls(LIST)).toHaveLength(1);
  });

  it("accept of a job already in the applications says so", async () => {
    handlers[LIST] = listOf(sug());
    handlers[accept(1)] = () => json(200, { ...sug({ status: "accepted" }), already_tracked: true });
    mount();
    const c = await screen.findByRole("article", { name: /Frontend developer/ });
    await userEvent.click(accepts(c));
    expect(await screen.findByText("Already in your applications")).toBeTruthy();
    expect(screen.queryByText("Added to applications")).toBeNull();
  });

  it("removing the last card while an earlier one remains focuses the previous card", async () => {
    handlers[LIST] = listOf(sug(), sug({ id: 2, job_title: "Backend developer" }));
    handlers[dismiss(2)] = () => json(200, sug({ id: 2, status: "dismissed" }));
    mount();
    const c = await screen.findByRole("article", { name: /Backend developer/ });
    await userEvent.click(within(c).getByRole("button", { name: "Dismiss" }));
    await waitFor(() => expect(screen.queryByRole("article", { name: /Backend developer/ })).toBeNull());
    expect(document.activeElement).toBe(within(card(/Frontend developer/)).getByRole("heading"));
  });

  it("a dismiss after an accept leaves the applications list alone", async () => {
    handlers[LIST] = listOf(sug());
    handlers[dismiss(1)] = () => json(200, sug({ status: "dismissed" }));
    setList(undefined, { items: [], total: 0, nextOffset: 0 });
    mount();
    const c = await screen.findByRole("article", { name: /Frontend developer/ });
    await userEvent.click(within(c).getByRole("button", { name: "Dismiss" }));
    await screen.findByRole("heading", { name: "Nothing to review" });
    expect(getList()).toBeDefined();
  });

  it("dismissing the last card focuses the empty state", async () => {
    handlers[LIST] = listOf(sug());
    handlers[dismiss(1)] = () => json(200, sug({ status: "dismissed" }));
    mount();
    const c = await screen.findByRole("article", { name: /Frontend developer/ });
    await userEvent.click(within(c).getByRole("button", { name: "Dismiss" }));
    const empty = await screen.findByRole("heading", { name: "Nothing to review" });
    expect(await screen.findByText("Dismissed")).toBeTruthy();
    expect(document.activeElement).toBe(empty);
    expect(getInboxCount()).toBe(0);
  });

  it("an unmatched status change needs an application, same company first, and sends it", async () => {
    handlers[LIST] = listOf(sug({ type: "status_change", proposed_status: "interviewing" }));
    handlers[APPS] = () => json(200, { items: [app(1, "Globex"), app(2, "acme"), app(3, "Initech"), app(4, "ACME")], total: 4 });
    handlers[accept(1)] = () => json(200, sug({ status: "accepted" }));
    mount();
    const c = await screen.findByRole("article", { name: /Frontend developer/ });
    const select = (await within(c).findByLabelText("Application")) as HTMLSelectElement;
    await waitFor(() => expect(select.options.length).toBeGreaterThan(1));
    const describedBy = select.getAttribute("aria-describedby")?.split(" ") ?? [];
    expect(describedBy).toContain(within(c).getByRole("heading").id);
    expect(describedBy).toContain(accepts(c).getAttribute("aria-describedby"));
    expect([...select.options].filter((o) => o.value).map((o) => o.value)).toEqual(["2", "4", "1", "3"]);
    const button = accepts(c);
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.getAttribute("aria-describedby")).toBeTruthy();
    expect(document.getElementById(button.getAttribute("aria-describedby")!)?.textContent).toBe("Choose the application first.");
    await userEvent.click(button);
    expect(calls(accept(1))).toHaveLength(0);
    expect(within(c).queryByText(/most recent/)).toBeNull();

    await userEvent.selectOptions(select, "4");
    expect(button.getAttribute("aria-disabled")).toBeNull();
    await userEvent.click(button);
    await waitFor(() => expect(calls(accept(1))).toHaveLength(1));
    expect(JSON.parse(String(calls(accept(1))[0][1]?.body))).toEqual({ application_id: 4 });
    expect(await screen.findByText("Status updated")).toBeTruthy();
  });

  it.each(["new_application", "discovered_job"])("an accepted %s refreshes the picker's applications", async (type) => {
    handlers[LIST] = listOf(sug({ type }), sug({ id: 2, type: "status_change", proposed_status: "interviewing", job_title: "Backend developer" }));
    let n = 0;
    handlers[APPS] = () => json(200, { items: n++ === 0 ? [] : [app(10, "Acme")], total: n === 1 ? 0 : 1 });
    handlers[accept(1)] = () => json(200, { ...sug({ status: "accepted" }), already_tracked: false });
    mount();
    const c = await screen.findByRole("article", { name: /Frontend developer/ });
    await waitFor(() => expect(calls(APPS)).toHaveLength(1));
    await userEvent.click(accepts(c));
    const select = (await within(card(/Backend developer/)).findByLabelText("Application")) as HTMLSelectElement;
    await waitFor(() => expect([...select.options].map((o) => o.value)).toContain("10"));
  });

  it("accepting a status change does not refetch the picker's applications", async () => {
    handlers[LIST] = listOf(
      sug({ type: "status_change", proposed_status: "interviewing" }),
      sug({ id: 2, type: "status_change", proposed_status: "interviewing", job_title: "Backend developer" }),
    );
    handlers[APPS] = () => json(200, { items: [app(10, "Acme")], total: 1 });
    handlers[accept(1)] = () => json(200, { ...sug({ status: "accepted" }), already_tracked: false });
    mount();
    const c = await screen.findByRole("article", { name: /Frontend developer/ });
    const select = (await within(c).findByLabelText("Application")) as HTMLSelectElement;
    await waitFor(() => expect(select.options.length).toBeGreaterThan(1));
    await userEvent.selectOptions(select, "10");
    await userEvent.click(accepts(c));
    expect(await screen.findByText("Status updated")).toBeTruthy();
    await act(async () => {});
    expect(calls(APPS)).toHaveLength(1);
  });

  it("a count requested before a dismiss does not overwrite the lower count", async () => {
    let release!: (r: Response) => void;
    handlers[COUNT] = () => new Promise<Response>((r) => (release = r));
    handlers[LIST] = listOf(sug(), sug({ id: 2, job_title: "Backend developer" }));
    handlers[dismiss(1)] = () => json(200, sug({ status: "dismissed" }));
    const inFlight = refreshInboxCount();
    mount();
    const c = await screen.findByRole("article", { name: /Frontend developer/ });
    await waitFor(() => expect(getInboxCount()).toBe(2));
    await userEvent.click(within(c).getByRole("button", { name: "Dismiss" }));
    await waitFor(() => expect(getInboxCount()).toBe(1));
    release(json(200, { pending: 2 }));
    await inFlight;
    expect(getInboxCount()).toBe(1);
  });

  it("hints that the list is cut at 100 applications", async () => {
    handlers[LIST] = listOf(sug({ type: "status_change", proposed_status: "interviewing" }));
    handlers[APPS] = () => json(200, { items: [app(1, "Globex")], total: 150 });
    mount();
    expect(await screen.findByText("Showing your 100 most recent applications.")).toBeTruthy();
  });

  it("409 removes the card with the server's message and refreshes the count", async () => {
    handlers[LIST] = listOf(sug(), sug({ id: 2, job_title: "Backend developer" }));
    handlers[accept(1)] = () => json(409, { detail: "Already decided." });
    handlers[COUNT] = () => json(200, { pending: 1 });
    mount();
    const c = await screen.findByRole("article", { name: /Frontend developer/ });
    await userEvent.click(accepts(c));
    expect((await banner()).textContent).toContain("Already decided.");
    expect(screen.queryByRole("article", { name: /Frontend developer/ })).toBeNull();
    await waitFor(() => expect(calls(COUNT)).toHaveLength(1));
    expect(getInboxCount()).toBe(1);
  });

  it("404 on the suggestion removes the card", async () => {
    handlers[LIST] = listOf(sug());
    handlers[dismiss(1)] = () => json(404, { detail: "Suggestion not found." });
    mount();
    const c = await screen.findByRole("article", { name: /Frontend developer/ });
    await userEvent.click(within(c).getByRole("button", { name: "Dismiss" }));
    expect((await banner()).textContent).toContain("That suggestion is gone.");
    expect(screen.queryByRole("article")).toBeNull();
  });

  it("429 keeps the card and shows the retry message", async () => {
    handlers[LIST] = listOf(sug());
    handlers[accept(1)] = () => json(429, { detail: "Too many" }, { "Retry-After": "120" });
    mount();
    const c = await screen.findByRole("article", { name: /Frontend developer/ });
    await userEvent.click(accepts(c));
    expect((await banner()).textContent).toContain("Too many attempts. Try again in about 2 minutes.");
    expect(card(/Frontend developer/)).toBe(c);
    expect(accepts(c).getAttribute("aria-disabled")).toBeNull();
  });

  it("422 shows the server's detail and keeps the card", async () => {
    handlers[LIST] = listOf(sug());
    handlers[accept(1)] = () => json(422, { detail: "This suggestion cannot be accepted." });
    mount();
    const c = await screen.findByRole("article", { name: /Frontend developer/ });
    await userEvent.click(accepts(c));
    expect((await banner()).textContent).toContain("This suggestion cannot be accepted.");
    expect(card(/Frontend developer/)).toBe(c);
  });

  it("422 on a matched card whose application was deleted refetches, and the card comes back unmatched", async () => {
    handlers[LIST] = listOf(sug({ type: "status_change", proposed_status: "interviewing", application: { id: 7, company: "Acme", job_name: "Frontend developer", status: "applied" } }));
    handlers[accept(1)] = () => json(422, { detail: "Choose an application." });
    handlers[APPS] = () => json(200, { items: [app(1, "Acme")], total: 1 });
    mount();
    const c = await screen.findByRole("article", { name: /Frontend developer/ });
    expect(within(c).queryByLabelText("Application")).toBeNull();
    handlers[LIST] = listOf(sug({ type: "status_change", proposed_status: "interviewing" }));
    await userEvent.click(accepts(c));
    expect((await banner()).textContent).toContain("Choose an application.");
    await waitFor(() => expect(calls(LIST)).toHaveLength(2));
    expect(await within(card(/Frontend developer/)).findByLabelText("Application")).toBeTruthy();
  });

  it("404 on the application keeps the card and refetches", async () => {
    handlers[LIST] = listOf(sug({ type: "status_change", proposed_status: "interviewing" }));
    handlers[APPS] = () => json(200, { items: [app(1, "Acme")], total: 1 });
    handlers[accept(1)] = () => json(404, { detail: APPLICATION_GONE });
    mount();
    const c = await screen.findByRole("article", { name: /Frontend developer/ });
    const select = (await within(c).findByLabelText("Application")) as HTMLSelectElement;
    await waitFor(() => expect(select.options.length).toBe(2));
    await userEvent.selectOptions(select, "1");
    handlers[APPS] = () => json(200, { items: [], total: 0 });
    await userEvent.click(accepts(c));
    expect((await banner()).textContent).toContain("That application no longer exists. Pick another.");
    await waitFor(() => expect(calls(LIST)).toHaveLength(2));
    await waitFor(() => expect(calls(APPS)).toHaveLength(2));
    expect(card(/Frontend developer/)).toBeTruthy();
    await waitFor(() => expect((within(card(/Frontend developer/)).getByLabelText("Application") as HTMLSelectElement).options.length).toBe(1));
    expect(accepts(card(/Frontend developer/)).getAttribute("aria-disabled")).toBe("true");
  });

  it("disables the card's buttons while a decision is in flight", async () => {
    let release!: (r: Response) => void;
    handlers[LIST] = listOf(sug());
    handlers[accept(1)] = () => new Promise<Response>((r) => (release = r));
    mount();
    const c = await screen.findByRole("article", { name: /Frontend developer/ });
    await userEvent.click(accepts(c));
    expect(c.getAttribute("aria-busy")).toBe("true");
    expect(accepts(c).getAttribute("aria-disabled")).toBe("true");
    expect(within(c).getByRole("button", { name: "Dismiss" }).getAttribute("aria-disabled")).toBe("true");
    await userEvent.click(within(c).getByRole("button", { name: "Dismiss" }));
    expect(calls(dismiss(1))).toHaveLength(0);
    release(json(200, sug({ status: "accepted" })));
    await screen.findByRole("heading", { name: "Nothing to review" });
  });
});
