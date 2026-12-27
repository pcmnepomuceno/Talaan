import { expect, it } from "vitest";
import { monthGroups } from "../src/components/application-views";
import { ageLabel } from "../src/lib/format";

const row = (id: number, date: string | null) => ({ id, date_applied: date });
const NEWEST = { sort: "date_applied", order: "desc" } as const;

it("groups by the month of the date applied, with the undated rows last under Not applied yet", () => {
  const rows = [row(1, "2026-10-14"), row(2, null), row(3, "2026-10-02"), row(4, "2026-09-28")];
  const g = monthGroups(rows, NEWEST);
  expect(g.map((x) => [x.heading, x.rows.map((r) => r.id)])).toEqual([
    ["October 2026", [1, 3]],
    ["September 2026", [4]],
    ["Not applied yet", [2]],
  ]);
});

it("keeps undated rows last in both directions and starts a new group where the month changes (after Load more too)", () => {
  const rows = [row(1, "2026-09-02"), row(2, "2026-10-05"), row(3, "2026-10-09"), row(4, "2026-09-30"), row(5, null)];
  expect(monthGroups(rows, { sort: "date_applied", order: "asc" }).map((x) => x.heading)).toEqual(["September 2026", "October 2026", "September 2026", "Not applied yet"]);
});

it("has no headings with another sort or in the Follow-up view", () => {
  const rows = [row(1, "2026-10-14"), row(2, null)];
  expect(monthGroups(rows, { sort: "company", order: "asc" })).toEqual([{ heading: null, rows }]);
  expect(monthGroups(rows, null)).toEqual([{ heading: null, rows }]);
  expect(monthGroups([], NEWEST)).toEqual([]);
});

it("ageLabel: days under 14, weeks from 14, the date from 60, and Not applied yet", () => {
  const today = "2026-10-28";
  expect(ageLabel("2026-10-27", today)).toBe("1 day ago");
  expect(ageLabel("2026-10-15", today)).toBe("13 days ago");
  expect(ageLabel("2026-10-14", today)).toBe("2 weeks ago");
  expect(ageLabel("2026-08-30", today)).toBe("8 weeks ago");
  expect(ageLabel("2026-08-29", today)).toBe("on Aug 29, 2026");
  expect(ageLabel("2026-10-30", today)).toBe("0 days ago");
  expect(ageLabel(null, today)).toBe("Not applied yet");
});
