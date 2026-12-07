// @vitest-environment jsdom
import { act, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ApplicationDetail } from "../src/app/(app)/applications/(ledger)/[id]/detail";
import { ApplicationsScreen } from "../src/app/(app)/applications/(ledger)/screen";
import { ANNOUNCE_MS, useApplicationList } from "../src/app/(app)/applications/(ledger)/use-list";
import { ToastProvider } from "../src/components/toast";
import { changeStatus } from "../src/lib/api";
import { clearCaches, forgetLoaded, getList } from "../src/lib/cache";
import { STATUSES } from "../src/lib/types";
import { type Fake, installFake, json, makeApp } from "./helpers/fake-api";

let search = "";
let params: { id?: string } = {};
const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace }),
  useParams: () => params,
  useSearchParams: () => new URLSearchParams(search),
  usePathname: () => "/applications",
}));

let fake: Fake;
beforeEach(() => {
  clearCaches();
  search = "";
  params = {};
  replace.mockClear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const setup = (count: number, make: (id: number) => Partial<ReturnType<typeof makeApp>> = () => ({})) => {
  fake = installFake({ apps: Array.from({ length: count }, (_, i) => makeApp(i + 1, make(i + 1))), interviews: [] });
};
const ui = () => (
  <ToastProvider>
    <ApplicationsScreen>{null}</ApplicationsScreen>
  </ToastProvider>
);
const mount = () => render(ui());
const rowLinks = () => within(screen.getByRole("list", { name: "Applications" })).getAllByRole("link");
const status = () => screen.getAllByRole("status")[0];

it("first request is one page of 50 and shows Load more with 120 rows", async () => {
  setup(120);
  mount();
  await screen.findByRole("list", { name: "Applications" });
  expect(rowLinks()).toHaveLength(50);
  expect(fake.calls[0].path).toBe("/applications?limit=50&offset=0&sort=date_applied&order=desc");
  expect(screen.getByRole("button", { name: "Load more" })).toBeTruthy();
}, 15_000);

it("Load more appends the next page, announces it, focuses the first new row; hidden at the end", async () => {
  setup(120);
  mount();
  await screen.findByRole("list", { name: "Applications" });
  await userEvent.click(screen.getByRole("button", { name: "Load more" }));
  await waitFor(() => expect(rowLinks()).toHaveLength(100));
  expect(fake.calls.at(-1)!.path).toBe("/applications?limit=50&offset=50&sort=date_applied&order=desc");
  expect(status().textContent).toBe("50 more applications loaded");
  // newest first: ids 120..71 on page 1, so the first new row is id 70
  expect(document.activeElement).toBe(rowLinks()[50]);
  expect(rowLinks()[50].getAttribute("href")).toBe("/applications/70");
  await userEvent.click(screen.getByRole("button", { name: "Load more" }));
  await waitFor(() => expect(rowLinks()).toHaveLength(120));
  expect(status().textContent).toBe("20 more applications loaded");
  expect(screen.queryByRole("button", { name: "Load more" })).toBeNull();
});

it("de-duplicates by id when a row shifts between pages", async () => {
  setup(60);
  mount();
  await screen.findByRole("list", { name: "Applications" });
  // A newer row appears on the server: page 2 now repeats the last row of page 1.
  fake.db.apps.push(makeApp(61));
  await userEvent.click(screen.getByRole("button", { name: "Load more" }));
  await waitFor(() => expect(rowLinks().length).toBeGreaterThan(50));
  const hrefs = rowLinks().map((l) => l.getAttribute("href"));
  expect(new Set(hrefs).size).toBe(hrefs.length);
  expect(rowLinks()).toHaveLength(60);
});

it("a Load more page of only duplicates stops offering Load more and revalidates page 1", async () => {
  setup(120);
  mount();
  await screen.findByRole("list", { name: "Applications" });
  // Rows were inserted elsewhere: offset 50 now holds only rows this tab already shows.
  const seen = [...fake.db.apps].reverse().slice(0, 50);
  fake.on("GET", /offset=50/, () => json(200, { items: seen, total: 120, limit: 50, offset: 50 }));
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  fake.on("GET", /offset=0/, async () => {
    await gate;
    return json(200, { items: seen, total: 120, limit: 50, offset: 0 });
  });
  await userEvent.click(screen.getByRole("button", { name: "Load more" }));
  await waitFor(() => expect(fake.callsTo("GET", /offset=0/)).toHaveLength(2)); // page 1 again
  expect(screen.queryByRole("button", { name: "Load more" })).toBeNull(); // no dead button meanwhile
  expect(rowLinks()).toHaveLength(50);
  release();
  // Fresh page 1: Load more is back and asks for the real next page.
  await userEvent.click(await screen.findByRole("button", { name: "Load more" }));
  await waitFor(() => expect(rowLinks()).toHaveLength(100));
});

it("the next offset counts the rows the server sent, not the rows left after de-duplication", async () => {
  setup(60);
  mount();
  await screen.findByRole("list", { name: "Applications" });
  fake.db.apps.push(makeApp(61)); // page 2 now starts with a row already shown
  await userEvent.click(screen.getByRole("button", { name: "Load more" }));
  await waitFor(() => expect(rowLinks()).toHaveLength(60));
  // offset 50 + 11 rows sent = 61 = total: nothing left to load, so no button that would loop
  expect(screen.queryByRole("button", { name: "Load more" })).toBeNull();
});

it("a Load more failure keeps the loaded rows and offers a retry that works", async () => {
  setup(80);
  mount();
  await screen.findByRole("list", { name: "Applications" });
  fake.failNext("GET", /offset=50/);
  await userEvent.click(screen.getByRole("button", { name: "Load more" }));
  const alert = (await screen.findByText("Couldn't load more applications.")).closest<HTMLElement>('[role="alert"]')!;
  expect(rowLinks()).toHaveLength(50);
  await userEvent.click(within(alert).getByRole("button", { name: "Retry" }));
  await waitFor(() => expect(rowLinks()).toHaveLength(80));
  expect(screen.queryByText("Couldn't load more applications.")).toBeNull();
});

it("a double click on Load more sends one request", async () => {
  setup(120);
  mount();
  await screen.findByRole("list", { name: "Applications" });
  const btn = screen.getByRole("button", { name: "Load more" });
  await act(async () => {
    btn.click();
    btn.click();
  });
  await waitFor(() => expect(rowLinks()).toHaveLength(100));
  expect(fake.callsTo("GET", /offset=50/)).toHaveLength(1);
});

it.each(STATUSES)("status %s requests the server filter and shows only that status", async (s) => {
  setup(9, (id) => ({ status: STATUSES[id - 1] }));
  search = `status=${s}`;
  mount();
  await screen.findByRole("list", { name: "Applications" });
  expect(rowLinks()).toHaveLength(1);
  expect(fake.calls[0].path).toBe(`/applications?limit=50&offset=0&status=${s}&sort=date_applied&order=desc`);
});

it("empty versus no-match come from total and the active filter", async () => {
  setup(0);
  mount();
  expect(await screen.findByText("No applications yet.")).toBeTruthy();
  expect(screen.queryByText("No applications with this status.")).toBeNull();
  expect(fake.calls).toHaveLength(1); // no second request to learn an overall total
});

it("a status filter with no rows is no-match even when other statuses exist", async () => {
  setup(3);
  search = "status=ghosted";
  mount();
  expect(await screen.findByText("No applications with this status.")).toBeTruthy();
  expect(screen.queryByText("No applications yet.")).toBeNull();
  expect(fake.calls).toHaveLength(1);
});

it("Add links carry ?status=", async () => {
  setup(0);
  search = "status=applied";
  mount();
  await screen.findByText("No applications with this status.");
  expect(screen.getAllByRole("link", { name: "Add application" })[0].getAttribute("href")).toBe("/applications/new?status=applied");
});

it("a cached filter shows at once while page 1 refetches, then the fresh rows replace it", async () => {
  setup(3);
  const first = mount();
  await screen.findByRole("list", { name: "Applications" });
  first.unmount();
  fake.db.apps.push(makeApp(4));
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  fake.on("GET", /^\/applications\?/, async () => {
    await gate;
    return json(200, { items: [...fake.db.apps].reverse(), total: 4, limit: 50, offset: 0 });
  });
  mount();
  expect(rowLinks()).toHaveLength(3); // stale rows, no skeleton
  expect(status().textContent).toBe("");
  release();
  await waitFor(() => expect(rowLinks()).toHaveLength(4));
});

it("a failed background refresh keeps the cached rows and says so", async () => {
  setup(3);
  const first = mount();
  await screen.findByRole("list", { name: "Applications" });
  first.unmount();
  fake.failNext("GET", /^\/applications\?/);
  mount();
  expect(await screen.findByText("Couldn't refresh the list. Showing the last loaded rows.")).toBeTruthy();
  expect(rowLinks()).toHaveLength(3);
});

it("a first-load failure shows Retry, and Retry recovers", async () => {
  setup(3);
  fake.failNext("GET", /^\/applications\?/);
  mount();
  const alert = (await screen.findByText("Couldn't load applications.")).closest<HTMLElement>('[role="alert"]')!;
  await userEvent.click(within(alert).getByRole("button", { name: "Retry" }));
  expect(await screen.findByRole("list", { name: "Applications" })).toBeTruthy();
});

it("clearing the caches (a write) empties every filter and refetches the current one", async () => {
  setup(3);
  mount();
  await screen.findByRole("list", { name: "Applications" });
  fake.db.apps.push(makeApp(4));
  act(() => clearCaches());
  await waitFor(() => expect(rowLinks()).toHaveLength(4));
  expect(fake.callsTo("GET", /^\/applications\?/)).toHaveLength(2);
});

it("a response that arrives after a cache clear does not repopulate the cache", async () => {
  setup(3);
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const stale = { items: [makeApp(1)], total: 1, limit: 50, offset: 0 };
  fake.on("GET", /^\/applications\?/, async () => (await gate, json(200, stale)));
  mount();
  act(() => clearCaches()); // a write happened while the first request was in flight
  release();
  await waitFor(() => expect(rowLinks()).toHaveLength(3)); // the refetch, not the stale 1-row page
});

it("a page-1 response landing in the same tick as a cache clear is neither stored nor shown", async () => {
  setup(3);
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  fake.on("GET", /^\/applications\?/, async () => (await gate, json(200, { items: [makeApp(1)], total: 1, limit: 50, offset: 0 })));
  mount();
  await act(async () => {
    clearCaches();
    release();
    await gate;
  });
  await waitFor(() => expect(rowLinks()).toHaveLength(3));
  expect(getList()?.total).toBe(3);
});

it("a Load more response landing in the same tick as a cache clear is neither stored nor shown", async () => {
  setup(120);
  mount();
  await screen.findByRole("list", { name: "Applications" });
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  fake.on("GET", /offset=50/, async () => (await gate, json(200, { items: [makeApp(500)], total: 121, limit: 50, offset: 50 })));
  await userEvent.click(screen.getByRole("button", { name: "Load more" }));
  await act(async () => {
    clearCaches();
    release();
    await gate;
  });
  await waitFor(() => expect(fake.callsTo("GET", /offset=0/)).toHaveLength(2));
  await waitFor(() => expect(getList()?.items).toHaveLength(50));
  expect(getList()?.items.some((a) => a.id === 500)).toBe(false);
  expect(screen.queryByRole("link", { name: /Company 500/ })).toBeNull();
});

it("changing the filter while Load more is running drops the late page", async () => {
  setup(120);
  const { rerender } = mount();
  await screen.findByRole("list", { name: "Applications" });
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  fake.on("GET", /offset=50&?$/, async () => (await gate, json(200, { items: [makeApp(500)], total: 120, limit: 50, offset: 50 })));
  await userEvent.click(screen.getByRole("button", { name: "Load more" }));
  search = "status=applied";
  rerender(ui());
  await waitFor(() => expect(fake.callsTo("GET", /status=applied/)).toHaveLength(1));
  await act(async () => {
    release();
    await gate;
  });
  await waitFor(() => expect(rowLinks()).toHaveLength(50));
  expect(screen.queryByRole("link", { name: /Company 500/ })).toBeNull();
  expect(getList("applied")?.items.some((a) => a.id === 500)).toBe(false);
  expect(getList()?.items.some((a) => a.id === 500)).toBe(false);
});

it("Load more is disabled while a cached tab is refreshing", async () => {
  setup(80);
  const first = mount();
  await screen.findByRole("list", { name: "Applications" });
  first.unmount();
  fake.on("GET", /^\/applications\?/, () => new Promise<Response>(() => {}));
  mount();
  expect((screen.getByRole("button", { name: "Load more" }) as HTMLButtonElement).disabled).toBe(true);
});

it("the persistent status region says Loading applications while loading", async () => {
  setup(3);
  mount();
  expect(status().textContent).toBe("Loading applications");
  await screen.findByRole("list", { name: "Applications" });
  expect(status().textContent).toBe("");
});

it("the focus setter is stable, so the screen's focus effect runs once per focus request", async () => {
  setup(120);
  const { result, rerender } = renderHook(() => useApplicationList(undefined));
  const first = result.current.clearFocus;
  rerender();
  expect(result.current.clearFocus).toBe(first);
  // In the screen: one focus() for one Load more, none on later renders.
  const view = mount();
  await screen.findByRole("list", { name: "Applications" });
  const focus = vi.spyOn(HTMLElement.prototype, "focus");
  await userEvent.click(screen.getByRole("button", { name: "Load more" }));
  await waitFor(() => expect(document.activeElement).toBe(rowLinks()[50]));
  const rowFocus = () => focus.mock.instances.filter((el) => el === rowLinks()[50]).length;
  expect(rowFocus()).toBe(1);
  view.rerender(ui());
  view.rerender(ui());
  expect(rowFocus()).toBe(1);
});

// ---- the "N more applications loaded" message is said once ----
async function loadMoreOnce() {
  setup(120);
  const view = mount();
  await screen.findByRole("list", { name: "Applications" });
  await userEvent.click(screen.getByRole("button", { name: "Load more" }));
  await waitFor(() => expect(status().textContent).toBe("50 more applications loaded"));
  return view;
}

it("opening a row after Load more never re-announces the old message", async () => {
  const { rerender } = await loadMoreOnce();
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  fake.on("GET", /^\/applications\/70$/, async () => (await gate, json(200, fake.db.apps.find((a) => a.id === 70))));
  params = { id: "70" };
  rerender(ui());
  expect(status().textContent).toBe("Loading application");
  release();
  await waitFor(() => expect(fake.callsTo("GET", /interviews/)).toHaveLength(1));
  await act(async () => {}); // let the detail land
  expect(status().textContent).toBe("");
});

it("switching the status filter after Load more never re-announces the old message", async () => {
  const { rerender } = await loadMoreOnce();
  search = "status=applied";
  rerender(ui());
  expect(status().textContent).toBe("Loading applications");
  await waitFor(() => expect(fake.callsTo("GET", /status=applied/)).toHaveLength(1));
  await screen.findByRole("list", { name: "Applications" });
  expect(status().textContent).toBe("");
});

it("the message clears itself after it has been read out", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  await loadMoreOnce();
  act(() => vi.advanceTimersByTime(ANNOUNCE_MS));
  expect(status().textContent).toBe("");
});

// ---- waking-up line (P1) ----
const WAKE = "Starting up. This can take up to a minute the first time.";
const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

it("a first list load pending past 3 s shows the waking-up line, gone when it lands", async () => {
  setup(3);
  forgetLoaded(); // earlier tests in this file already loaded data in this module
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const real = fake.spy.getMockImplementation()!;
  fake.spy.mockImplementation(async (input, init) => (await gate, real(input, init)));
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  mount();
  await advance(2999);
  expect(screen.queryByText(WAKE)).toBeNull();
  await advance(1);
  expect(screen.getAllByText(WAKE)).toHaveLength(2); // one copy per layout; CSS displays one
  await act(async () => {
    release();
    await gate;
  });
  vi.useRealTimers();
  await screen.findByRole("list", { name: "Applications" });
  expect(screen.queryByText(WAKE)).toBeNull();
});

it("it also goes away when the first load fails", async () => {
  setup(3);
  forgetLoaded();
  let fail!: () => void;
  const gate = new Promise<void>((r) => (fail = r));
  fake.on("GET", /^\/applications\?/, async () => (await gate, json(500, { detail: "x" })));
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  mount();
  await advance(3000);
  expect(screen.getAllByText(WAKE)).toHaveLength(2);
  await act(async () => {
    fail();
    await gate;
  });
  expect(screen.queryByText(WAKE)).toBeNull();
  expect(screen.getByText("Couldn't load applications.")).toBeTruthy();
});

it("a cached list refreshing never shows the line", async () => {
  setup(3);
  const first = mount();
  await screen.findByRole("list", { name: "Applications" });
  first.unmount();
  fake.on("GET", /^\/applications\?/, () => new Promise<Response>(() => {}));
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  mount();
  await advance(10_000);
  expect(screen.queryByText(WAKE)).toBeNull();
});

it("rows never show a posting link, even when the row carries a job_url", async () => {
  setup(3, () => ({ job_url: "https://jobs.example.ph/dev" }));
  mount();
  await screen.findByRole("list", { name: "Applications" });
  expect(rowLinks()).toHaveLength(3);
  expect(screen.queryByText(/Open posting/)).toBeNull();
  expect(document.querySelector('a[href^="https://jobs.example.ph"]')).toBeNull();
});

// ---- sort (kept in the URL with the status filter) ----
const sortSelect = () => screen.queryByRole("combobox", { name: "Sort by" });

it("choosing Company replaces the URL, keeping the status", async () => {
  setup(3);
  search = "status=applied";
  mount();
  await screen.findByRole("list", { name: "Applications" });
  expect(sortSelect()).not.toBeNull();
  await userEvent.selectOptions(sortSelect()!, "company");
  expect(replace).toHaveBeenCalledWith("/applications?status=applied&sort=company&order=asc");
});

it("a URL with sort=company and no order reads A to Z and requests asc", async () => {
  setup(3);
  search = "sort=company";
  mount();
  await screen.findByRole("list", { name: "Applications" });
  expect(fake.calls[0].path).toBe("/applications?limit=50&offset=0&sort=company&order=asc");
  expect(screen.getByRole("button", { name: "Sort direction: A to Z" })).toBeTruthy();
});

it("a late-landing first replace keeps Applied and Company, and flipping the direction builds from both", async () => {
  setup(3);
  const view = mount();
  await screen.findByRole("list", { name: "Applications" });
  const statusBox = () => screen.getByRole("combobox", { name: "Status" }) as HTMLSelectElement;
  await userEvent.selectOptions(statusBox(), "applied");
  await userEvent.selectOptions(sortSelect()!, "company");
  search = "status=applied"; // only the first replace has landed
  view.rerender(ui());
  expect(statusBox().value).toBe("applied");
  expect((sortSelect() as HTMLSelectElement).value).toBe("company");
  await userEvent.click(screen.getByRole("button", { name: "Sort direction: A to Z" }));
  expect(replace).toHaveBeenLastCalledWith("/applications?status=applied&sort=company&order=desc");
});

it("changing the status keeps the sort", async () => {
  setup(3);
  search = "sort=company&order=asc";
  mount();
  await screen.findByRole("list", { name: "Applications" });
  await userEvent.selectOptions(screen.getByRole("combobox", { name: "Status" }), "applied");
  expect(replace).toHaveBeenCalledWith("/applications?status=applied&sort=company&order=asc");
});

it("the URL's sort is requested, and row, add and Show all links carry it", async () => {
  setup(2);
  search = "status=applied&sort=company&order=asc";
  mount();
  await screen.findByRole("list", { name: "Applications" });
  expect(fake.calls[0].path).toBe("/applications?limit=50&offset=0&status=applied&sort=company&order=asc");
  expect(rowLinks()[0].getAttribute("href")).toBe("/applications/2?status=applied&sort=company&order=asc");
  expect(screen.getAllByRole("link", { name: "Add application" })[0].getAttribute("href")).toBe("/applications/new?status=applied&sort=company&order=asc");
});

it("an empty filtered list's Show all keeps the sort", async () => {
  setup(2);
  search = "status=ghosted&sort=company&order=asc";
  mount();
  await screen.findByText("No applications with this status.");
  expect(screen.getByRole("link", { name: "Show all" }).getAttribute("href")).toBe("/applications?sort=company&order=asc");
});

it("the detail's links carry the sort", async () => {
  setup(1);
  search = "sort=company&order=asc";
  params = { id: "1" };
  render(
    <ToastProvider>
      <ApplicationsScreen>
        <ApplicationDetail />
      </ApplicationsScreen>
    </ToastProvider>,
  );
  const add = await screen.findAllByRole("link", { name: "Add interview" });
  expect(add[0].getAttribute("href")).toBe("/applications/1/interviews/new?sort=company&order=asc");
});

it("the follow-up view has no sort control", async () => {
  setup(1);
  const first = mount();
  await screen.findByRole("list", { name: "Applications" });
  expect(sortSelect()).not.toBeNull();
  first.unmount();
  search = "status=follow_up&sort=company";
  fake.on("GET", /follow_up=true/, () => json(200, { items: [], total: 0, limit: 50, offset: 0 }));
  mount();
  await screen.findByText("Nothing to follow up on right now.");
  expect(sortSelect()).toBeNull();
});

it("under a status sort a status change drops the list on screen, and it is refetched", async () => {
  setup(3);
  const byStatus = { sort: "status", order: "asc" } as const;
  const { result } = renderHook(() => useApplicationList(undefined, byStatus));
  await waitFor(() => expect(result.current.view.kind).toBe("ready"));
  const gets = () => fake.callsTo("GET", /sort=status/).length;
  const before = gets();
  expect(before).toBe(1);
  await act(() => changeStatus(1, "offered", "applied"));
  await waitFor(() => expect(gets()).toBe(before + 1));
  await waitFor(() => expect(result.current.view.kind === "ready" && result.current.view.items.find((a) => a.id === 1)?.status).toBe("offered"));
});

// ---- the two controls build their URLs from the last picked values (replace does not update `search` here) ----
const statusSelect = () => screen.getByRole("combobox", { name: "Status" });
const FINAL = "/applications?status=applied&sort=company&order=asc";

it("picking a status, then a sort before the first replace lands, keeps both", async () => {
  setup(3);
  mount();
  await screen.findByRole("list", { name: "Applications" });
  await userEvent.selectOptions(statusSelect(), "applied");
  await userEvent.selectOptions(sortSelect()!, "company");
  expect(replace).toHaveBeenLastCalledWith(FINAL);
});

it("picking a sort, then a status before the first replace lands, keeps both", async () => {
  setup(3);
  mount();
  await screen.findByRole("list", { name: "Applications" });
  await userEvent.selectOptions(sortSelect()!, "company");
  await userEvent.selectOptions(statusSelect(), "applied");
  expect(replace).toHaveBeenLastCalledWith(FINAL);
});

it("a late-landing first replace keeps both choices, and the next pick builds from both", async () => {
  setup(3);
  const view = mount();
  await screen.findByRole("list", { name: "Applications" });
  await userEvent.selectOptions(statusSelect(), "applied");
  await userEvent.selectOptions(sortSelect()!, "company");
  search = "status=applied"; // only the first replace has landed
  view.rerender(ui());
  expect((statusSelect() as HTMLSelectElement).value).toBe("applied");
  expect((sortSelect() as HTMLSelectElement).value).toBe("company");
  await userEvent.selectOptions(statusSelect(), "screening");
  expect(replace).toHaveBeenLastCalledWith("/applications?status=screening&sort=company&order=asc");
});

it("after an outside URL change (Back, a link), the next pick builds from the new URL", async () => {
  setup(3);
  const view = mount();
  await screen.findByRole("list", { name: "Applications" });
  search = "sort=updated_at";
  view.rerender(ui());
  await userEvent.selectOptions(statusSelect(), "applied");
  expect(replace).toHaveBeenLastCalledWith("/applications?status=applied&sort=updated_at");
});
