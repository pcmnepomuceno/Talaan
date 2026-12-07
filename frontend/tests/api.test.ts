// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  changeStatus,
  createApplication,
  createInterview,
  deleteApplication,
  deleteInterview,
  getInterview,
  getApplication,
  getApplications,
  getInterviews,
  lookupJobUrl,
  parseFilter,
  parseSort,
  listQs,
  listQsFromParams,
  parseId,
  parseStatus,
  updateApplication,
  updateInterview,
} from "../src/lib/api";
import { cacheVersion, clearCaches, getDetail, getList, listsSettled, onApplicationStored, onCachesCleared, setDetail, setList } from "../src/lib/cache";
import { ApiError } from "../src/lib/http";
import { MappingError, toApplicationInput } from "../src/lib/mappers";
import { SORT_KEYS } from "../src/lib/types";
import { type Fake, installFake, json, makeApp } from "./helpers/fake-api";

let fake: Fake;
beforeEach(() => {
  clearCaches();
  fake = installFake();
  vi.stubGlobal("location", { pathname: "/applications", search: "", replace: vi.fn() });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("getApplications: path, page size 50, offset and status filter", async () => {
  await getApplications();
  await getApplications("applied", 50);
  expect(fake.calls.map((c) => c.path)).toEqual([
    "/applications?limit=50&offset=0&sort=date_applied&order=desc",
    "/applications?limit=50&offset=50&status=applied&sort=date_applied&order=desc",
  ]);
});

it("getApplications sends the chosen sort and order, and neither for follow_up", async () => {
  fake.on("GET", /follow_up=true/, () => json(200, { items: [], total: 0, limit: 50, offset: 0 }));
  await getApplications("applied", 0, { sort: "company", order: "asc" });
  await getApplications("follow_up", 0, { sort: "company", order: "asc" });
  expect(fake.calls.map((c) => c.path)).toEqual([
    "/applications?limit=50&offset=0&status=applied&sort=company&order=asc",
    "/applications?limit=50&offset=0&follow_up=true",
  ]);
});

it("parseSort: unknown or missing values become the default (date applied, newest first)", () => {
  expect(parseSort(null, null)).toEqual({ sort: "date_applied", order: "desc" });
  expect(parseSort("created_at", "up")).toEqual({ sort: "date_applied", order: "desc" });
  expect(parseSort("company", "asc")).toEqual({ sort: "company", order: "asc" });
});

it("parseSort: a missing or invalid order means the key's natural direction", () => {
  expect(parseSort("company", undefined)).toEqual({ sort: "company", order: "asc" });
  expect(parseSort("status", undefined)).toEqual({ sort: "status", order: "asc" });
  expect(parseSort("status", null)).toEqual({ sort: "status", order: "asc" });
  expect(parseSort("updated_at", null)).toEqual({ sort: "updated_at", order: "desc" });
  expect(parseSort("company", "up")).toEqual({ sort: "company", order: "asc" });
});

it("listQs leaves out default values and keeps status", () => {
  expect(listQs(undefined, { sort: "date_applied", order: "desc" })).toBe("");
  expect(listQs("applied")).toBe("?status=applied");
  expect(listQs("applied", { sort: "company", order: "asc" })).toBe("?status=applied&sort=company&order=asc");
  expect(listQs("follow_up", { sort: "company", order: "desc" })).toBe("?status=follow_up&sort=company&order=desc");
  expect(listQs(undefined, { sort: "date_applied", order: "asc" })).toBe("?order=asc");
});

it("listQs writes order unless it is both the default and the key's natural direction", () => {
  expect(listQs(undefined, { sort: "updated_at", order: "desc" })).toBe("?sort=updated_at");
  expect(listQs(undefined, { sort: "updated_at", order: "asc" })).toBe("?sort=updated_at&order=asc");
  expect(listQs(undefined, { sort: "company", order: "asc" })).toBe("?sort=company&order=asc");
  expect(listQs(undefined, { sort: "company", order: "desc" })).toBe("?sort=company&order=desc");
  expect(listQs(undefined, { sort: "status", order: "asc" })).toBe("?sort=status&order=asc");
  expect(listQs(undefined, { sort: "status", order: "desc" })).toBe("?sort=status&order=desc");
});

it("listQs and parseSort round-trip all 8 sort and order combinations", () => {
  for (const sort of SORT_KEYS) {
    for (const order of ["asc", "desc"] as const) {
      const q = new URLSearchParams(listQs(undefined, { sort, order }));
      expect(parseSort(q.get("sort"), q.get("order"))).toEqual({ sort, order });
    }
  }
});

it("listQsFromParams: a server page's searchParams keep the filter and sort; repeated or unknown values are ignored", () => {
  expect(listQsFromParams({ status: "applied", sort: "company", order: "asc", x: "1" })).toBe("?status=applied&sort=company&order=asc");
  expect(listQsFromParams({ status: ["applied", "saved"], sort: "nope" })).toBe("");
});

it("getApplications returns the page's rows and the filtered total", async () => {
  const page = await getApplications("offered");
  expect(page.items.map((a) => a.id)).toEqual([2]);
  expect(page.total).toBe(1);
  expect((await getApplications()).items.map((a) => a.id)).toEqual([5, 4, 3, 2, 1]);
});

const followRow = (id: number, rest = {}) => ({ ...makeApp(id), idle_days: 12, last_activity: "applied", ...rest });

it("getApplications follow_up: sends follow_up=true and no days or status, and maps the follow-up part", async () => {
  fake.on("GET", /follow_up=true/, () => json(200, { items: [followRow(3), followRow(2, { idle_days: 9, last_activity: "interview" })], total: 2, limit: 50, offset: 0 }));
  const page = await getApplications("follow_up", 50);
  expect(fake.calls[0].path).toBe("/applications?limit=50&offset=50&follow_up=true");
  expect(fake.calls[0].path).not.toMatch(/days=|status=/);
  expect(page.items.map((a) => a.follow_up)).toEqual([
    { idle_days: 12, last_activity: "applied" },
    { idle_days: 9, last_activity: "interview" },
  ]);
  expect(page.items[0].company).toBe("Company 3");
});

it("getApplications follow_up rejects a row without the follow-up part; a normal list rows carry none", async () => {
  fake.on("GET", /follow_up=true/, () => json(200, { items: [makeApp(3)], total: 1, limit: 50, offset: 0 }));
  await expect(getApplications("follow_up")).rejects.toBeInstanceOf(MappingError);
  expect((await getApplications("applied")).items.every((a) => !("follow_up" in a))).toBe(true);
});

it.each([
  ["follow_up", "follow_up"],
  ["applied", "applied"],
  ["saved", "saved"],
  ["ghosted", "ghosted"],
  ["all", undefined],
  ["", undefined],
  ["Follow_up", undefined],
  ["follow-up", undefined],
  ["follow_up,applied", undefined],
  ["bogus", undefined],
  [null, undefined],
  [undefined, undefined],
])("parseFilter(%j) is %j", (raw, want) => {
  expect(parseFilter(raw)).toBe(want);
});
it("parseFilter accepts the nine statuses", () => {
  for (const s of ["saved", "applied", "screening", "interviewing", "offered", "accepted", "rejected", "withdrawn", "ghosted"]) expect(parseFilter(s)).toBe(s);
});

it("getApplication: 404 is null, other errors throw", async () => {
  expect((await getApplication(1))?.company).toBe("Pinagsama Tech");
  expect(await getApplication(999)).toBeNull();
  fake.failNext("GET", /^\/applications\/1$/, 500);
  await expect(getApplication(1)).rejects.toMatchObject({ status: 500 });
});

it("getApplication rejects an unknown enum instead of returning it", async () => {
  fake.on("GET", /^\/applications\/1$/, () => json(200, { ...fake.db.apps[0], status: "hired" }));
  await expect(getApplication(1)).rejects.toBeInstanceOf(MappingError);
});

it("getInterviews asks for 100 and is isolated from the application", async () => {
  const page = await getInterviews(1);
  expect(fake.calls[0].path).toBe("/applications/1/interviews?limit=100&offset=0");
  expect(page.items).toHaveLength(2);
  expect(page.total).toBe(2);
  fake.failNext("GET", /interviews/, 500);
  await expect(getInterviews(1)).rejects.toBeInstanceOf(ApiError);
  expect(await getApplication(1)).not.toBeNull();
  await expect(getInterviews(999)).rejects.toMatchObject({ status: 404 });
});

it("createApplication: POST with exactly the editable fields, returns the new id", async () => {
  const input = { ...toApplicationInput(makeApp(0)), job_name: "New", salary: null, date_applied: null };
  const id = await createApplication(input);
  const call = fake.calls.at(-1)!;
  expect([call.method, call.path]).toEqual(["POST", "/applications"]);
  const { job_url, ...rest } = input; // no posting URL: the key is not sent
  expect(job_url).toBeNull();
  expect(call.body).toEqual(rest);
  expect(fake.db.apps.find((a) => a.id === id)?.job_name).toBe("New");
});

it("updateApplication: PATCH sends only changed fields", async () => {
  const initial = toApplicationInput((await getApplication(1))!);
  await updateApplication(1, initial, { ...initial, status: "offered", salary: null });
  const call = fake.calls.at(-1)!;
  expect([call.method, call.path, call.body]).toEqual(["PATCH", "/applications/1", { status: "offered", salary: null }]);
});

it("deleteApplication: DELETE, and 404 counts as success", async () => {
  await deleteApplication(1);
  expect(fake.calls.at(-1)).toMatchObject({ method: "DELETE", path: "/applications/1" });
  await expect(deleteApplication(1)).resolves.toBeUndefined(); // already gone: the API answers 404
  fake.failNext("DELETE", /^\/applications\/2$/, 500);
  await expect(deleteApplication(2)).rejects.toMatchObject({ status: 500 });
});

it("writes clear the caches; a failed write does not", async () => {
  const entry = { items: [], total: 0, nextOffset: 0 };
  setList(undefined, entry);
  fake.failNext("DELETE", /^\/applications\/2$/, 500);
  await deleteApplication(2).catch(() => {});
  expect(getList()).toBe(entry);
  const initial = toApplicationInput(makeApp(1));
  await createApplication(initial);
  expect(getList()).toBeUndefined();
  setList(undefined, entry);
  await updateApplication(1, initial, { ...initial, company: "X" });
  expect(getList()).toBeUndefined();
  setList(undefined, entry);
  await deleteApplication(3);
  expect(getList()).toBeUndefined();
});

it("a write the server accepted clears the caches even when the response does not map", async () => {
  const entry = { items: [], total: 0, nextOffset: 0 };
  const initial = toApplicationInput(makeApp(1));
  fake.on("POST", /^\/applications$/, () => json(201, { ...makeApp(77), status: "hired" }));
  setList(undefined, entry);
  expect(await createApplication(initial)).toBe(77);
  expect(getList()).toBeUndefined();
  fake.on("PATCH", /^\/applications\/1$/, () => json(200, { ...makeApp(1), status: "hired" }));
  setList(undefined, entry);
  expect(await updateApplication(1, initial, { ...initial, company: "X" })).toBe(1);
  expect(getList()).toBeUndefined();
});

it("parseStatus falls back to undefined", () => {
  expect(parseStatus("offered")).toBe("offered");
  expect(parseStatus("bogus")).toBeUndefined();
  expect(parseStatus(null)).toBeUndefined();
});

it("parseId accepts canonical safe integers only", () => {
  expect(parseId("1")).toBe(1);
  expect(parseId("0")).toBe(0);
  for (const bad of ["01", "1.0", "1e3", "+1", " 1", "", "abc", "9007199254740993", "99999999999999999999"])
    expect(parseId(bad), bad).toBeNull();
});

// ---- interviews (F6) ----
const ivInput = { scheduled_at: "2026-11-20T23:30:00+08:00", mode: "online" as const, outcome: "pending" as const, interviewer: null, remarks: null };

it("createInterview: POST nested path, +08:00 body, resolves to the id only", async () => {
  const id = await createInterview(1, ivInput);
  const call = fake.callsTo("POST", /^\/applications\/1\/interviews$/)[0];
  expect(call.body).toEqual(ivInput);
  expect(fake.db.interviews.some((i) => i.id === id)).toBe(true);
  expect(typeof id).toBe("number");
});

it("updateInterview: flat PATCH with only changed fields; resolves to the id", async () => {
  const id = await updateInterview(1, 1, { ...ivInput }, { ...ivInput, outcome: "good" });
  expect(id).toBe(1);
  expect(fake.callsTo("PATCH", /^\/interviews\/1$/)[0].body).toEqual({ outcome: "good" });
});

it("deleteInterview: flat DELETE; 404 is success; other errors throw", async () => {
  await deleteInterview(1, 1);
  expect(fake.callsTo("DELETE", /^\/interviews\/1$/)).toHaveLength(1);
  await expect(deleteInterview(1, 999)).resolves.toBeUndefined();
  fake.failNext("DELETE", /^\/interviews\/2$/, 500);
  await expect(deleteInterview(1, 2)).rejects.toMatchObject({ status: 500 });
});

it("getInterview: 404 is null", async () => {
  expect((await getInterview(1))?.interviewer).toBe("Mark Rivera");
  expect(await getInterview(999)).toBeNull();
});

it("an accepted interview write clears the caches even when the response does not map", async () => {
  const cleared = vi.fn();
  const off = onCachesCleared(cleared);
  fake.on("POST", /interviews$/, () => json(201, { id: 55, mode: "phone", outcome: null }));
  expect(await createInterview(1, ivInput)).toBe(55);
  fake.on("PATCH", /^\/interviews\/1$/, () => json(200, { id: 1, mode: "phone", outcome: null }));
  expect(await updateInterview(1, 1, ivInput, { ...ivInput, outcome: "bad" })).toBe(1);
  expect(cleared).toHaveBeenCalledTimes(2);
  off();
});

it("a failed interview write leaves the caches alone; a 404 clears them", async () => {
  const entry = { items: [], total: 0, nextOffset: 0 };
  setList(undefined, entry);
  fake.failNext("PATCH", /^\/interviews\/1$/, 500);
  await updateInterview(1, 1, ivInput, { ...ivInput, outcome: "bad" }).catch(() => {});
  expect(getList()).toBe(entry);
  await expect(updateInterview(1, 999, ivInput, { ...ivInput, outcome: "bad" })).rejects.toMatchObject({ status: 404 });
  expect(getList()).toBeUndefined();
  setList(undefined, entry);
  await expect(createInterview(999, ivInput)).rejects.toMatchObject({ status: 404 });
  expect(getList()).toBeUndefined();
  setList(undefined, entry);
  await deleteInterview(1, 999); // already gone: the application may be gone too
  expect(getList()).toBeUndefined();
});

it.each([
  ["createInterview", () => createInterview(1, ivInput)],
  ["updateInterview", () => updateInterview(1, 1, ivInput, { ...ivInput, outcome: "bad" })],
  ["deleteInterview", () => deleteInterview(1, 1)],
])("%s clears only that application's detail: lists and other details survive", async (_n, write) => {
  const entry = { items: [], total: 0, nextOffset: 0 };
  setList(undefined, entry);
  setList("applied", entry);
  setDetail(1, { application: {} as never, interviews: null });
  setDetail(2, { application: {} as never, interviews: null });
  await write();
  expect(getList()).toBe(entry);
  expect(getList("applied")).toBe(entry);
  expect(getDetail(1)).toBeUndefined();
  expect(getDetail(2)).toBeDefined();
});

// ---- changeStatus: the fallbacks (PR #23 review round 2, finding 8) ----
/** True while a status write is in flight: listsSettled() does not resolve within one macrotask. */
const windowOpen = async () => {
  let done = false;
  void listsSettled().then(() => (done = true));
  await new Promise((r) => setTimeout(r, 0));
  return !done;
};
const cached = () => {
  setList(undefined, { items: [makeApp(1)], total: 1, nextOffset: 1 });
  setList("applied", { items: [makeApp(1)], total: 1, nextOffset: 1 });
  setDetail(1, { application: makeApp(1), interviews: { items: [], total: 0 } });
};

it("changeStatus: an accepted PATCH whose response does not map clears every cache and patches nothing", async () => {
  cached();
  const stored = vi.fn();
  const off = onApplicationStored(stored);
  const v = cacheVersion();
  fake.on("PATCH", /^\/applications\/1$/, () => json(200, { ...makeApp(1), status: "hired" }));
  await expect(changeStatus(1, "offered", "applied")).resolves.toBeUndefined();
  expect([getList(), getList("applied"), getDetail(1)]).toEqual([undefined, undefined, undefined]);
  expect(cacheVersion()).toBe(v + 1);
  expect(stored).not.toHaveBeenCalled();
  expect(await windowOpen()).toBe(false);
  off();
});

it("changeStatus: a 404 rejects with it and clears every cache", async () => {
  cached();
  fake.on("PATCH", /^\/applications\/1$/, () => json(404, { detail: "Application not found." }));
  await expect(changeStatus(1, "offered", "applied")).rejects.toMatchObject({ status: 404 });
  expect([getList(), getList("applied"), getDetail(1)]).toEqual([undefined, undefined, undefined]);
  expect(await windowOpen()).toBe(false);
});

it("changeStatus: a 500 rejects and leaves every cache as it was", async () => {
  cached();
  const before = [getList(), getList("applied"), getDetail(1)];
  fake.failNext("PATCH", /^\/applications\/1$/);
  await expect(changeStatus(1, "offered", "applied")).rejects.toMatchObject({ status: 500 });
  expect([getList(), getList("applied"), getDetail(1)]).toEqual(before);
  expect(await windowOpen()).toBe(false);
});

it("8a control: a GET whose 200 body read is aborted rejects as before: ApiError(0, \"Unexpected response\"), caches untouched", async () => {
  cached();
  const before = [getList(), getList("applied"), getDetail(1)];
  fake.on("GET", /^\/applications\/1$/, () => {
    const res = json(200, makeApp(1));
    res.json = () => Promise.reject(new DOMException("signal timed out", "TimeoutError"));
    return res;
  });
  const e = await getApplication(1).catch((x: unknown) => x);
  expect(e).toBeInstanceOf(ApiError);
  expect(e).toMatchObject({ status: 0, detail: "Unexpected response" });
  expect([getList(), getList("applied"), getDetail(1)]).toEqual(before);
});

it.each([502, 503, 504])("changeStatus: a gateway %i is no answer (the backend may still commit): every cache is cleared", async (code) => {
  cached();
  const v = cacheVersion();
  fake.failNext("PATCH", /^\/applications\/1$/, code);
  await expect(changeStatus(1, "offered", "applied")).rejects.toMatchObject({ status: code });
  expect([getList(), getList("applied"), getDetail(1)]).toEqual([undefined, undefined, undefined]);
  expect(cacheVersion()).toBe(v + 1);
  expect(await windowOpen()).toBe(false);
});

it.each([400, 422])("changeStatus: a %i rejects and leaves every cache as it was", async (code) => {
  cached();
  const before = [getList(), getList("applied"), getDetail(1)];
  fake.failNext("PATCH", /^\/applications\/1$/, code);
  await expect(changeStatus(1, "offered", "applied")).rejects.toMatchObject({ status: code });
  expect([getList(), getList("applied"), getDetail(1)]).toEqual(before);
});

it("changeStatus: success patches the caches and resolves to nothing (the caches are the result)", async () => {
  cached();
  await expect(changeStatus(1, "offered", "applied")).resolves.toBeUndefined();
  expect(getList()?.items[0].status).toBe("offered");
  expect(getList("applied")).toEqual({ items: [], total: 0, nextOffset: 0 });
  expect(getDetail(1)?.application.status).toBe("offered");
});

it("lookupJobUrl: POST with the url and exclude_id in the body, maps the match, touches no cache", async () => {
  const url = "https://jobs.example.ph/j?id=1&b=2#x y";
  fake.on("POST", /^\/applications\/lookup/, () => json(200, { match: { id: 4, job_name: "Dev", company: "Acme" } }), false);
  const before = cacheVersion();
  const ctl = new AbortController();
  expect(await lookupJobUrl(url, 9, ctl.signal)).toEqual({ id: 4, job_name: "Dev", company: "Acme" });
  expect(fake.calls.at(-1)).toMatchObject({ method: "POST", path: "/applications/lookup", body: { url, exclude_id: 9 } });
  expect(fake.calls.at(-1)!.path).not.toContain("url=");
  await lookupJobUrl(url, null, ctl.signal);
  expect(fake.calls.at(-1)!.body).toEqual({ url, exclude_id: null });
  expect(cacheVersion()).toBe(before);
});

it("lookupJobUrl: no match is null; an error or a bad shape rejects", async () => {
  fake.on("POST", /^\/applications\/lookup/, () => json(200, { match: null }));
  expect(await lookupJobUrl("https://a.ph/j", null, new AbortController().signal)).toBeNull();
  fake.failNext("POST", /^\/applications\/lookup/, 500);
  await expect(lookupJobUrl("https://a.ph/j", null, new AbortController().signal)).rejects.toMatchObject({ status: 500 });
  fake.on("POST", /^\/applications\/lookup/, () => json(200, { match: { id: "x" } }));
  await expect(lookupJobUrl("https://a.ph/j", null, new AbortController().signal)).rejects.toBeInstanceOf(MappingError);
});

it("lookupJobUrl: a 401 rejects quietly and never redirects to login", async () => {
  const replace = vi.fn();
  vi.stubGlobal("location", { pathname: "/applications/new", search: "", replace });
  fake.failNext("POST", /^\/applications\/lookup/, 401);
  await expect(lookupJobUrl("https://a.ph/j", null, new AbortController().signal)).rejects.toMatchObject({ status: 401 });
  expect(replace).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});
