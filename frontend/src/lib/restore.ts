// Restore a JSON backup (app/imports/restore.py): file -> preview -> restore. The file is sent as it
// is, and nothing is stored in the browser. Error text names the record and the field, never a value.
import { ApiError, errorMessage, request } from "./http";

export const MAX_BYTES = 3_670_016; // the API's body cap (3.5 MiB)
export const TOO_LARGE = "This backup is over 3.5 MB, too large to restore here. Email me and I'll help you restore it.";
const NOT_JSON = "This file is not valid JSON. It may be cut off.";

export type Backup = { applications: { company: string; job_name: string }[] };
export type RestoreAnswer = {
  exported_at: string;
  options: { active_only: boolean; include_salary: boolean; include_contacts: boolean };
  new_applications: number;
  new_interviews: number;
  existing_applications: number;
  interviews_not_added: number;
  items: { index: number; match: { id: number; company: string; job_name: string } | null }[];
};

/** The parsed file, or why it cannot be sent. The server checks what is inside. */
export async function readBackup(file: File): Promise<{ backup: Backup } | { error: string }> {
  if (file.size > MAX_BYTES) return { error: TOO_LARGE };
  try {
    return { backup: JSON.parse(await file.text()) as Backup };
  } catch {
    return { error: NOT_JSON };
  }
}

export const previewRestore = (body: Backup) => request<RestoreAnswer>("/api/v1/restore/preview", { method: "POST", body });
export const restoreBackup = (body: Backup) => request<RestoreAnswer>("/api/v1/restore", { method: "POST", body });

function issueText(loc: unknown[], msg: string): string {
  const [, , app, , interview] = loc;
  const last = loc[loc.length - 1];
  const where = [
    `Application ${Number(app) + 1}`,
    typeof interview === "number" && `interview ${interview + 1}`,
    typeof last === "string" && last !== "applications" && last.replaceAll("_", " "),
  ];
  return `${where.filter(Boolean).join(", ")}: ${msg.replace(/^Value error, /, "")}`;
}

export function restoreError(e: unknown, phase: "preview" | "restore"): { message: string; issues: string[] } {
  if (e instanceof ApiError) {
    if (e.origin === "asleep") return { message: errorMessage(e)!, issues: [] };
    // A restore skips what exists, so sending it again never makes copies.
    if (phase === "restore" && (e.status === 0 || e.status >= 500))
      return { message: "No answer from the server. The restore may have gone through. It is safe to try again: nothing is added twice.", issues: [] };
    if (e.status === 413) return { message: TOO_LARGE, issues: [] };
    if (e.status === 409) return { message: e.detail, issues: [] }; // our own fixed text
    if (e.status === 422 && Array.isArray(e.detailRaw)) {
      const errors = e.detailRaw as { loc: unknown[]; msg: string }[];
      const issues = errors.filter((d) => typeof d.loc[2] === "number").map((d) => issueText(d.loc, d.msg));
      if (issues.length) return { message: "Nothing was restored. Some records in this file are not valid.", issues };
      // One problem with the file as a whole; a field outside the records is just as unusable.
      return { message: errors[0]?.loc.length === 1 ? errors[0].msg : "This is not a Talaan backup.", issues: [] };
    }
  }
  return { message: errorMessage(e) ?? "Something went wrong. Try again.", issues: [] };
}
