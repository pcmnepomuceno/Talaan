// The enum lists live in lib/types.ts (lib never imports from components); re-exported here.
import { type InviteStatus, OUTCOMES, STATUSES, type Outcome, type Status, type TokenStatus } from "../lib/types";

export { type InviteStatus, OUTCOMES, STATUSES, type Outcome, type Status, type TokenStatus };

type Value = Status | Outcome | InviteStatus | TokenStatus;

// DESIGN.md 3.2: sentence-case label plus text, bg and border tokens. Full class names so
// Tailwind can see them. Outcomes reuse saved, offered and rejected.
const stamps: Record<Value, [label: string, cls: string]> = {
  saved: ["Saved", "text-status-saved-text bg-status-saved-bg border-status-saved-border"],
  applied: ["Applied", "text-status-applied-text bg-status-applied-bg border-status-applied-border"],
  screening: ["Screening", "text-status-screening-text bg-status-screening-bg border-status-screening-border"],
  interviewing: [
    "Interviewing",
    "text-status-interviewing-text bg-status-interviewing-bg border-status-interviewing-border",
  ],
  offered: ["Offered", "text-status-offered-text bg-status-offered-bg border-status-offered-border"],
  accepted: ["Accepted", "text-status-accepted-text bg-status-accepted-bg border-status-accepted-border"],
  rejected: ["Rejected", "text-status-rejected-text bg-status-rejected-bg border-status-rejected-border"],
  withdrawn: ["Withdrawn", "text-status-withdrawn-text bg-status-withdrawn-bg border-status-withdrawn-border"],
  ghosted: ["Ghosted", "text-status-ghosted-text bg-status-ghosted-bg border-status-ghosted-border"],
  pending: ["Pending", "text-status-saved-text bg-status-saved-bg border-status-saved-border"],
  good: ["Good", "text-status-offered-text bg-status-offered-bg border-status-offered-border"],
  bad: ["Bad", "text-status-rejected-text bg-status-rejected-bg border-status-rejected-border"],
  // Invites (admin page) reuse applied, offered and withdrawn.
  unused: ["Unused", "text-status-applied-text bg-status-applied-bg border-status-applied-border"],
  used: ["Used", "text-status-offered-text bg-status-offered-bg border-status-offered-border"],
  // Access tokens (Account) reuse offered, rejected and, like invites, withdrawn for expired.
  active: ["Active", "text-status-offered-text bg-status-offered-bg border-status-offered-border"],
  revoked: ["Revoked", "text-status-rejected-text bg-status-rejected-bg border-status-rejected-border"],
  expired: ["Expired", "text-status-withdrawn-text bg-status-withdrawn-bg border-status-withdrawn-border"],
};

export function stampLabel(value: Value) {
  return stamps[value][0];
}

// DESIGN.md 6.4: flat rectangle, no dot or icon; the label always shows.
// `compact` (v3.0 rows and interview rows): 24 high, padding 0 8, label centered; `className` gives the
// fixed width that makes a column of stamps line up (104 in the list, 80 on interview rows).
export function StatusStamp({ value, compact = false, className = "" }: { value: Value; compact?: boolean; className?: string }) {
  const [label, cls] = stamps[value];
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-xs border text-stamp-label whitespace-nowrap ${compact ? "h-6 justify-center px-2" : "h-7 px-2.5"} ${cls} ${className}`}
    >
      {label}
    </span>
  );
}
