import { isDay, type Day } from "./calendar";
import type { Field } from "./import";
import { STATUSES, type Status } from "./types";

export type Target = Field | "source" | "ignore";

export function normHeader(s: string): string {
  return s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

// Normalized header text -> target. Exact lookup only, never a substring match: "latest update date"
// and "company hq address" must stay ignored.
const ALIASES: Record<Exclude<Target, "ignore">, string[]> = {
  company: ["company", "company name", "employer", "organization", "organisation"],
  job_name: ["job name", "role", "job title", "title", "position", "job", "job position"],
  status: ["status", "application status", "stage", "current status"],
  date_applied: ["date applied", "applied date", "application date", "applied on", "date", "applied"],
  job_url: ["job url", "url", "link", "job link", "posting link", "application link", "posting url"],
  mode_of_work: ["mode of work", "work mode", "work setup", "setup", "arrangement", "mode", "work arrangement"],
  remarks: ["remarks", "notes", "note", "comments", "next steps", "notes next steps"],
  source: ["platform", "source", "platform source", "site", "job board"],
};

const LOOKUP = new Map<string, Target>(
  Object.entries(ALIASES).flatMap(([t, names]) => names.map((n) => [n, t as Target] as const)),
);

// The first column to claim a single-valued field wins; later ones are ignored. remarks and source repeat.
// A raw # or ? in a header ("Job #", "Applied?") marks a counter or a question, so it gets no guess.
export function guessColumns(head: string[]): Target[] {
  const taken = new Set<Target>();
  return head.map((name) => {
    const t = /[#?]/.test(name) ? "ignore" : LOOKUP.get(normHeader(name)) ?? "ignore";
    if (t === "ignore" || t === "remarks" || t === "source") return t;
    if (taken.has(t)) return "ignore";
    taken.add(t);
    return t;
  });
}

// Normalized word -> status. The nine canonical values map to themselves (added below). Exact lookup, plus
// two word rules in guessStatus: a word starting "interview" (unless a rejection, decline, offer or withdrawal
// word is also there), and "rejected"/"rejection". There is no "offer" rule, so "offer pending review" stays
// unknown and the user picks.
const STATUS_WORDS: Record<Status, string[]> = {
  saved: ["wishlist", "bookmarked", "to apply"],
  applied: ["submitted", "sent", "pending", "under review", "in review", "viewed", "action required", "application submitted", "application viewed", "awaiting response", "waiting for response"],
  screening: ["exam", "assessment", "phone screen", "technical exam"],
  interviewing: [],
  rejected: ["declined", "not selected", "unsuccessful", "not moving forward"],
  withdrawn: ["cancelled", "canceled", "offer declined", "offer withdrawn"],
  ghosted: ["no response"],
  accepted: ["offer accepted", "hired"],
  offered: ["offer", "job offer", "offer received", "offer extended"],
};

const STATUS_LOOKUP = new Map<string, Status>([
  ...STATUSES.map((s) => [s, s] as const),
  ...Object.entries(STATUS_WORDS).flatMap(([s, words]) => words.map((w) => [w, s as Status] as const)),
]);

export function guessStatus(word: string): Status | null {
  const w = normHeader(word);
  if (!w) return null;
  const hit = STATUS_LOOKUP.get(w);
  if (hit) return hit;
  const words = w.split(" ");
  const has = (...x: string[]) => words.some((y) => x.includes(y));
  if (words.some((y) => y.startsWith("interview")) && !has("rejected", "rejection", "declined", "offer", "withdrawn", "cancelled", "canceled")) return "interviewing";
  return has("rejected", "rejection") ? "rejected" : null;
}

export type Mode = "on_site" | "hybrid" | "remote";

// Normalized text -> mode ("on_site" and "On-site" normalize to "on site").
const MODE_WORDS: Record<Mode, string[]> = {
  on_site: ["on site", "onsite", "office", "in office", "in person"],
  remote: ["remote", "wfh", "work from home"],
  hybrid: ["hybrid"],
};

const MODE_LOOKUP = new Map<string, Mode>(
  Object.entries(MODE_WORDS).flatMap(([m, words]) => words.map((w) => [w, m as Mode] as const)),
);

export function normMode(v: string): Mode | null {
  return MODE_LOOKUP.get(normHeader(v)) ?? null;
}

export type DateOrder = "dmy" | "mdy";

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

function monthNumber(word: string): number {
  const w = word.toLowerCase();
  if (w === "sept") return 9;
  return w.length >= 3 ? MONTHS.findIndex((m) => m.startsWith(w)) + 1 : 0;
}

function toDay(y: string, m: number, d: number): Day | null {
  const day = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  return isDay(day) ? day : null;
}

const ISO = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/;
const MONTH_FIRST = /^([a-z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/i;
const DAY_FIRST = /^(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]+)\.?,?\s+(\d{4})$/i;
const NUMERIC = /^(\d{1,2})([/.-])(\d{1,2})\2(\d{4})$/;

// A date in a common spelling, or null. Numeric a/b/yyyy is read only when it is unambiguous (a part above 12,
// or both parts equal) or when `order` says how. The year must have 4 digits. The 2000..tomorrow window is
// validateRow's job.
export function parseDate(s: string, order?: DateOrder): Day | null {
  const t = s.trim();
  let m = ISO.exec(t);
  if (m) return toDay(m[1], Number(m[2]), Number(m[3]));
  m = MONTH_FIRST.exec(t);
  if (m) return monthNumber(m[1]) ? toDay(m[3], monthNumber(m[1]), Number(m[2])) : null;
  m = DAY_FIRST.exec(t);
  if (m) return monthNumber(m[2]) ? toDay(m[3], monthNumber(m[2]), Number(m[1])) : null;
  m = NUMERIC.exec(t);
  if (!m) return null;
  const [a, b] = [Number(m[1]), Number(m[3])];
  const o = a > 12 ? "dmy" : b > 12 ? "mdy" : a === b ? "dmy" : order;
  if (!o) return null;
  return o === "dmy" ? toDay(m[4], b, a) : toDay(m[4], a, b);
}

// Which order a column's numeric dates settle. A part above 12 settles it; both kinds is a conflict.
// `ambiguous` counts the values (both parts 12 or less, different) that still need the order.
export function dateOrder(values: string[]): { order: DateOrder | null; conflict: boolean; ambiguous: number } {
  let dmy = 0;
  let mdy = 0;
  let ambiguous = 0;
  for (const v of values) {
    const m = NUMERIC.exec(v.trim());
    if (!m) continue;
    const [a, b] = [Number(m[1]), Number(m[3])];
    if (a > 12) dmy++;
    else if (b > 12) mdy++;
    else if (a !== b) ambiguous++;
  }
  const conflict = dmy > 0 && mdy > 0;
  return { order: conflict ? null : dmy ? "dmy" : mdy ? "mdy" : null, conflict, ambiguous };
}
