"use client";

import { Select, TextField } from "@/components/fields";
import { stampLabel } from "@/components/status-stamp";
import { clip, type Field, type ImportRow, validateRow } from "@/lib/import";
import { isDay, phtToday } from "@/lib/calendar";
import { STATUSES, WORK_MODES } from "@/lib/types";

const LABELS: Record<Field, string> = {
  company: "Company",
  job_name: "Job name",
  status: "Status",
  mode_of_work: "Mode",
  job_url: "Job URL",
  date_applied: "Date applied",
  remarks: "Remarks",
};

const chip = "inline-flex min-h-6 items-center rounded-xs border px-2 text-caption";
const neutral = `${chip} border-border-subtle bg-surface-subtle text-text-secondary`;
const warn = `${chip} border-error-border bg-error-bg text-error-text`;

type Props = {
  rows: ImportRow[];
  ticked: boolean[];
  notes: Record<number, string[]>; // reasons from a 422 with no field of their own
  disabled: boolean;
  onTick: (i: number, on: boolean) => void;
  onEdit: (i: number, row: ImportRow) => void;
};

// One card per row; the three controls wrap (no breakpoint needed), so there is never a wide table to scroll sideways.
export function PreviewList({ rows, ticked, notes, disabled, onTick, onEdit }: Props) {
  return (
    <ul className="flex flex-col gap-3">
      {rows.map((r, i) => {
        const n = i + 1;
        const edit = (patch: Partial<ImportRow>) => {
          const next = { ...r, ...patch };
          onEdit(i, { ...next, errors: { ...validateRow(next, phtToday()), ...r.serverErrors } });
        };
        const errors = Object.entries(r.errors) as [Field, string][];
        const fix = errors.length > 0 || (notes[i]?.length ?? 0) > 0;
        return (
          <li key={i} className="flex flex-col gap-3 rounded-sheet border border-border-subtle bg-surface-card p-4">
            <div className="flex items-start gap-3">
              <label className="-m-3 flex size-11 shrink-0 cursor-pointer items-center justify-center">
                <input
                  type="checkbox"
                  checked={ticked[i] ?? false}
                  disabled={disabled}
                  onChange={(e) => onTick(i, e.target.checked)}
                  aria-label={`Import row ${n}`}
                  className="size-5 accent-primary"
                />
              </label>
              <span className="w-6 shrink-0 text-caption text-text-muted tabular-nums">{n}</span>
              {/* Plain text children: React escapes them, so a pasted tag stays text. */}
              <div className="min-w-0 flex-1">
                <p className="text-body-medium text-text-primary [overflow-wrap:anywhere]">{r.company}</p>
                <p className="text-body text-text-secondary [overflow-wrap:anywhere]">{r.job_name}</p>
              </div>
            </div>
            {(r.tracked || r.repeatOf !== null || r.near || r.cellCount || r.bare || r.remarksClipped || fix) && (
              <div className="flex flex-wrap gap-2">
                {r.tracked && <span className={neutral}>Already tracked</span>}
                {r.repeatOf !== null && <span className={neutral}>Repeated in paste (row {r.repeatOf + 1})</span>}
                {r.near && (
                  <span className={`${neutral} [overflow-wrap:anywhere]`}>
                    Might be the same as: {r.near.company} - {r.near.job_name}
                  </span>
                )}
                {r.cellCount && <span className={neutral}>Row has {r.cellCount.got} cells, expected {r.cellCount.want}</span>}
                {r.bare && <span className={neutral}>Only company and job name</span>}
                {r.remarksClipped && <span className={neutral}>Notes shortened</span>}
                {fix && <span className={warn}>Needs fix</span>}
              </div>
            )}
            {fix && (
              <ul className="flex flex-col gap-1 text-caption text-error-text">
                {errors.map(([f, msg]) => (
                  <li key={f}>
                    {LABELS[f]}: {msg}
                  </li>
                ))}
                {notes[i]?.map((m, k) => <li key={`${k}-${m}`}>{m}</li>)}
              </ul>
            )}
            <div className="flex flex-wrap gap-3">
              <Select
                label="Status"
                aria-label={`Status, row ${n}`}
                placeholder="Choose a status"
                className="min-w-40 flex-1"
                value={(STATUSES as readonly string[]).includes(r.status) ? r.status : ""}
                disabled={disabled}
                onChange={(e) => edit({ status: e.target.value })}
              >
                {STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {stampLabel(s)}
                  </option>
                ))}
              </Select>
              <Select
                label="Mode"
                aria-label={`Mode, row ${n}`}
                placeholder="Choose a mode"
                className="min-w-40 flex-1"
                // "" is the placeholder for an unrecognised word, so Not set has its own value.
                value={r.mode_of_work === "" ? "not_set" : WORK_MODES.some((m) => m.value === r.mode_of_work) ? r.mode_of_work : ""}
                disabled={disabled}
                onChange={(e) => edit({ mode_of_work: e.target.value === "not_set" ? "" : e.target.value })}
              >
                <option value="not_set">Not set</option>
                {WORK_MODES.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </Select>
              {/* A pasted date that is not a real YYYY-MM-DD was blanked at parse time; the pasted text shows under the input
                  and the row needs a fix until a valid date is picked. */}
              <TextField
                label="Date applied"
                aria-label={`Date applied, row ${n}`}
                type="date"
                className="min-w-40 flex-1"
                value={isDay(r.date_applied) ? r.date_applied : ""}
                helper={r.pastedDate ? `Pasted: ${clip(r.pastedDate)}` : undefined}
                disabled={disabled}
                onChange={(e) => edit({ date_applied: e.target.value })}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
