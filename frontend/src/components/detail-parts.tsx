"use client";

import { type ReactNode, useId } from "react";
import Link from "next/link";
import { formatDate, formatDateTimePHT, formatPeso } from "../lib/format";
import { isUpcoming } from "../lib/interviews";
import { type AgendaInterview, type Application, interviewMode, workModeLabel } from "../lib/types";
import { TextAction } from "./button";
import { AddToCalendar } from "./calendar";
import { Icon } from "./icon";
import { StatusStamp } from "./status-stamp";

// DESIGN.md 6.6, 6.19 and 6.20: the pieces of the application detail (the desktop panel and the phone sheet).
// Presentational. The screen decides what Edit and Delete do and which interview is the next one.
const wrap = "[overflow-wrap:anywhere]";

// A symbol: 44 x 44 hit area, the drawing smaller inside (24px on the application, 18px on interview rows
// and the next-interview box). Edit is neutral; Delete is red only on the application and the box (`danger`).
// `disabled` keeps the same element (aria-disabled, muted, click ignored), as TextAction does.
function Symbol({ label, icon, small = false, danger = false, disabled = false, href, onClick }: { label: string; icon: "edit" | "delete"; small?: boolean; danger?: boolean; disabled?: boolean; href?: string; onClick?: () => void }) {
  const tone = disabled ? "cursor-not-allowed text-text-muted" : `hover:bg-surface-subtle ${danger ? "text-error-text" : "text-text-secondary"}`;
  const cls = `flex size-11 shrink-0 items-center justify-center rounded-sm ${tone} ${small ? "[&>svg]:size-[18px]" : ""}`;
  const body = <Icon name={icon} />;
  const off = disabled || undefined;
  return href ? (
    // Next's Link skips navigation when the click's default is prevented.
    <Link href={href} aria-label={label} title={label} aria-disabled={off} onClick={(e) => disabled && e.preventDefault()} className={cls}>
      {body}
    </Link>
  ) : (
    <button type="button" aria-label={label} title={label} aria-disabled={off} onClick={() => !disabled && onClick?.()} className={cls}>
      {body}
    </button>
  );
}

/** h1 job title, the company under it, and the symbols Edit (a link) and Delete at the right. */
export function DetailHeader({ application: a, editHref, onDelete, disabled = false }: { application: Application; editHref: string; onDelete: () => void; disabled?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <h1 tabIndex={-1} className={`text-page-title outline-none ${wrap}`}>{a.job_name}</h1>
        <p className={`text-body text-text-secondary ${wrap}`}>{a.company}</p>
      </div>
      <div className="-mt-1 -mr-2 flex shrink-0">
        <Symbol label="Edit application" icon="edit" href={editHref} disabled={disabled} />
        <Symbol label="Delete application" icon="delete" danger disabled={disabled} onClick={onDelete} />
      </div>
    </div>
  );
}

const meta = (i: AgendaInterview) => [interviewMode(i.mode)?.label, i.interviewer].filter(Boolean).join(" · ");

/** The box at the top of the desktop detail, shown only while an interview is ahead. `when` is its heading's
 *  second part ("In 5 days"); what it says today or tomorrow is open for stage 5. */
export function NextInterviewBox({ interview: i, when, onEdit, onDelete }: { interview: AgendaInterview; when: string; onEdit: () => void; onDelete: () => void }) {
  return (
    <section aria-label="Next interview" className="flex flex-col gap-1 rounded-sheet bg-primary-tint px-4 pt-2.5 pb-4">
      <div className="flex min-h-6 items-center justify-between">
        <p className="text-caption-bold">Next interview · {when}</p>
        <div className="-my-2.5 -mr-3 flex">
          <Symbol label="Edit interview" icon="edit" small onClick={onEdit} />
          <Symbol label="Delete interview" icon="delete" small danger onClick={onDelete} />
        </div>
      </div>
      <p className="text-next-interview">{formatDateTimePHT(i.scheduled_at) ?? "Date unavailable"}</p>
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0 text-caption">
          <p className={wrap}>{meta(i)}</p>
          {i.remarks && <p className={`whitespace-pre-line text-text-secondary ${wrap}`}>{i.remarks}</p>}
        </div>
        <AddToCalendar interview={i} button />
      </div>
    </section>
  );
}

/** Salary, work mode and date applied in one row of tiles; a fact that is missing has no tile. */
export function FactTiles({ application: a }: { application: Application }) {
  const facts = [
    ["Monthly gross", formatPeso(a.salary, { perMonth: false })],
    ["Work mode", workModeLabel(a.mode_of_work) ?? null],
    ["Applied", formatDate(a.date_applied)],
  ].filter((f): f is [string, string] => !!f[1]);
  if (!facts.length) return null;
  return (
    <dl className="flex flex-wrap gap-2">
      {facts.map(([label, value]) => (
        <div key={label} className="flex flex-auto flex-col rounded-sm border border-border-subtle px-2.5 py-2 whitespace-nowrap">
          <dt className="text-caption text-text-secondary">{label}</dt>
          <dd className="font-semibold tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The "Interviews" heading with Add interview, then the rows in the order given, or `empty` ("No interviews yet." or
 *  "No past interviews." when the box shows the next one). A row still ahead also offers Add to calendar. */
export function InterviewsSection({
  rows,
  empty,
  onAdd,
  onEdit,
  onDelete,
  now,
  guide,
}: {
  // The "How to add this to your calendar" action (CalendarGuide, 6.6), shown under the rows. The caller passes it only when a row is ahead.
  guide?: ReactNode;
  rows: AgendaInterview[];
  empty: string;
  onAdd: () => void;
  onEdit: (i: AgendaInterview) => void;
  onDelete: (i: AgendaInterview) => void;
  now: number;
}) {
  const heading = useId();
  return (
    <section aria-labelledby={heading} className="flex flex-col">
      <div className="flex min-h-11 items-center justify-between">
        <h3 id={heading} className="text-body-medium">
          Interviews
        </h3>
        <TextAction onClick={onAdd}>Add interview</TextAction>
      </div>
      {rows.length === 0 ? (
        <p className="text-caption text-text-muted">{empty}</p>
      ) : (
        <ul className="divide-y divide-border-subtle">
          {rows.map((i) => {
            const when = formatDateTimePHT(i.scheduled_at) ?? "Date unavailable";
            return (
              <li key={i.id} className="flex flex-col gap-0.5 py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <p className={`min-w-0 font-semibold tabular-nums ${wrap}`}>{when}</p>
                  <div className="-my-2.5 -mr-3 flex">
                    <Symbol label={`Edit interview, ${when}`} icon="edit" small onClick={() => onEdit(i)} />
                    <Symbol label={`Delete interview, ${when}`} icon="delete" small onClick={() => onDelete(i)} />
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0 text-caption">
                    <p className={`text-text-secondary ${wrap}`}>{meta(i)}</p>
                    {i.remarks && <p className={`whitespace-pre-line text-text-muted ${wrap}`}>{i.remarks}</p>}
                  </div>
                  <StatusStamp value={i.outcome} compact className="w-20" />
                </div>
                {isUpcoming(i, now) && (
                  <div className="-ml-2">
                    <AddToCalendar interview={i} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {guide}
    </section>
  );
}

export type DetailTab = "overview" | "interviews" | "notes";
const TABS: readonly { value: DetailTab; label: string }[] = [
  { value: "overview", label: "Overview" },
  { value: "interviews", label: "Interviews" },
  { value: "notes", label: "Notes" },
];

/** The phone sheet's three tabs: a group named Section, buttons with aria-pressed, a 3px line under the chosen one. */
export function DetailTabs({ value, onChange }: { value: DetailTab; onChange: (t: DetailTab) => void }): ReactNode {
  return (
    <div role="group" aria-label="Section" className="flex border-b border-border-subtle">
      {TABS.map((t) => (
        <button
          key={t.value}
          type="button"
          aria-pressed={value === t.value}
          onClick={() => onChange(t.value)}
          className={`min-h-12 flex-1 border-b-[3px] px-3 text-body transition-colors duration-100 focus-visible:-outline-offset-2 ${
            value === t.value ? "border-primary font-semibold text-primary" : "border-transparent font-medium text-text-secondary hover:bg-surface-subtle"
          }`}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}
