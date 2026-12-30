// Import with preview (app/imports/router.py): pasted CSV text -> rows -> preview flags -> commit.
// Everything here is pure or goes through `request`; nothing is stored anywhere in the browser.
// No message built here repeats a cell value: errors name the row number and the field only.
import { addDays, isDay, phtToday } from "./calendar";
import { parseCsv } from "./csv";
import { ApiError, errorMessage, request } from "./http";
import { guessStatus, normHeader, normMode, parseDate, type DateOrder, type Mode, type Target } from "./import-map";
import type { NearApplication } from "./suggestions";
import { STATUSES, WORK_MODES, type Status } from "./types";

export const MAX_ROWS = 200;
export const MAX_BYTES = 256 * 1024; // the API's body cap
export const MIN_DATE = "2000-01-01"; // with "tomorrow in Manila", the window of app/suggestions/schemas.py check_event_window

export const FIELDS = ["company", "job_name", "status", "mode_of_work", "job_url", "date_applied", "remarks"] as const;
export type Field = (typeof FIELDS)[number];

export type ImportRow = Record<Field, string> & {
  errors: Partial<Record<Field, string>>;
  // Server errors on company, job_name, job_url and remarks (SERVER_KEPT): the user cannot edit these here, so a re-check of the
  // editable fields must not drop them.
  serverErrors: Partial<Record<Field, string>>;
  tracked: boolean; // from the preview: the user already has this job
  repeatOf: number | null; // from the preview: index of the first earlier row for the same job
  near: NearApplication | null; // from the preview: an application that might be the same job (a flag only)
  pastedDate: string | null; // the pasted text of a date that was not a real YYYY-MM-DD; shown read-only on the card
  cellCount: { got: number; want: number } | null; // set when the row's cell count differs from the header's
  remarksClipped: boolean; // the joined remarks were cut to 5,000 characters
  bare: boolean; // the mapping has fields beyond company and job name and this row leaves all of them empty (a summary row such as "Status, Count"): starts unticked
};

const TOO_LARGE = "The paste is too large (over 256 KiB). Split it into smaller pastes.";
const TOO_MUCH = "Too much to send at once. Untick some rows.";
const TOO_MUCH_PREVIEW = "Too much to check at once. Split the paste into smaller pastes.";
const VALUE_ERROR = /^Value error, /;
// The fields the user cannot edit on the card, so a server error on them is kept.
export const SERVER_KEPT: readonly Field[] = ["company", "job_name", "job_url", "remarks"];
const bytes = (s: string) => new TextEncoder().encode(s).length;
const chars = (s: string) => [...s].length;
export const clip = (s: string, n = 40) => (chars(s) > n ? `${[...s].slice(0, n).join("")}...` : s);
const NAME_MSG = "Required, up to 200 characters.";
const COUNT = /^\d+$/; // a summary row such as "64"

function checkText(v: string): string | null {
  if (v.includes("\u0000")) return "Must not contain null characters.";
  if (/\p{Surrogate}/u.test(v)) return "Must not contain invalid Unicode characters.";
  return null;
}

function checkUrl(v: string): string | null {
  if (!v) return null;
  const bad = "Enter a full address starting with http:// or https://";
  if (chars(v) > 2000) return "Must be 2,000 characters or fewer.";
  if (/[\s\p{Cc}\p{Cs}]/u.test(v)) return bad;
  try {
    const u = new URL(v);
    if ((u.protocol !== "http:" && u.protocol !== "https:") || !u.hostname || u.username || u.password) return bad;
  } catch {
    return bad;
  }
  return null;
}

/** Mirrors ImportRow (app/imports/schemas.py). `today` is the Manila day, "YYYY-MM-DD". */
export function validateRow(r: Record<Field, string> & { pastedDate?: string | null }, today: string): Partial<Record<Field, string>> {
  const e: Partial<Record<Field, string>> = {};
  for (const f of ["company", "job_name"] as const) {
    const v = r[f].trim();
    e[f] = checkText(v) ?? (chars(v) >= 1 && chars(v) <= 200 ? undefined : NAME_MSG);
  }
  if (e.job_name === undefined && COUNT.test(r.job_name.trim())) e.job_name = "Looks like a count, not a job name.";
  if (!(STATUSES as readonly string[]).includes(r.status)) e.status = "Choose a status.";
  if (r.mode_of_work !== "" && !WORK_MODES.some((m) => m.value === r.mode_of_work)) e.mode_of_work = "Choose a mode.";
  const url = checkUrl(r.job_url);
  if (url) e.job_url = url;
  if (chars(r.remarks) > 5000) e.remarks = "Must be 5,000 characters or fewer.";
  else {
    const t = checkText(r.remarks);
    if (t) e.remarks = t;
  }
  if (r.date_applied) {
    if (!isDay(r.date_applied)) e.date_applied = "Use YYYY-MM-DD, a real date.";
    else if (r.date_applied < MIN_DATE || r.date_applied > addDays(today, 1)) e.date_applied = "Must be between 2000-01-01 and tomorrow.";
  } else if (r.pastedDate) {
    e.date_applied = "Pick a date: the pasted one could not be read.";
  } else if (r.status !== "saved") {
    e.date_applied = "Required unless the status is saved.";
  }
  for (const k of Object.keys(e) as Field[]) if (e[k] === undefined) delete e[k];
  return e;
}

// An AI chat often answers in a code block. Only the first and the last non-blank lines are looked at: a
// leading ``` (with an optional language tag) and a trailing ``` that stand alone on their line are removed,
// and so is an unclosed leading one. A ``` anywhere else, a cell included, stays.
const LEADING_FENCE = /^\s*```[A-Za-z0-9_-]*[ \t]*(?:\r\n|\n|\r|$)/;
const TRAILING_FENCE = /(?:\r\n|\n|\r)[ \t]*```[ \t]*\s*$/;
const stripFence = (text: string) => text.replace(LEADING_FENCE, "").replace(TRAILING_FENCE, "");

export const NO_ROWS = "No row has both a company and a job name.";
const EMPTY_PASTE = "Paste a table with a header line and at least one row.";

/** The text -> a header and body rows, or a fixed error. */
export function readPaste(text: string): { head: string[]; body: string[][] } | { error: string } {
  if (bytes(text) > MAX_BYTES) return { error: TOO_LARGE };
  const { rows: table, unclosed } = parseCsv(stripFence(text));
  if (unclosed) return { error: "A quoted field is never closed." };
  if (table.length < 2) return { error: EMPTY_PASTE };
  const [head, ...body] = table;
  return { head, body };
}

export type StatusChoice = { status: Status; keepWord: boolean };
// mode "" is Not set.
export type Defaults = { mode?: Mode | ""; date?: string; dateOrder?: DateOrder };

// AI and Sheets tables write -, — or N/A for an empty cell. That holds for company and job name too, so such a row is
// skipped as junk rather than imported as a company called "N/A".
const cellAt = (cells: string[], i: number) => {
  const v = i < 0 ? "" : (cells[i] ?? "").trim();
  return !/[\p{L}\p{N}]/u.test(v) || v.toLowerCase() === "n/a" ? "" : v;
};

// A Markdown heading of level 2 to 6 ("## Sheet name: Summary"), not any text that starts with "#" ("#1 Staffing",
// "# of rounds: 3"); a level-1 "#" is a note as often as a title, so it does not end the table.
const HEADING = /^#{2,6}\s/;

/** The rows that count: a row whose only filled cell is a Markdown heading ends the table, and a row with no company
 *  or job name is junk, and so is a row that repeats the header. `skipped` counts them all, but not blank rows (no real cell). */
function keptRows(head: string[], body: string[][], mapping: Target[]): { kept: string[][]; skipped: number } {
  const co = mapping.indexOf("company");
  const jn = mapping.indexOf("job_name");
  const kept: string[][] = [];
  const norm = (c: string) => c.trim().toLowerCase();
  const header = head.map(norm);
  let cut = false;
  let skipped = 0;
  for (const cells of body) {
    const filled = cells.map((_, k) => cellAt(cells, k)).filter(Boolean);
    if (filled.length === 0) continue;
    if (!cut) cut = filled.length === 1 && HEADING.test(filled[0]);
    const repeat = cells.length === header.length && cells.every((c, k) => norm(c) === header[k]);
    if (!cut && !repeat && cellAt(cells, co) && cellAt(cells, jn)) kept.push(cells);
    else skipped++;
  }
  return { kept, skipped };
}

/** The cells of one mapped column over the kept rows (the first column mapped to `target`; none gives []). */
export function columnCells(head: string[], body: string[][], mapping: Target[], target: Target): string[] {
  const i = mapping.indexOf(target);
  return i < 0 ? [] : keptRows(head, body, mapping).kept.map((cells) => cellAt(cells, i));
}

/** The distinct status words of the kept rows, first seen first. No status column gives one blank entry. */
export function statusWords(head: string[], body: string[][], mapping: Target[]): { key: string; label: string; count: number; guess: Status | null }[] {
  const st = mapping.indexOf("status");
  const out = new Map<string, { key: string; label: string; count: number; guess: Status | null }>();
  for (const cells of keptRows(head, body, mapping).kept) {
    const raw = cellAt(cells, st);
    // A lone "-", "?" or "N/A" is blank already (cellAt), so it joins the blank word: AI tables use them for empty cells.
    const key = normHeader(raw);
    const w = out.get(key);
    if (w) w.count++;
    else out.set(key, { key, label: key ? raw : "(blank)", count: 1, guess: key ? guessStatus(raw) : null });
  }
  return [...out.values()];
}

const joinRemarks = (parts: string[]) => parts.reduce((acc, p) => (acc ? acc + (/[.!?]$/.test(acc) ? " " : ". ") + p : p), "");

/** Header, body and the user's choices -> rows. `now` is a clock for tests. */
export function buildRows(
  head: string[],
  body: string[][],
  mapping: Target[],
  choices: Record<string, StatusChoice>,
  defaults: Defaults,
  now: number = Date.now(),
): { rows: ImportRow[]; skipped: number } | { error: string } {
  if (!mapping.includes("company") || !mapping.includes("job_name")) return { error: "Map a column to company and one to job name." };
  const { kept, skipped } = keptRows(head, body, mapping);
  if (kept.length > MAX_ROWS) return { error: `Too many rows: import at most ${MAX_ROWS} at a time.` };
  if (kept.length === 0) return { error: NO_ROWS };
  const first = (t: Target) => mapping.indexOf(t);
  const all = (t: Target) => mapping.flatMap((m, i) => (m === t ? [i] : []));
  const [co, jn, st, mo, da, ur] = (["company", "job_name", "status", "mode_of_work", "date_applied", "job_url"] as const).map(first);
  const extra = mapping.flatMap((m, i) => (m === "ignore" || m === "company" || m === "job_name" ? [] : [i]));
  const today = phtToday(now);
  const rows = kept.map((cells): ImportRow => {
    const statusCell = cellAt(cells, st);
    const choice = choices[normHeader(statusCell)];
    const modeCell = cellAt(cells, mo);
    const dateCell = cellAt(cells, da);
    const parsed = da < 0 ? null : parseDate(dateCell, defaults.dateOrder);
    const parts = [
      ...all("remarks").map((i) => cellAt(cells, i)),
      ...all("source").map((i) => cellAt(cells, i)).filter(Boolean).map((v) => `Source: ${v}`),
      ...(choice?.keepWord && statusCell ? [`Status: ${statusCell}`] : []),
    ].filter(Boolean);
    const joined = joinRemarks(parts);
    const cps = Array.from(joined); // code points, so a surrogate pair is never split
    const remarks = cps.length > 5000 ? cps.slice(0, 5000).join("") : joined;
    const r = {
      company: cellAt(cells, co),
      job_name: cellAt(cells, jn),
      status: choice?.status ?? "",
      mode_of_work: mo < 0 ? (defaults.mode ?? "") : modeCell ? (normMode(modeCell) ?? modeCell.toLowerCase()) : "",
      job_url: cellAt(cells, ur),
      date_applied: da < 0 ? (defaults.date ?? "") : (parsed ?? ""),
      remarks,
    };
    const pastedDate = da >= 0 && dateCell && !parsed ? dateCell : null;
    return {
      ...r,
      errors: validateRow({ ...r, pastedDate }, today),
      serverErrors: {},
      tracked: false,
      repeatOf: null,
      near: null,
      pastedDate,
      cellCount: cells.length === head.length ? null : { got: cells.length, want: head.length },
      remarksClipped: cps.length > 5000,
      bare: extra.length > 0 && extra.every((i) => !cellAt(cells, i)),
    };
  });
  return { rows, skipped };
}

export type Issue = { row: number; field: Field | null; reason: string }; // row is 0-based

/** A row's errors as issues (the screen shows row index + 1). */
export const rowIssues = (r: ImportRow, row: number): Issue[] =>
  (Object.entries(r.errors) as [Field, string][]).map(([field, reason]) => ({ row, field, reason }));

/** Unticked when there is an error, an existing or near match, a repeat in the paste, extra cells (a stray comma lost text) or a bare row. */
export const initialTick = (r: ImportRow) =>
  Object.keys(r.errors).length === 0 && !r.tracked && r.repeatOf === null && !r.near && !(r.cellCount && r.cellCount.got > r.cellCount.want) && !r.bare;

/** What "Tick all valid rows" ticks: like initialTick, but bare rows count (the user asked for every valid row). */
export const tickAllOk = (r: ImportRow) => initialTick({ ...r, bare: false });

// --- requests ---------------------------------------------------------------------------------

type PreviewResult = { index: number; tracked: boolean; repeat_of: number | null; near: NearApplication | null; errors: { field: string | null; reason: string }[] };

/** Identity fields only: remarks, status and dates stay in the browser until commit. */
export const previewBody = (rows: ImportRow[]) => ({
  items: rows.map((r) => ({ company: r.company, job_name: r.job_name, job_url: r.job_url || null })),
});

export type CommitItem = {
  company: string;
  job_name: string;
  status: string;
  mode_of_work: string | null; // null is Not set
  job_url: string | null;
  date_applied: string | null;
  remarks: string | null;
  allow_duplicate: boolean;
};

/** The ticked rows; `rowOf[i]` is the row index of item i (a 422 `loc` counts items, not rows). */
export function commitBody(rows: ImportRow[], ticked: boolean[]): { items: CommitItem[]; rowOf: number[] } {
  const items: CommitItem[] = [];
  const rowOf: number[] = [];
  rows.forEach((r, i) => {
    if (!ticked[i]) return;
    rowOf.push(i);
    items.push({
      company: r.company,
      job_name: r.job_name,
      status: r.status,
      mode_of_work: r.mode_of_work || null,
      job_url: r.job_url || null,
      date_applied: r.date_applied || null,
      remarks: r.remarks || null,
      allow_duplicate: r.tracked || r.repeatOf !== null,
    });
  });
  return { items, rowOf };
}

function send<T>(path: string, items: unknown[]): Promise<T> {
  const body = { items };
  if (bytes(JSON.stringify(body)) > MAX_BYTES) return Promise.reject(new Error(TOO_MUCH));
  return request<T>(path, { method: "POST", body });
}

/** Rows with the server's flags applied (and its identity errors, if the browser missed any). */
export async function previewImport(rows: ImportRow[]): Promise<ImportRow[]> {
  const { results } = await send<{ results: PreviewResult[] }>("/api/v1/import/preview", previewBody(rows).items);
  return rows.map((r, i) => {
    const s = results[i];
    if (!s) return r;
    const errors = { ...r.errors };
    const serverErrors = { ...r.serverErrors };
    for (const e of s.errors) {
      const f = FIELDS.find((x) => x === e.field);
      if (!f) continue;
      const reason = e.reason.replace(VALUE_ERROR, "");
      if (!errors[f]) errors[f] = reason;
      if (SERVER_KEPT.includes(f)) serverErrors[f] = reason;
    }
    return { ...r, tracked: s.tracked, repeatOf: s.repeat_of, near: s.near, errors, serverErrors };
  });
}

export type CommitResult = {
  results: ({ index: number; status: "created"; id: number } | { index: number; status: "skipped"; reason: "tracked" | "repeat" })[];
  created: number;
};

export const commitImport = (body: { items: CommitItem[] }): Promise<CommitResult> => send<CommitResult>("/api/v1/import", body.items);

// A commit with no answer (a network error, a timeout, or a 502, 503 or 504 from the proxy) may still have been
// committed by the server, and a blind retry could create the rows sent with allow_duplicate a second time, so say so instead of "Try again".
const LOST_COMMIT = "No answer from the server. The import may have gone through: check Applications before trying again.";

/** The user-facing text for a failed preview or commit, and (for a 422) which row and field. `rowOf`
 *  maps a commit item to its row; the preview sends every row, so pass the identity there. `phase` picks the
 *  too-large text: a preview has no rows to untick, so it asks for a smaller paste. */
export function importErrorMessage(e: unknown, rowOf: number[], phase: "preview" | "commit" = "commit"): { message: string; issues: Issue[] } {
  const tooMuch = phase === "preview" ? TOO_MUCH_PREVIEW : TOO_MUCH;
  if (!(e instanceof ApiError)) {
    if (e instanceof Error && e.message === TOO_MUCH) return { message: tooMuch, issues: [] };
    return { message: phase === "commit" ? LOST_COMMIT : "Something went wrong. Try again.", issues: [] };
  }
  if (e.origin === "asleep") return { message: errorMessage(e)!, issues: [] }; // Render answered: nothing reached the app
  if (phase === "commit" && (e.status === 0 || e.status === 502 || e.status === 503 || e.status === 504)) return { message: LOST_COMMIT, issues: [] };
  if (e.status === 413) return { message: tooMuch, issues: [] };
  if (e.status === 409) return { message: e.detail, issues: [] }; // our own fixed text
  if (e.status === 422) {
    const issues = issuesFrom(e.detailRaw, rowOf);
    // No row to point at (the whole body is wrong): the generic message.
    return { message: issues.length ? "Fix the rows marked Needs fix, then try again." : "Something went wrong. Try again.", issues };
  }
  return { message: errorMessage(e) ?? "Something went wrong. Try again.", issues: [] };
}

/** FastAPI 422 detail -> issues; `loc` is ["body", "items", i, field?]. Anything else is skipped. */
function issuesFrom(detail: unknown, rowOf: number[]): Issue[] {
  if (!Array.isArray(detail)) return [];
  const out: Issue[] = [];
  for (const d of detail) {
    const loc: unknown = d?.loc;
    const msg: unknown = d?.msg;
    if (!Array.isArray(loc) || loc[0] !== "body" || loc[1] !== "items" || typeof loc[2] !== "number" || typeof msg !== "string") continue;
    const row = rowOf[loc[2]];
    if (row === undefined) continue;
    const field = FIELDS.find((f) => f === loc[3]) ?? null;
    out.push({ row, field, reason: msg.replace(VALUE_ERROR, "") });
  }
  return out;
}
