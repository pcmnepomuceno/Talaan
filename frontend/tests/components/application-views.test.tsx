// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { CardList, RegisterTable } from "../../src/components/application-views";
import type { ListRow, ListSort } from "../../src/lib/types";

const row = (id: number, date_applied: string): ListRow => ({
  id, job_name: `Job ${id}`, company: "Pinagsama Tech", status: "applied", salary: null, mode_of_work: null, date_applied,
  contact_website: null, job_url: null, contact_email: null, remarks: null, created_at: "", updated_at: "",
});
const sort: ListSort = { sort: "date_applied", order: "desc" };
const views = [
  ["CardList", (rows: ListRow[]) => <CardList rows={rows} sort={sort} today="2026-10-28" onSelect={() => {}} />],
  ["RegisterTable", (rows: ListRow[]) => <RegisterTable rows={rows} sort={sort} onSelect={() => {}} />],
] as const;

afterEach(() => vi.restoreAllMocks());

// Finding 6: the same month can head two groups (a list sorted by date applied that is not strictly by month).
it.each(views)("%s: Sep, Oct, Sep gives no duplicate-key error and keeps the row order after a rerender", (_name, view) => {
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const first = [row(1, "2026-09-03"), row(2, "2026-10-04"), row(3, "2026-09-05")];
  const { container, rerender } = render(view(first));
  const ids = () => [...container.querySelectorAll("[data-application-id]")].map((e) => e.getAttribute("data-application-id"));
  const headings = () => [...container.querySelectorAll("h3")].map((e) => e.textContent);
  expect(headings()).toEqual(["September 2026", "October 2026", "September 2026"]);
  expect(ids()).toEqual(["1", "2", "3"]);
  rerender(view([...first, row(4, "2026-09-06"), row(5, "2026-10-07")]));
  expect(headings()).toEqual(["September 2026", "October 2026", "September 2026", "October 2026"]);
  expect(ids()).toEqual(["1", "2", "3", "4", "5"]);
  expect(error.mock.calls.map((c) => String(c[0]) + String(c[1] ?? ""))).toEqual([]);
});
