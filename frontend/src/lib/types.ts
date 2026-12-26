import type { IconName } from "@/components/icon";

// Values match the API enums exactly (app/applications/models.py ApplicationStatus,
// app/interviews/models.py InterviewOutcome).
export const STATUSES = [
  "saved",
  "applied",
  "screening",
  "interviewing",
  "offered",
  "accepted",
  "rejected",
  "withdrawn",
  "ghosted",
] as const;
export const OUTCOMES = ["pending", "good", "bad"] as const;

export type Status = (typeof STATUSES)[number];
export type Outcome = (typeof OUTCOMES)[number];

// Invite status as the admin API sends it (app/auth/invites.py status()); not an application status.
export type InviteStatus = "unused" | "used" | "expired";

// Access-token status as the API sends it (app/auth/schemas.py ApiTokenItem.status).
export type TokenStatus = "active" | "expired" | "revoked";

// Field names match the API exactly (app/applications/schemas.py ApplicationRead,
// app/interviews/schemas.py InterviewRead). DESIGN.md says "job title" and "notes";
// the API says job_name and remarks.
export type WorkMode = "on_site" | "hybrid" | "remote";
export type InterviewMode = "on_site" | "online" | "async";

export const WORK_MODES = [
  { value: "on_site", label: "On-site" },
  { value: "hybrid", label: "Hybrid" },
  { value: "remote", label: "Remote" },
] as const satisfies readonly { value: WorkMode; label: string }[];

export const INTERVIEW_MODES = [
  { value: "on_site", label: "On-site", icon: "apartment" },
  { value: "online", label: "Online", icon: "videocam" },
  { value: "async", label: "Async", icon: "schedule" },
] as const satisfies readonly { value: InterviewMode; label: string; icon: IconName }[];

// The one place a mode value turns into its label (and icon).
export const workModeLabel = (m: WorkMode | null) => WORK_MODES.find((x) => x.value === m)?.label;
export const interviewMode = (m: InterviewMode) => INTERVIEW_MODES.find((x) => x.value === m);

export type Application = {
  id: number;
  company: string;
  job_name: string;
  contact_website: string | null;
  job_url: string | null; // where the posting was found; the detail links it, the form checks it for a duplicate
  contact_email: string | null; // typed, not shown (not in DESIGN.md section 2)
  status: Status;
  salary: number | null; // monthly gross, PHP
  mode_of_work: WorkMode | null; // null is Not set
  remarks: string | null;
  date_applied: string | null; // "YYYY-MM-DD"
  created_at: string;
  updated_at: string;
};

// The follow-up list (GET /applications?follow_up=true): each row is an application plus how long it
// has been quiet. Rows of every other list carry no follow_up part.
export type FollowUp = { idle_days: number; last_activity: "applied" | "interview" };
export type ListRow = Application & { follow_up?: FollowUp };
// The Applications list's filter: one status, or the follow-up view. Never a status value itself.
export const FOLLOW_UP = "follow_up" as const;
export type ListFilter = Status | typeof FOLLOW_UP;

// The list's sort, equal to the API's `sort` and `order` (app/applications/router.py). The follow-up
// view has its own order and takes neither.
export const SORT_KEYS = ["date_applied", "updated_at", "company", "status"] as const;
export type SortKey = (typeof SORT_KEYS)[number];
export type ListSort = { sort: SortKey; order: "asc" | "desc" };
export const DEFAULT_SORT: ListSort = { sort: "date_applied", order: "desc" };
// The direction each key starts in; a URL with a sort but no order means this.
export const NATURAL_ORDER: Record<SortKey, ListSort["order"]> = { date_applied: "desc", updated_at: "desc", company: "asc", status: "asc" };

export type Interview = {
  id: number;
  job_application_id: number;
  interviewer: string | null;
  scheduled_at: string; // ISO 8601 with offset
  mode: InterviewMode;
  outcome: Outcome;
  remarks: string | null;
  created_at: string;
  updated_at: string;
};

/** One row of the interviews agenda (GET /interviews): an interview plus its application's names. */
export type AgendaInterview = Interview & { company: string; job_name: string };

/** GET /interviews/calendar: the interviews of a PHT date range (at most 200; `truncated` = rows are missing). */
export type CalendarRange = { items: AgendaInterview[]; total: number; truncated: boolean; from: string; to: string };
