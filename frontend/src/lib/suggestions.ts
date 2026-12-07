// Suggestions inbox calls (cookie session only; an API token can add suggestions but never read or
// decide them). Field names match the API (app/suggestions/schemas.py SuggestionRead).
import { request } from "./http";
import type { Status } from "./types";

export type SuggestionType = "new_application" | "status_change" | "discovered_job";
export type SuggestionSource = "gmail_script" | "job_alert" | "discord" | "api";

// One of the user's applications that might be the same job. A flag only: nothing is blocked or merged.
export type NearApplication = { id: number; company: string; job_name: string };
// An inbox flag also says which kind: "exact" is the application an accept would link to. (The import
// preview's near has no kind, so it keeps NearApplication.)
export type SuggestionNear = NearApplication & { kind: "exact" | "near" };

export type Suggestion = {
  id: number;
  type: SuggestionType;
  status: "pending" | "accepted" | "dismissed";
  company: string;
  job_title: string;
  proposed_status: Status | null;
  event_date: string | null; // YYYY-MM-DD
  job_url: string | null;
  source: SuggestionSource;
  rule_label: string | null;
  from_domain: string | null;
  created_at: string;
  decided_at: string | null;
  accepted_application_id: number | null;
  application: { id: number; company: string; job_name: string; status: Status } | null;
  near: SuggestionNear | null; // set only on pending new_application and discovered_job list items
};

// The two 404 details of accept/dismiss. The backend defines the same values in app/suggestions/router.py
// and tests/suggestions/test_contract.py keeps them equal. The UI branches on these.
export const SUGGESTION_GONE = "Suggestion not found.";
export const APPLICATION_GONE = "Application not found.";

export const listSuggestions = () => request<{ items: Suggestion[]; pending_count: number }>("/api/v1/suggestions?status=pending");

export const suggestionCount = async () => (await request<{ pending: number }>("/api/v1/suggestions/count")).pending;

export type Accepted = Suggestion & { already_tracked: boolean };
export const acceptSuggestion = (id: number, applicationId?: number) =>
  request<Accepted>(`/api/v1/suggestions/${id}/accept`, {
    method: "POST",
    body: applicationId === undefined ? undefined : { application_id: applicationId },
  });

export const dismissSuggestion = (id: number) => request<Suggestion>(`/api/v1/suggestions/${id}/dismiss`, { method: "POST" });

// The picker for an unmatched status change: the 100 last-updated applications (the API's page cap).
export type ApplicationChoice = { id: number; company: string; job_name: string };
export const listApplicationChoices = () => request<{ items: ApplicationChoice[]; total: number }>("/api/v1/applications?limit=100&sort=updated_at&order=desc");
