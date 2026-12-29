"use client";

import { type ReactNode, useRef, useState } from "react";
import { type ListFilter, STATUSES, type Status } from "../lib/types";
import { Button, TextAction } from "./button";
import { Dialog } from "./dialog";
import { stampLabel } from "./status-stamp";

// DESIGN.md 6.15. Exactly one stage is chosen at a time: All, a status, or the Follow-up view (never a status value).
export type Stage = "all" | ListFilter;
/** Stage -> number the list would show. A missing key is not known yet (loading): the number is left out. */
export type Counts = Partial<Record<Stage, number>>;

export const CLOSED: readonly Status[] = ["accepted", "rejected", "withdrawn", "ghosted"];
const OPEN: readonly Stage[] = ["all", ...STATUSES.filter((s) => !CLOSED.includes(s)), "follow_up"];

export const stageLabel = (s: Stage) => (s === "all" ? "All" : s === "follow_up" ? "Follow-up" : stampLabel(s));

function StageButton({ stage, value, counts, onChange, ruled = false }: { stage: Stage; value: Stage; counts: Counts; onChange: (s: Stage) => void; ruled?: boolean }) {
  const chosen = stage === value;
  return (
    <button
      type="button"
      aria-pressed={chosen}
      onClick={() => onChange(stage)}
      className={`flex min-h-11 w-full items-center justify-between gap-2 rounded-sm px-3 text-left text-body-medium transition-colors duration-100 ${ruled ? "border border-border-subtle" : ""} ${
        chosen ? "bg-primary-tint font-semibold text-primary" : "hover:bg-surface-subtle"
      }`}
    >
      <span>{stageLabel(stage)}</span>
      {counts[stage] !== undefined && (
        <span className={`text-caption font-medium tabular-nums ${chosen ? "text-primary" : "text-text-muted"}`}>{counts[stage]}</span>
      )}
    </button>
  );
}

const sum = (counts: Counts) => (CLOSED.every((s) => counts[s] !== undefined) ? CLOSED.reduce((n, s) => n + (counts[s] ?? 0), 0) : undefined);

// The rail (1024 and up): a panel with Add application, the stages, a native "Closed" disclosure that opens
// by itself while one of its stages is chosen, and the filters (`children`, 6.16) under them.
export function StageRail({
  value,
  counts,
  onChange,
  onAdd,
  children,
}: {
  value: Stage;
  counts: Counts;
  onChange: (s: Stage) => void;
  onAdd: () => void;
  children?: ReactNode;
}) {
  const [userOpen, setUserOpen] = useState(false);
  const closed = sum(counts);
  return (
    <aside className="rounded-sheet bg-surface-card p-2 shadow-panel xl:p-2.5">
      <Button onClick={onAdd} className="mb-2.5 w-full">
        Add application
      </Button>
      <div role="group" aria-label="Stage" className="flex flex-col">
        {OPEN.map((s) => (
          <StageButton key={s} stage={s} value={value} counts={counts} onChange={onChange} />
        ))}
        <details open={userOpen || CLOSED.includes(value as Status)} onToggle={(e) => setUserOpen(e.currentTarget.open)} className="group">
          <summary className="mt-1.5 flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-sm border-t border-border-subtle px-3 font-semibold text-text-secondary [&::-webkit-details-marker]:hidden">
            <span aria-hidden className="size-0 border-y-[5px] border-l-[7px] border-y-transparent border-l-current group-open:rotate-90" />
            <span className="mr-auto">Closed</span>
            {closed !== undefined && <span className="text-caption font-medium tabular-nums text-text-muted">{closed}</span>}
          </summary>
          {CLOSED.map((s) => (
            <StageButton key={s} stage={s} value={value} counts={counts} onChange={onChange} />
          ))}
        </details>
      </div>
      {children}
    </aside>
  );
}

// The sheet (under 1024): a bottom sheet opened by the thumb bar's stage button. "Show" takes initial
// focus; Clear all (only while a chip exists) sits at the right of it. `children` are the filters, the sort
// and the view toggle at full width; the sticky footer button closes it and says how many rows it would show.
export function StageSheet({
  open,
  onClose,
  value,
  counts,
  onChange,
  shown,
  canClear,
  onClearAll,
  children,
}: {
  open: boolean;
  onClose: () => void;
  value: Stage;
  counts: Counts;
  onChange: (s: Stage) => void;
  shown: number;
  canClear: boolean;
  onClearAll: () => void;
  children?: ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  // Clear all leaves the page once nothing is set, so focus goes to the title first.
  const clear = () => {
    heading.current?.focus();
    onClearAll();
  };
  return (
    <Dialog sheet focusTitle open={open} onClose={onClose} title="Show" headingRef={heading} headerAction={canClear && <TextAction onClick={clear}>Clear all</TextAction>}>
      <div role="group" aria-label="Stage" className="mt-2 mb-3 grid grid-cols-2 gap-1.5">
        {[...OPEN, ...CLOSED].map((s) => (
          <StageButton key={s} stage={s} value={value} counts={counts} onChange={onChange} ruled />
        ))}
      </div>
      {children}
      {/* The sheet pads its bottom by 1.5rem plus the safe-area inset; the footer reaches past all of it. */}
      <div className="sticky -bottom-[calc(1.5rem+env(safe-area-inset-bottom))] -mb-[calc(1.5rem+env(safe-area-inset-bottom))] bg-surface-card pt-2 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
        <Button onClick={onClose} className="w-full">
          Show {shown} {shown === 1 ? "application" : "applications"}
        </Button>
      </div>
    </Dialog>
  );
}
