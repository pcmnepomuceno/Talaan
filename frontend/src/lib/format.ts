import type { FollowUp, Status } from "./types";

const TZ = "Asia/Manila";
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const HAS_OFFSET = /(Z|[+-]\d{2}:?\d{2})$/i;

// All formatters return null for missing or invalid input and never throw.
// Intl formatters are built once here, not per call (ledger rows call these several times each).
const PESO = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const day = (timeZone: string) =>
  new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "short", day: "numeric" });
const DAY: Record<string, Intl.DateTimeFormat> = { UTC: day("UTC"), [TZ]: day(TZ) };
const DATE_TIME = new Intl.DateTimeFormat("en-US", {
  timeZone: TZ,
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

export function formatPeso(n: number | null | undefined, { perMonth = true } = {}): string | null {
  if (typeof n !== "number" || !Number.isFinite(n) || n < 0) return null;
  const s = `₱${PESO.format(n)}`;
  return perMonth ? `${s} / month` : s;
}

// new Date() rolls 2026-02-30 over to Mar 2, so the leading YYYY-MM-DD must survive a UTC round trip.
function onCalendar(value: string): boolean {
  const ymd = value.slice(0, 10);
  const d = new Date(`${ymd}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === ymd;
}

// Date-only strings are calendar dates: format them in UTC so no device zone shifts the day.
// Anything with a time is an instant: format it in Manila. A time without an offset is read as
// Manila wall time (the Philippines has no DST), never as the device's zone.

export function parse(value: string | null | undefined): { date: Date; zone: string } | null {
  if (!value || !onCalendar(value)) return null;
  const dateOnly = DATE_ONLY.test(value);
  const iso = dateOnly || HAS_OFFSET.test(value) ? value : `${value}+08:00`;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : { date, zone: dateOnly ? "UTC" : TZ };
}

export function formatDate(value: string | null | undefined): string | null {
  const p = parse(value);
  if (!p) return null;
  return DAY[p.zone].format(p.date);
}

const DAY_HEADING = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long", year: "numeric", month: "short", day: "numeric" });

/** "2026-11-10" (a calendar day, as groupByPhtDay yields) -> "Tuesday, Nov 10, 2026". null when empty or not a real day. */
export function formatDayHeading(day: string): string | null {
  if (!DATE_ONLY.test(day) || !onCalendar(day)) return null;
  return DAY_HEADING.format(new Date(`${day}T00:00:00Z`));
}

const TIME = new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" });

/** Maps a no-break space or U+202F (newer ICU puts it before AM/PM) to a plain space. */
export function plainSpaces(s: string): string {
  return s.replace(/[\u202f\u00a0]/g, " ");
}

/** "2:00 PM" in Manila (no zone suffix: the month view says PHT once). null on missing or invalid input. */
export function formatTimePht(value: string | null | undefined): string | null {
  const p = parse(value);
  return p ? plainSpaces(TIME.format(p.date)) : null;
}

export function formatDateTimePHT(value: string | null | undefined): string | null {
  const p = parse(value);
  if (!p) return null;
  const s = DATE_TIME.format(p.date);
  return `${plainSpaces(s)} PHT`;
}

export const NOT_APPLIED_YET = "Not applied yet";

// Saved rows without a date say so; other rows without a date show nothing.
export function dateAppliedLabel(date: string | null | undefined, status: Status): string | null {
  return formatDate(date) ?? (status === "saved" ? NOT_APPLIED_YET : null);
}

const days = (n: number) => `${n} ${n === 1 ? "day" : "days"} ago`;

/** Line 3 of a follow-up row (DESIGN.md 6.5), in place of the date applied. */
export function followUpLabel(f: FollowUp): string {
  return `${f.last_activity === "interview" ? "Last interview" : "Applied"} ${days(f.idle_days)}`;
}

/** The count line of the follow-up view (DESIGN.md 6.5d); also what the status region announces. */
export function followUpCount(total: number): string {
  return total === 1 ? "1 application needs a follow-up" : `${total} applications need a follow-up`;
}

const dayCount = (ymd: string) => Date.parse(`${ymd}T00:00:00Z`) / 864e5;

/** The age of a card row (DESIGN.md 6.18): "N days ago" under 14 days, "N weeks ago" from 14, "on Aug 30, 2026" from 60,
 *  "Not applied yet" without a date. `today` is a calendar day ("YYYY-MM-DD", the Philippine day); a future date reads 0 days. */
export function ageLabel(date: string | null | undefined, today: string): string {
  const shown = formatDate(date);
  if (!date || !shown) return NOT_APPLIED_YET;
  const n = Math.max(0, Math.round(dayCount(today) - dayCount(date.slice(0, 10))));
  if (n >= 60) return `on ${shown}`;
  return n >= 14 ? `${Math.floor(n / 7)} weeks ago` : days(n);
}
