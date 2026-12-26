"use client";

import { Button } from "@/components/button";
import { Select } from "@/components/fields";
import { clip, columnCells, type Defaults } from "@/lib/import";
import { dateOrder, type DateOrder, type Mode, type Target } from "@/lib/import-map";
import { WORK_MODES } from "@/lib/types";

const TARGETS: { value: Target; label: string }[] = [
  { value: "company", label: "Company" },
  { value: "job_name", label: "Job name" },
  { value: "status", label: "Status" },
  { value: "mode_of_work", label: "Mode of work" },
  { value: "job_url", label: "Job URL" },
  { value: "date_applied", label: "Date applied" },
  { value: "remarks", label: "Remarks" },
  { value: "source", label: 'Remarks as "Source: …"' },
  { value: "ignore", label: "Ignore" },
];
const label = (t: Target) => TARGETS.find((x) => x.value === t)?.label ?? t;
// Remarks and source may repeat; every other target takes one column.
const SINGLE = TARGETS.map((t) => t.value).filter((t) => t !== "remarks" && t !== "source" && t !== "ignore");

type Props = {
  head: string[];
  body: string[][];
  mapping: Target[];
  mode: Mode | ""; // "" is Not set
  pick: DateOrder | "";
  onMapping: (m: Target[]) => void;
  onMode: (m: Mode | "") => void;
  onPick: (o: DateOrder | "") => void;
  onNext: (defaults: Defaults) => void;
  onBack: () => void;
};

// Headers are shown as clipped React text only. Errors are fixed text: no cell value is ever repeated.
export function ColumnStep({ head, body, mapping, mode, pick, onMapping, onMode, onPick, onNext, onBack }: Props) {
  const errors =
    head.length === 1
      ? ["Only one column was found. Paste a table with separate company and job name columns, with a header row."]
      : [
          ...(mapping.includes("company") ? [] : ["Map a column to company."]),
          ...(mapping.includes("job_name") ? [] : ["Map a column to job name."]),
          ...SINGLE.filter((t) => mapping.filter((m) => m === t).length > 1).map((t) => `Only one column can be ${label(t)}.`),
        ];
  const dates = mapping.includes("date_applied") ? dateOrder(columnCells(head, body, mapping, "date_applied")) : null;
  const ask = !!dates && !dates.order && !dates.conflict && dates.ambiguous > 0;
  const order = dates?.order ?? (ask && pick ? pick : undefined);
  const blocked = errors.length > 0 || (ask && !pick);

  return (
    <section aria-label="Columns" className="mt-4 flex flex-col gap-4">
      <p className="text-body text-text-secondary">
        Say what each column holds. Talaan guessed from the header names: change any that are wrong.
      </p>
      <div className="flex flex-col gap-4 [overflow-wrap:anywhere]">
        {head.map((h, i) => (
          <Select
            key={i}
            label={clip(h.trim()) || `Column ${i + 1}`}
            value={mapping[i]}
            onChange={(e) => onMapping(mapping.map((m, k) => (k === i ? (e.target.value as Target) : m)))}
          >
            {TARGETS.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </Select>
        ))}
      </div>
      {errors.length > 0 && (
        <div role="alert" className="flex flex-col gap-1">
          {errors.map((m) => (
            <p key={m} className="text-caption text-error-text">
              {m}
            </p>
          ))}
        </div>
      )}
      {!mapping.includes("mode_of_work") && (
        <Select label="No work-mode column: set all rows to" value={mode} onChange={(e) => onMode(e.target.value as Mode | "")}>
          <option value="">Not set</option>
          {WORK_MODES.map((m) => (
            <option key={m.value} value={m.value}>
              {m.label}
            </option>
          ))}
        </Select>
      )}
      {dates?.order && <p className="text-caption text-text-muted">Dates read as {dates.order === "dmy" ? "day/month" : "month/day"}</p>}
      {dates?.conflict && (
        <p className="text-caption text-text-muted">
          Some dates read as day/month and others as month/day. Unclear ones need a pick in the preview.
        </p>
      )}
      {ask && (
        <Select
          label="Dates like 03/04/2026 are"
          placeholder="Choose one"
          value={pick}
          error={pick ? undefined : "Choose how to read the dates."}
          onChange={(e) => onPick(e.target.value as DateOrder)}
        >
          <option value="dmy">Day/month (3 April)</option>
          <option value="mdy">Month/day (4 March)</option>
        </Select>
      )}
      <div className="flex flex-wrap gap-3">
        <Button onClick={() => onNext({ mode, dateOrder: order })} disabled={blocked}>
          Next
        </Button>
        <Button variant="ghost" onClick={onBack}>
          Back
        </Button>
      </div>
    </section>
  );
}
