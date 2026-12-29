"use client";

import { ageLabel, followUpCount, followUpLabel, formatDate, formatPeso, NOT_APPLIED_YET } from "../lib/format";
import { type ListRow, type ListSort, workModeLabel } from "../lib/types";
import { StatusStamp } from "./status-stamp";

// DESIGN.md 6.18. The Cards view and the Register are one panel (5.3) of rows split by 1px rules. Presentational:
// the screen passes the rows already filtered, sorted and paged by the server, `today` as a Philippine
// calendar day ("YYYY-MM-DD"), and the selected row.
const MONTH = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long", year: "numeric" });

type Group<T> = { heading: string | null; rows: T[] };

/** Month headings (6.18): only while the sort is date applied, either direction, and not in Follow-up (`sort` null).
 *  A heading starts where the month changes (so also after Load more); undated rows come last under Not applied yet. */
export function monthGroups<T extends { date_applied: string | null }>(rows: T[], sort: ListSort | null): Group<T>[] {
  if (!rows.length) return [];
  if (sort?.sort !== "date_applied") return [{ heading: null, rows }];
  const groups: Group<T>[] = [];
  const undated: T[] = [];
  for (const r of rows) {
    if (!r.date_applied || !formatDate(r.date_applied)) {
      undated.push(r);
      continue;
    }
    const heading = MONTH.format(new Date(`${r.date_applied.slice(0, 10)}T00:00:00Z`));
    if (groups.at(-1)?.heading === heading) groups.at(-1)!.rows.push(r);
    else groups.push({ heading, rows: [r] });
  }
  return undated.length ? [...groups, { heading: NOT_APPLIED_YET, rows: undated }] : groups;
}

/** React keys for the groups: the heading plus how many earlier groups share it (a month can head two groups), so a key
 *  stays the same when rows are added elsewhere and the section keeps its keyboard focus. */
function groupKeys(groups: Group<unknown>[]): string[] {
  const seen = new Map<string | null, number>();
  return groups.map((g) => {
    const n = seen.get(g.heading) ?? 0;
    seen.set(g.heading, n + 1);
    return `${g.heading ?? "all"}#${n}`;
  });
}

type ListProps = {
  rows: ListRow[];
  sort: ListSort | null; // null in the Follow-up view
  today: string;
  selectedId?: number | null;
  onSelect: (row: ListRow) => void;
};

const wrap = "[overflow-wrap:anywhere]";
const panel = "overflow-hidden rounded-sheet bg-surface-card shadow-panel";
const heading = "text-caption-bold text-text-secondary";

// In Follow-up the idle text replaces the age; the card leaves out the leading "Applied".
const idle = (r: ListRow, full: boolean) => (r.follow_up ? (full ? followUpLabel(r.follow_up) : followUpLabel(r.follow_up).replace(/^Applied /, "")) : null);

function CardRow({ row: r, selected, onSelect, today }: { row: ListRow; selected: boolean; onSelect: () => void; today: string }) {
  return (
    <li>
      <button
        type="button"
        data-application-id={r.id}
        aria-current={selected ? "true" : undefined}
        onClick={onSelect}
        className={`flex min-h-16 w-full items-center gap-3 px-3.5 py-2.5 text-left focus-visible:-outline-offset-2 ${selected ? "bg-primary-tint" : "hover:bg-surface-subtle"}`}
      >
        <span className="flex min-w-0 flex-1 flex-col">
          <span className={`line-clamp-2 text-row-title text-text-primary ${wrap}`}>{r.job_name}</span>
          <span className="truncate text-caption text-text-secondary">{r.company}</span>
        </span>
        <span className="flex shrink-0 flex-col items-end gap-0.5">
          <StatusStamp value={r.status} compact className="w-[104px]" />
          <span className="text-caption tabular-nums text-text-muted">{idle(r, false) ?? ageLabel(r.date_applied, today)}</span>
        </span>
      </button>
    </li>
  );
}

/** The Cards view. `followUpTotal` (Follow-up only) is the server's total for the count line of 6.5d. */
export function CardList({ rows, sort, today, selectedId, onSelect, followUpTotal }: ListProps & { followUpTotal?: number }) {
  const groups = monthGroups(rows, sort);
  const keys = groupKeys(groups);
  return (
    <div className={panel}>
      {followUpTotal !== undefined && rows.length > 0 && <p className="px-4 pt-3 text-caption text-text-secondary">{followUpCount(followUpTotal)}</p>}
      {groups.map((g, n) => (
        <section key={keys[n]} className={n > 0 ? "border-t border-border-subtle" : undefined}>
          {g.heading && <h3 className={`px-3.5 pt-3 pb-1 ${heading}`}>{g.heading}</h3>}
          <ul className="divide-y divide-border-subtle">
            {g.rows.map((r) => (
              <CardRow key={r.id} row={r} selected={r.id === selectedId} onSelect={() => onSelect(r)} today={today} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

// Columns: Job and company, Status, Work mode, Monthly salary, Date applied. Under 1024 only the first two.
// Screen widths: 1024-1279 flexible, 104, 84, 124, 132 with an 8 gap; 1280 and up 120, 80, 150, 132 with 16.
// `docked` (the Register panel is open, 6.22): the columns follow the width of the register itself, so it
// drops Work mode at 760px and under, Monthly salary at 640, Date applied at 460, at every screen width.
// Only there the Follow-up idle text, which would go with the date, shows under the company instead (6.22).
const grid = {
  free: "grid-cols-[minmax(0,1fr)_auto] gap-x-3 lg:grid-cols-[minmax(0,1fr)_104px_84px_124px_132px] lg:gap-x-2 xl:grid-cols-[minmax(0,1fr)_120px_80px_150px_132px] xl:gap-x-4",
  docked:
    "grid-cols-[minmax(0,1fr)_auto] gap-x-3 lg:grid-cols-[minmax(0,1fr)_104px_84px_124px_132px] lg:gap-x-2 xl:gap-x-4 xl:grid-cols-[minmax(0,1fr)_120px_80px_150px_132px] lg:@max-[761px]:grid-cols-[minmax(0,1fr)_104px_124px_132px] lg:@max-[641px]:grid-cols-[minmax(0,1fr)_104px_132px] lg:@max-[461px]:grid-cols-[minmax(0,1fr)_104px] xl:@max-[761px]:grid-cols-[minmax(0,1fr)_104px_124px_132px] xl:@max-[641px]:grid-cols-[minmax(0,1fr)_104px_132px] xl:@max-[461px]:grid-cols-[minmax(0,1fr)_104px]",
};
const cell = {
  mode: "hidden lg:block",
  salary: "hidden lg:block text-right",
  date: "hidden lg:block text-right",
};
const dropped = { mode: "@max-[761px]:hidden!", salary: "@max-[641px]:hidden!", date: "@max-[461px]:hidden!" };

function RegisterRow({ row: r, selected, onSelect, docked }: { row: ListRow; selected: boolean; onSelect: () => void; docked: boolean }) {
  const mode = workModeLabel(r.mode_of_work);
  const salary = formatPeso(r.salary);
  const full = idle(r, true);
  const x = (k: keyof typeof cell) => `${cell[k]} ${docked ? dropped[k] : ""}`;
  return (
    <li>
      <button
        type="button"
        data-application-id={r.id}
        aria-current={selected ? "true" : undefined}
        onClick={onSelect}
        className={`grid min-h-14 w-full items-center px-4 py-2 text-left focus-visible:-outline-offset-2 ${docked ? grid.docked : grid.free} ${selected ? "bg-primary-tint" : "hover:bg-surface-subtle"}`}
      >
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-row-title text-text-primary">{r.job_name}</span>
          <span className="truncate text-caption text-text-secondary">{r.company}</span>
          {full && <span className={`truncate text-caption tabular-nums text-text-muted lg:hidden ${docked ? "lg:@max-[461px]:block" : ""}`}>{full}</span>}
        </span>
        <StatusStamp value={r.status} compact className="w-[104px]" />
        <span className={`${x("mode")} truncate text-caption text-text-primary`}>{mode}</span>
        <span className={`${x("salary")} truncate text-caption-bold tabular-nums text-text-primary`}>{salary}</span>
        {/* The idle text is longer than a date and DESIGN.md 6.18 fixes the column, so it wraps instead of being cut. */}
        <span className={`${x("date")} ${full ? "" : "truncate "}text-caption tabular-nums text-text-muted`}>{full ?? formatDate(r.date_applied) ?? NOT_APPLIED_YET}</span>
      </button>
    </li>
  );
}

export function RegisterTable({ rows, sort, selectedId, onSelect, docked = false }: Omit<ListProps, "today"> & { docked?: boolean }) {
  const groups = monthGroups(rows, sort);
  const keys = groupKeys(groups);
  const head = `hidden min-h-11 items-center border-b border-border-subtle px-4 text-caption-bold text-text-secondary lg:grid ${docked ? grid.docked : grid.free}`;
  return (
    <div className={`@container ${panel}`}>
      <div aria-hidden className={head}>
        <span>Job and company</span>
        <span>Status</span>
        <span className={docked ? dropped.mode : undefined}>Work mode</span>
        <span className={`${docked ? dropped.salary : ""} text-right`}>Monthly salary</span>
        <span className={`${docked ? dropped.date : ""} text-right`}>Date applied</span>
      </div>
      {groups.map((g, n) => (
        <section key={keys[n]} className={n > 0 ? "border-t border-border-subtle" : undefined}>
          {g.heading && <h3 className={`px-4 pt-3 pb-1 ${heading}`}>{g.heading}</h3>}
          <ul className="divide-y divide-border-subtle">
            {g.rows.map((r) => (
              <RegisterRow key={r.id} row={r} selected={r.id === selectedId} onSelect={() => onSelect(r)} docked={docked} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
