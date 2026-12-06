import type { Field } from "./import";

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
export function guessColumns(head: string[]): Target[] {
  const taken = new Set<Target>();
  return head.map((name) => {
    const t = LOOKUP.get(normHeader(name)) ?? "ignore";
    if (t === "ignore" || t === "remarks" || t === "source") return t;
    if (taken.has(t)) return "ignore";
    taken.add(t);
    return t;
  });
}
