// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cacheVersion, clearCaches, clearDetail, detailStamp, getDetail, getList, listFresh, listStale, listStamp, onApplicationStored, onCachesCleared, patchList, replaceDetail, resetCaches, setDetail, setList, storeApplication } from "../src/lib/cache";
import { makeApp } from "./helpers/fake-api";
import { getInboxCount, setInboxCount } from "../src/lib/inbox-count";
import { deleteAccount, login, logout } from "../src/lib/auth";

const entry = { items: [], total: 0, nextOffset: 0 };
beforeEach(() => {
  clearCaches();
  vi.stubGlobal("location", { pathname: "/account", search: "", replace: vi.fn() });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("clearCaches empties lists and details, bumps the version and tells listeners", () => {
  setList(undefined, entry);
  setList("applied", entry);
  setDetail(1, { application: {} as never, interviews: null });
  const fn = vi.fn();
  const off = onCachesCleared(fn);
  const v = cacheVersion();
  clearCaches();
  expect([getList(), getList("applied"), getDetail(1)]).toEqual([undefined, undefined, undefined]);
  expect(cacheVersion()).toBe(v + 1);
  expect(fn).toHaveBeenCalledTimes(1);
  off();
  clearCaches();
  expect(fn).toHaveBeenCalledTimes(1);
});

it("clearDetail drops one detail, keeps the lists and other details, and tells listeners which id", () => {
  setList(undefined, entry);
  setDetail(1, { application: {} as never, interviews: null });
  setDetail(2, { application: {} as never, interviews: null });
  const fn = vi.fn();
  const off = onCachesCleared(fn);
  const v = cacheVersion();
  const stamp1 = detailStamp(1);
  clearDetail(1);
  expect(getDetail(1)).toBeUndefined();
  expect(getDetail(2)).toBeDefined();
  expect(getList()).toBe(entry);
  expect(cacheVersion()).toBe(v); // the lists' version is untouched: in-flight list responses stay valid
  expect(detailStamp(1)).toBe(stamp1 + 1);
  expect(detailStamp(2)).toBe(0);
  expect(fn).toHaveBeenCalledWith(1);
  clearCaches();
  expect(fn.mock.lastCall).toEqual([]); // a full clear names no id
  off();
});

it.each([
  ["login", () => login("a@b.ph", "x")],
  ["logout", () => logout()],
  ["deleteAccount", () => deleteAccount("x")],
])("%s clears the caches", async (_n, run) => {
  vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(JSON.stringify({ detail: "ok" }), { status: 200 }));
  setList(undefined, entry);
  await run();
  expect(getList()).toBeUndefined();
});

it("replaceDetail swaps the entry before listeners run, bumps only that id's stamp, and keeps the lists", () => {
  setList(undefined, entry);
  const before = { application: { id: 1 } as never, interviews: null };
  const after = { application: { id: 1 } as never, interviews: { items: [], total: 0 } };
  setDetail(1, before);
  const v = cacheVersion();
  const stamp = detailStamp(1);
  const seen: unknown[] = [];
  const off = onCachesCleared((id) => seen.push([id, getDetail(1)]));
  replaceDetail(1, after);
  expect(seen).toEqual([[1, after]]); // atomic: the listener already finds the replacement
  expect(detailStamp(1)).toBe(stamp + 1);
  expect(cacheVersion()).toBe(v);
  expect(getList()).toBe(entry);
  off();
});

// ---- status change: patchList (PR #23 review item 1) ----
// makeApp(n) is created n minutes after a fixed time, so a higher id is newer (listed first).
const app = (id: number, status: "applied" | "offered" | "saved" | "screening" | "interviewing", rest = {}) => makeApp(id, { status, ...rest });
const ids = (e: { items: { id: number }[] } | undefined) => e?.items.map((a) => a.id);

it("patchList, all: replaces a held row in place (order, total and cursor unchanged); a row it does not hold drops a partly loaded list only", () => {
  const e = { items: [app(3, "applied"), app(2, "applied"), app(1, "applied")], total: 10, nextOffset: 3 };
  const out = patchList("all", e, app(2, "offered"), "applied")!;
  expect(ids(out)).toEqual([3, 2, 1]);
  expect(out.items[1].status).toBe("offered");
  expect([out.total, out.nextOffset]).toEqual([10, 3]);
  expect(patchList("all", e, app(9, "offered"), "applied")).toBeUndefined();
  const complete = { ...e, total: 3 };
  expect(patchList("all", complete, app(9, "offered"), "applied")).toBe(complete);
});

it("patchList is not idempotent: the same patch applied twice drops an incomplete list of the old status", () => {
  // Review round 3, finding 6. The list epoch (listFresh/listStamp) is what keeps a list from being patched twice.
  const e = { items: [app(3, "applied"), app(2, "applied"), app(1, "applied")], total: 52, nextOffset: 50 };
  const once = patchList("applied", e, app(2, "offered"), "applied")!;
  expect(ids(once)).toEqual([3, 1]);
  expect([once.total, once.nextOffset]).toEqual([51, 49]);
  expect(patchList("applied", once, app(2, "offered"), "applied")).toBeUndefined();
});

it("patchList, old status holding the row: removed, total - 1, nextOffset - 1", () => {
  const e = { items: [app(3, "applied"), app(2, "applied"), app(1, "applied")], total: 10, nextOffset: 3 };
  const out = patchList("applied", e, app(2, "offered"), "applied")!;
  expect(ids(out)).toEqual([3, 1]);
  expect([out.total, out.nextOffset]).toEqual([9, 2]);
});

it("patchList, old status not holding the row: an incomplete list is dropped (the server count may already exclude it); a complete one is unchanged", () => {
  const e = { items: [app(30, "applied"), app(29, "applied")], total: 10, nextOffset: 2 };
  expect(patchList("applied", e, app(5, "offered"), "applied")).toBeUndefined();
  const complete = { items: [app(30, "applied"), app(29, "applied")], total: 2, nextOffset: 2 };
  expect(patchList("applied", complete, app(5, "offered"), "applied")).toBe(complete);
});

it("patchList, new status not holding the row: dropped, complete or not (the client never works out a position)", () => {
  const complete = { items: [app(9, "offered"), app(7, "offered")], total: 2, nextOffset: 2 };
  expect(patchList("offered", complete, app(8, "offered"), "applied")).toBeUndefined();
  expect(patchList("offered", complete, app(1, "offered"), "applied")).toBeUndefined();
  const more = { items: [app(9, "offered"), app(7, "offered")], total: 6, nextOffset: 2 };
  expect(patchList("offered", more, app(8, "offered"), "applied")).toBeUndefined();
  expect(patchList("offered", more, app(3, "offered"), "applied")).toBeUndefined();
});

it("patchList, new status already holding the row: replaced in place, no count change (never inserted twice)", () => {
  const e = { items: [app(9, "offered"), app(8, "offered", { company: "Old" }), app(7, "offered")], total: 6, nextOffset: 3 };
  const out = patchList("offered", e, app(8, "offered"), "applied")!;
  expect(ids(out)).toEqual([9, 8, 7]);
  expect(out.items[1].company).toBe("Company 8");
  expect([out.total, out.nextOffset]).toEqual([6, 3]);
});

it("finding 4: a status list holding the row under another status loses it, whatever `from` says", () => {
  setList("applied", { items: [app(8, "applied"), app(7, "applied"), app(6, "applied")], total: 3, nextOffset: 3 });
  // Another tab moved 7 to screening; this tab's detail says screening and changes it to interviewing.
  storeApplication(app(7, "interviewing"), "screening");
  expect(ids(getList("applied"))).toEqual([8, 6]);
  expect([getList("applied")!.total, getList("applied")!.nextOffset]).toEqual([2, 2]);
});

it("patchList applied twice changes no count twice", () => {
  const lists = {
    all: { items: [app(9, "applied"), app(8, "applied")], total: 2, nextOffset: 2 },
    applied: { items: [app(9, "applied"), app(8, "applied")], total: 2, nextOffset: 2 },
    offered: { items: [app(10, "offered")], total: 1, nextOffset: 1 },
  };
  const row = app(8, "offered");
  for (const key of ["all", "applied"] as const) {
    const once = patchList(key, lists[key], row, "applied")!;
    expect(patchList(key, once, row, "applied")).toEqual(once);
  }
  expect(patchList("offered", lists.offered, row, "applied")).toBeUndefined(); // the row joins: dropped
});

it("patchList, a list for another status is unchanged", () => {
  const e = { items: [app(4, "saved")], total: 1, nextOffset: 1 };
  expect(patchList("saved", e, app(2, "offered"), "applied")).toBe(e);
});

it("storeApplication patches every list and the detail before its listeners run, and clears nothing", () => {
  setList(undefined, { items: [app(2, "applied"), app(1, "applied")], total: 2, nextOffset: 2 });
  setList("applied", { items: [app(2, "applied"), app(1, "applied")], total: 2, nextOffset: 2 });
  setList("offered", { items: [], total: 0, nextOffset: 0 });
  setList("saved", entry);
  setDetail(2, { application: app(2, "applied"), interviews: { items: [], total: 0 } });
  const v = cacheVersion();
  const stamp = detailStamp(2);
  const cleared = vi.fn();
  const offC = onCachesCleared(cleared);
  const seen: unknown[] = [];
  const off = onApplicationStored((a) => seen.push([a.id, ids(getList()), ids(getList("applied")), ids(getList("offered")), getDetail(2)?.application.status]));
  storeApplication(app(2, "offered"), "applied");
  expect(seen).toEqual([[2, [2, 1], [1], undefined, "offered"]]);
  expect(getList("saved")).toBe(entry);
  expect(getDetail(2)?.interviews).toEqual({ items: [], total: 0 });
  expect(cacheVersion()).toBe(v);
  expect(detailStamp(2)).toBe(stamp);
  expect(cleared).not.toHaveBeenCalled();
  off();
  offC();
});

// ---- sorted lists ----
const byStatus = { sort: "status", order: "asc" } as const;
const byCompany = { sort: "company", order: "asc" } as const;
const byUpdated = { sort: "updated_at", order: "desc" } as const;
const two = () => ({ items: [app(2, "applied"), app(1, "applied")], total: 2, nextOffset: 2 });

it("each sort and order of a filter is its own cached list", () => {
  const e = two();
  setList("applied", e, byCompany);
  expect(getList("applied", byCompany)).toBe(e);
  expect(getList("applied")).toBeUndefined();
});

it("a status change under a status sort drops the list", () => {
  setList(undefined, two(), byStatus);
  storeApplication(app(2, "offered"), "applied");
  expect(getList(undefined, byStatus)).toBeUndefined();
});

it("a change that does not touch the sort value keeps the row in place; one that does drops the list", () => {
  setList(undefined, two(), byCompany);
  setList(undefined, two(), byUpdated);
  storeApplication(app(2, "offered", { updated_at: "2026-10-02T00:00:00Z" }), "applied");
  expect(ids(getList(undefined, byCompany))).toEqual([2, 1]);
  expect(getList(undefined, byCompany)?.items[0].status).toBe("offered");
  expect(getList(undefined, byUpdated)).toBeUndefined();
});

it("a date filled by a status change drops the date-sorted list and the company-sorted list (its tie-break)", () => {
  const saved = () => ({ items: [app(2, "saved", { date_applied: null })], total: 1, nextOffset: 1 });
  setList(undefined, saved());
  setList(undefined, saved(), byCompany);
  storeApplication(app(2, "applied"), "saved");
  expect(getList()).toBeUndefined();
  expect(getList(undefined, byCompany)).toBeUndefined();
});

it("a row a partly loaded All list does not hold may move into its loaded rows: the list is dropped; a complete one is unchanged", () => {
  // A saved row beyond the cursor (undated, so last) becomes applied and gets a date: it now sorts first.
  const partly = { items: [app(30, "applied"), app(29, "applied")], total: 3, nextOffset: 2 };
  const complete = two();
  setList(undefined, partly);
  setList(undefined, complete, byCompany);
  storeApplication(app(5, "applied"), "saved");
  expect(getList()).toBeUndefined();
  expect(getList(undefined, byCompany)).toBe(complete);
});

it("the follow_up list has no sort and is never patched or dropped", () => {
  const e = two();
  setList("follow_up", e, byStatus);
  storeApplication(app(2, "offered"), "applied");
  expect(getList("follow_up")).toBe(e);
  expect(listStale("follow_up", byCompany)).toBe(true);
});

// ---- the follow-up list is dropped, never patched ----
const followEntry = { items: [{ ...app(5, "applied"), follow_up: { idle_days: 9, last_activity: "applied" as const } }], total: 1, nextOffset: 1 };
const withFollowUp = () => {
  setList("follow_up", followEntry);
  setList("applied", { items: [app(5, "applied"), app(4, "applied")], total: 2, nextOffset: 2 });
};

it("the follow_up list has its own key", () => {
  withFollowUp();
  expect(getList("follow_up")).toBe(followEntry);
  expect(getList("applied")).not.toBe(followEntry);
  expect(getList()).toBeUndefined();
});

it("clearCaches and resetCaches drop the follow_up list", () => {
  withFollowUp();
  clearCaches();
  expect(getList("follow_up")).toBeUndefined();
  withFollowUp();
  resetCaches();
  expect(getList("follow_up")).toBeUndefined();
});

it("storeApplication keeps the follow_up list, marks it stale, never patches it, and still patches the applied list as before", () => {
  withFollowUp();
  const stamp = listStamp();
  storeApplication(app(5, "offered"), "applied");
  expect(getList("follow_up")).toBe(followEntry); // the same object: not patched
  expect(listStale("follow_up")).toBe(true);
  expect(ids(getList("applied"))).toEqual([4]);
  expect([getList("applied")!.total, getList("applied")!.nextOffset]).toEqual([1, 1]);
  expect(listFresh(stamp)).toBe(false);
});

it("a status change on a row the follow_up list does not hold also keeps it, stale and unpatched", () => {
  withFollowUp();
  storeApplication(app(99, "offered"), "saved");
  expect(getList("follow_up")).toBe(followEntry);
  expect(listStale("follow_up")).toBe(true);
});

it("a follow_up list that is not cached is not marked stale", () => {
  storeApplication(app(99, "offered"), "saved");
  clearDetail(5);
  expect(listStale("follow_up")).toBe(false);
});

it.each([
  ["clearDetail", () => clearDetail(5)],
  ["replaceDetail", () => replaceDetail(5, { application: app(5, "applied"), interviews: { items: [], total: 0 } })],
])("%s keeps the follow_up list stale and unpatched, keeps the other lists, and refuses a list page requested before", (_n, run) => {
  withFollowUp();
  const stamp = listStamp();
  const fn = vi.fn();
  const off = onCachesCleared((id) => fn(id, getList("follow_up"), listStale("follow_up")));
  run();
  expect(getList("follow_up")).toBe(followEntry);
  expect(fn).toHaveBeenCalledWith(5, followEntry, true); // marked before the listeners run
  expect(ids(getList("applied"))).toEqual([5, 4]);
  expect(listStale("applied")).toBe(false);
  expect(listFresh(stamp)).toBe(false);
  expect(listFresh(listStamp())).toBe(true);
  off();
});

it("setList clears the stale mark, and so do clearCaches and resetCaches", () => {
  withFollowUp();
  clearDetail(5);
  expect(listStale("follow_up")).toBe(true);
  setList("follow_up", followEntry);
  expect(listStale("follow_up")).toBe(false);
  clearDetail(5);
  clearCaches();
  expect(listStale("follow_up")).toBe(false);
  withFollowUp();
  clearDetail(5);
  resetCaches();
  expect(listStale("follow_up")).toBe(false);
  withFollowUp(); // a new entry after a clear starts fresh
  expect(listStale("follow_up")).toBe(false);
});

it("resetCaches forgets the inbox count", () => {
  setInboxCount(3);
  resetCaches();
  expect(getInboxCount()).toBeNull();
});
