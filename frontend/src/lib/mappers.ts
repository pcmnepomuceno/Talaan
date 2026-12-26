// The only place that knows the API's JSON shapes. Field names already match the UI types
// (job_name, remarks, contact_website, mode_of_work, scheduled_at), so the work here is
// validation on the way in and explicit field lists on the way out:
//  - an unknown enum value or a wrong type throws MappingError (screens show the generic error);
//  - date-only strings ("2026-10-14") are passed through untouched, never via Date;
//  - request bodies list their fields by name, so contact_email and server-managed fields
//    (id, created_at, updated_at) can never be sent by accident.
import { isDay } from "./calendar";
import { fromPhtInput, toPhtInput } from "./pht";
import {
  type Application,
  type ListRow,
  type AgendaInterview,
  type CalendarRange,
  type Interview,
  type InterviewMode,
  INTERVIEW_MODES,
  type Outcome,
  OUTCOMES,
  STATUSES,
  WORK_MODES,
  type Status,
  type WorkMode,
} from "./types";

export class MappingError extends Error {
  constructor(what: string) {
    super(`Unexpected API response: ${what}`);
    this.name = "MappingError";
  }
}

type Raw = Record<string, unknown>;
const obj = (v: unknown, what: string): Raw => {
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw new MappingError(what);
  return v as Raw;
};
const str = (r: Raw, k: string): string => {
  if (typeof r[k] !== "string") throw new MappingError(k);
  return r[k] as string;
};
const strOrNull = (r: Raw, k: string): string | null => (r[k] === null ? null : str(r, k));
const int = (r: Raw, k: string): number => {
  if (!Number.isSafeInteger(r[k])) throw new MappingError(k);
  return r[k] as number;
};
const oneOf = <T extends string>(r: Raw, k: string, allowed: readonly T[]): T => {
  const v = r[k];
  const hit = allowed.find((a) => a === v);
  if (hit === undefined) throw new MappingError(k);
  return hit;
};

/** Only the id of a row (a write response): every other field may be one this client cannot map yet. */
export const idOf = (v: unknown): number => int(obj(v, "application"), "id");

export function fromApiApplication(v: unknown): Application {
  const r = obj(v, "application");
  const date = strOrNull(r, "date_applied");
  if (date !== null && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new MappingError("date_applied");
  return {
    id: int(r, "id"),
    company: str(r, "company"),
    job_name: str(r, "job_name"),
    contact_website: strOrNull(r, "contact_website"),
    job_url: r.job_url === undefined ? null : strOrNull(r, "job_url"), // missing: an API that predates the field
    contact_email: strOrNull(r, "contact_email"),
    status: oneOf(r, "status", STATUSES),
    salary: r.salary === null ? null : int(r, "salary"),
    mode_of_work: r.mode_of_work === null ? null : oneOf(r, "mode_of_work", WORK_MODES.map((m) => m.value)),
    remarks: strOrNull(r, "remarks"),
    date_applied: date,
    created_at: str(r, "created_at"),
    updated_at: str(r, "updated_at"),
  };
}

export function fromApiInterview(v: unknown): Interview {
  const r = obj(v, "interview");
  return {
    id: int(r, "id"),
    job_application_id: int(r, "job_application_id"),
    interviewer: strOrNull(r, "interviewer"),
    scheduled_at: str(r, "scheduled_at"),
    mode: oneOf(r, "mode", INTERVIEW_MODES.map((m) => m.value)),
    outcome: oneOf(r, "outcome", OUTCOMES),
    remarks: strOrNull(r, "remarks"),
    created_at: str(r, "created_at"),
    updated_at: str(r, "updated_at"),
  };
}

/** An agenda row: the interview plus its application's company and job title. */
export function fromApiAgendaInterview(v: unknown): AgendaInterview {
  const r = obj(v, "interview");
  return { ...fromApiInterview(v), company: str(r, "company"), job_name: str(r, "job_name") };
}

/** POST /applications/lookup: the user's newest application with this posting URL, or null. */
export type LookupMatch = { id: number; job_name: string; company: string };
export function fromApiLookup(v: unknown): LookupMatch | null {
  const m = obj(v, "lookup").match;
  if (m === null) return null;
  const r = obj(m, "match");
  return { id: int(r, "id"), job_name: str(r, "job_name"), company: str(r, "company") };
}

export type Page<T> = { items: T[]; total: number };

/** A row of the follow-up list: the application plus idle_days (an integer >= 0) and last_activity. */
export function fromApiFollowUpRow(v: unknown): ListRow {
  const r = obj(v, "application");
  const idle = int(r, "idle_days");
  if (idle < 0) throw new MappingError("idle_days");
  return { ...fromApiApplication(v), follow_up: { idle_days: idle, last_activity: oneOf(r, "last_activity", ["applied", "interview"] as const) } };
}

/** An agenda page also carries `as_of`, the instant the server split upcoming from past at. */
export function fromApiAgendaPage(v: unknown): Page<AgendaInterview> & { asOf: string } {
  const asOf = str(obj(v, "page"), "as_of");
  if (Number.isNaN(Date.parse(asOf))) throw new MappingError("as_of");
  return { ...fromApiPage(v, fromApiAgendaInterview), asOf };
}

export function fromApiPage<T>(v: unknown, item: (x: unknown) => T): Page<T> {
  const r = obj(v, "page");
  if (!Array.isArray(r.items)) throw new MappingError("items");
  const total = int(r, "total");
  if (total < 0) throw new MappingError("total");
  return { items: r.items.map(item), total };
}

/** What the form edits, in API types. contact_email is deliberately absent. */
export type ApplicationInput = {
  company: string;
  job_name: string;
  status: Status;
  mode_of_work: WorkMode | null;
  date_applied: string | null;
  salary: number | null;
  contact_website: string | null;
  job_url: string | null;
  remarks: string | null;
};

const FIELDS = [
  "company",
  "job_name",
  "status",
  "mode_of_work",
  "date_applied",
  "salary",
  "contact_website",
  "job_url",
  "remarks",
] as const satisfies readonly (keyof ApplicationInput)[];

export const toApplicationInput = (a: Application): ApplicationInput => ({
  company: a.company,
  job_name: a.job_name,
  status: a.status,
  mode_of_work: a.mode_of_work,
  date_applied: a.date_applied,
  salary: a.salary,
  contact_website: a.contact_website,
  job_url: a.job_url,
  remarks: a.remarks,
});

export const toCreateBody = (i: ApplicationInput): Omit<ApplicationInput, "job_url"> & { job_url?: string } => {
  const body: Record<string, unknown> = {};
  // No job_url key when there is none: an API older than job_url (extra=forbid) rejects the unknown
  // key, so a create without a posting URL still works against it.
  for (const k of FIELDS) if (k !== "job_url" || i[k] !== null) body[k] = i[k];
  return body as Omit<ApplicationInput, "job_url"> & { job_url?: string };
};

/** Only the fields that differ from `initial`; `{}` means nothing to save. null clears a nullable field. */
export function toPatchBody(initial: ApplicationInput, next: ApplicationInput): Partial<ApplicationInput> {
  const body: Record<string, unknown> = {};
  for (const k of FIELDS) if (initial[k] !== next[k]) body[k] = next[k];
  return body as Partial<ApplicationInput>;
}

/** The form holds strings only; "" means empty. mode_of_work "" is Not set (null in the API). */
export type FormValues = {
  job_name: string;
  company: string;
  status: Status;
  date_applied: string;
  mode_of_work: WorkMode | "";
  salary: string;
  contact_website: string;
  job_url: string;
  remarks: string;
};

export const toFormValues = (a: Application): FormValues => ({
  job_name: a.job_name,
  company: a.company,
  status: a.status,
  date_applied: a.date_applied ?? "",
  mode_of_work: a.mode_of_work ?? "",
  salary: a.salary === null ? "" : String(a.salary),
  contact_website: a.contact_website ?? "",
  job_url: a.job_url ?? "",
  remarks: a.remarks ?? "",
});

export const EMPTY_FORM: FormValues = {
  job_name: "",
  company: "",
  status: "saved",
  date_applied: "",
  mode_of_work: "",
  salary: "",
  contact_website: "",
  job_url: "",
  remarks: "",
};

/** Call only on values that passed validate(): trims, "" becomes null, salary is a digit string. */
export function fromFormValues(v: FormValues): ApplicationInput {
  const orNull = (s: string) => (s.trim() === "" ? null : s.trim());
  return {
    company: v.company.trim(),
    job_name: v.job_name.trim(),
    status: v.status,
    mode_of_work: v.mode_of_work === "" ? null : v.mode_of_work,
    date_applied: v.date_applied === "" ? null : v.date_applied,
    salary: v.salary === "" ? null : Number(v.salary),
    contact_website: orNull(v.contact_website),
    job_url: orNull(v.job_url),
    remarks: orNull(v.remarks),
  };
}

/** What the interview form edits, in API types. scheduled_at is always an ISO string with +08:00. */
export type InterviewInput = {
  scheduled_at: string;
  mode: InterviewMode;
  outcome: Outcome;
  interviewer: string | null;
  remarks: string | null;
};

const INTERVIEW_FIELDS = ["scheduled_at", "mode", "outcome", "interviewer", "remarks"] as const satisfies readonly (keyof InterviewInput)[];

export const toInterviewCreateBody = (i: InterviewInput): InterviewInput => {
  const body: Record<string, unknown> = {};
  for (const k of INTERVIEW_FIELDS) body[k] = i[k];
  return body as InterviewInput;
};

/** Only the fields that differ from `initial`; `{}` means nothing to save. null clears interviewer/remarks. */
export function toInterviewPatchBody(initial: InterviewInput, next: InterviewInput): Partial<InterviewInput> {
  const body: Record<string, unknown> = {};
  for (const k of INTERVIEW_FIELDS) if (initial[k] !== next[k]) body[k] = next[k];
  return body as Partial<InterviewInput>;
}

/** Strings only. scheduled_at is the datetime-local value (PHT); mode is "" until the user chooses one. */
export type InterviewFormValues = {
  scheduled_at: string;
  mode: InterviewMode | "";
  interviewer: string;
  outcome: Outcome;
  remarks: string;
};

export const EMPTY_INTERVIEW_FORM: InterviewFormValues = {
  scheduled_at: "",
  mode: "",
  interviewer: "",
  outcome: "pending",
  remarks: "",
};

export const toInterviewFormValues = (i: Interview): InterviewFormValues => ({
  scheduled_at: toPhtInput(i.scheduled_at) ?? "",
  mode: i.mode,
  interviewer: i.interviewer ?? "",
  outcome: i.outcome,
  remarks: i.remarks ?? "",
});

/** Call only on values that passed validate(): trims, "" becomes null, the time gets +08:00. */
export function fromInterviewFormValues(v: InterviewFormValues): InterviewInput {
  const at = fromPhtInput(v.scheduled_at);
  if (v.mode === "" || at === null) throw new MappingError(v.mode === "" ? "mode" : "scheduled_at");
  const orNull = (s: string) => (s.trim() === "" ? null : s.trim());
  return { scheduled_at: at, mode: v.mode, outcome: v.outcome, interviewer: orNull(v.interviewer), remarks: orNull(v.remarks) };
}

/**
 * The server record as the edit form's baseline, in the same shape the form saves (trimmed, time as
 * "+08:00" to the minute), so an untouched field never differs. Throws MappingError when the stored
 * time cannot be shown in the PHT input.
 */
export const toInterviewInput = (i: Interview): InterviewInput => fromInterviewFormValues(toInterviewFormValues(i));

/** The calendar range: items, the count, whether the server cut the list at its cap, and the echoed PHT days. */
export function fromApiCalendarRange(v: unknown): CalendarRange {
  const r = obj(v, "calendar");
  if (typeof r.truncated !== "boolean") throw new MappingError("truncated");
  for (const k of ["from", "to"]) if (!isDay(str(r, k))) throw new MappingError(k);
  return { ...fromApiPage(v, fromApiAgendaInterview), truncated: r.truncated, from: str(r, "from"), to: str(r, "to") };
}
