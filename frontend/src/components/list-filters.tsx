"use client";

import { type FocusEvent, type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { WORK_MODES, type WorkMode } from "../lib/types";
import { TextAction } from "./button";
import { Icon } from "./icon";
import { type Stage, stageLabel } from "./stage-list";

// DESIGN.md 6.16: the filters, their chips, Clear all and the Follow-up note. Controlled: the screen
// keeps `Filters`, the stage and the search, and applies them (the server does the matching, stage 5).
export type ModeKey = WorkMode | "not_set";
export type Filters = { from: string; to: string; modes: ModeKey[]; interview: boolean };
export const NO_FILTERS: Filters = { from: "", to: "", modes: [], interview: false };
export const MODE_CHOICES: readonly { value: ModeKey; label: string }[] = [...WORK_MODES, { value: "not_set", label: "Not set" }];

/** True while a date, work mode or interview filter is set (the search and the stage are not filters here). */
export const filtersSet = (f: Filters) => !!(f.from || f.to || f.modes.length || f.interview);

const SHORT = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
const short = (ymd: string) => SHORT.format(new Date(`${ymd}T00:00:00Z`));

export type ChipKey = "stage" | "search" | "date" | "mode" | "interview";
export type Chip = { key: ChipKey; label: string };

/** One chip per setting that is on, in the order of 6.16. None in the Follow-up view. */
export function activeChips({ stage, search, filters: f }: { stage: Stage; search: string; filters: Filters }): Chip[] {
  if (stage === "follow_up") return [];
  const chips: Chip[] = [];
  if (stage !== "all") chips.push({ key: "stage", label: `Status: ${stageLabel(stage)}` });
  if (search.trim()) chips.push({ key: "search", label: `Search: ${search.trim()}` });
  if (f.from || f.to) {
    const range = f.from && f.to ? `${short(f.from)} to ${short(f.to)}` : f.from ? `From ${short(f.from)}` : `Until ${short(f.to)}`;
    chips.push({ key: "date", label: `Applied: ${range}` });
  }
  if (f.modes.length) chips.push({ key: "mode", label: `Work mode: ${MODE_CHOICES.filter((m) => f.modes.includes(m.value)).map((m) => m.label).join(", ")}` });
  if (f.interview) chips.push({ key: "interview", label: "Has interview" });
  return chips;
}

export function FilterChips({
  stage,
  search,
  filters,
  onRemove,
  onClearAll,
}: {
  stage: Stage;
  search: string;
  filters: Filters;
  onRemove: (key: ChipKey) => void;
  onClearAll: () => void;
}) {
  const chips = activeChips({ stage, search, filters });
  if (!chips.length) return null;
  return (
    <div role="group" aria-label="Active filters" className="flex flex-wrap items-center gap-2">
      {chips.map((c) => (
        <button
          key={c.key}
          type="button"
          aria-label={`Remove filter, ${c.label}`}
          onClick={() => onRemove(c.key)}
          className="flex min-h-11 items-center gap-2 rounded-sm bg-primary-tint px-3 text-left text-caption-bold text-primary"
        >
          {c.label}
          <span aria-hidden className="text-section-title">
            ×
          </span>
        </button>
      ))}
      <TextAction onClick={onClearAll}>Clear all</TextAction>
    </div>
  );
}

export function FollowUpNote({ filters }: { filters: Filters }) {
  if (!filtersSet(filters)) return null;
  return (
    <p className="text-caption text-text-secondary">
      Filters don&apos;t apply to <span className="whitespace-nowrap">Follow-up</span>.
    </p>
  );
}

const button =
  "flex min-h-11 w-full items-center justify-between gap-2 rounded-sm border px-3 text-left text-body-medium transition-colors duration-100";
const idle = "border-border-input bg-surface-card text-text-primary hover:border-border-strong";
const on = "border-primary bg-primary-tint text-primary";

function DateInput({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="flex min-w-0 flex-col gap-1 text-caption text-text-secondary">
      {label}
      <input
        type="date"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-11 w-full min-w-0 rounded-sm border border-border-input bg-surface-card px-2 text-body-medium text-text-primary"
      />
    </label>
  );
}

type Opener = "date" | "mode";

// On the rail Date applied and Work mode open inline under their button, one at a time: Escape closes
// the open one and returns focus to its button, a click anywhere else closes it without moving focus.
// In the stage sheet (`sheet`) both are always open under their own headings, then the toggle.
// In the Follow-up view (`followUp`) the controls are hidden and the note takes their place.
export function ListFilters({
  value,
  onChange,
  followUp = false,
  sheet = false,
  defaultOpen = null,
}: {
  defaultOpen?: Opener | null; // for a gallery specimen
  value: Filters;
  onChange: (next: Filters) => void;
  followUp?: boolean;
  sheet?: boolean;
}) {
  const heading = useId();
  const root = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<Opener | null>(defaultOpen);
  const openers = useRef<Record<Opener, HTMLButtonElement | null>>({ date: null, mode: null });

  useEffect(() => {
    if (!open) return;
    function away(e: PointerEvent) {
      if (!root.current?.contains(e.target as Node)) setOpen(null);
    }
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  if (followUp) return <FollowUpNote filters={value} />;

  function onKeyDown(e: KeyboardEvent) {
    if (e.key !== "Escape" || !open) return;
    e.preventDefault(); // the docked panel (6.22) ignores a key an opener already took
    openers.current[open]?.focus();
    setOpen(null);
  }

  // Focus moving out of the filters closes the opener, so it never stays open while Escape is meant for the docked panel (6.22).
  function onBlur(e: FocusEvent) {
    if (open && e.relatedTarget instanceof Node && !root.current?.contains(e.relatedTarget)) setOpen(null);
  }

  const toggleMode = (m: ModeKey) => onChange({ ...value, modes: value.modes.includes(m) ? value.modes.filter((x) => x !== m) : [...value.modes, m] });
  const dates = (
    <div className={`grid gap-2 ${sheet ? "grid-cols-2" : "grid-cols-1"}`}>
      <DateInput label="From" value={value.from} onChange={(from) => onChange({ ...value, from })} />
      <DateInput label="To" value={value.to} onChange={(to) => onChange({ ...value, to })} />
    </div>
  );
  const modes = (
    <div className={sheet ? "grid grid-cols-2 gap-x-2" : "flex flex-col"}>
      {MODE_CHOICES.map((m) => (
        <label key={m.value} className="flex min-h-11 cursor-pointer items-center gap-2.5 text-body">
          <input type="checkbox" checked={value.modes.includes(m.value)} onChange={() => toggleMode(m.value)} className="size-5 shrink-0 accent-primary" />
          {m.label}
        </label>
      ))}
    </div>
  );
  const interview = (
    <button type="button" aria-pressed={value.interview} onClick={() => onChange({ ...value, interview: !value.interview })} className={`${button} justify-start ${value.interview ? on : idle}`}>
      {value.interview && <Icon name="check" size={20} />}
      Has interview
    </button>
  );

  if (sheet)
    return (
      <div className="flex flex-col gap-1">
        <h3 className="mt-3 text-body-medium">Date applied</h3>
        {dates}
        <h3 className="mt-3 text-body-medium">Work mode</h3>
        {modes}
        {interview}
      </div>
    );

  const opener = (key: Opener, label: string, set: boolean, body: ReactNode) => (
    <div className="flex flex-col">
      <button
        type="button"
        ref={(el) => {
          openers.current[key] = el;
        }}
        aria-expanded={open === key}
        onClick={() => setOpen(open === key ? null : key)}
        className={`${button} ${set ? on : idle}`}
      >
        {label}
        <Icon name="expand_more" size={20} />
      </button>
      {open === key && <div className="px-1 pt-2 pb-1">{body}</div>}
    </div>
  );

  return (
    <div ref={root} role="group" aria-labelledby={heading} onKeyDown={onKeyDown} onBlur={onBlur} className="mt-2 flex flex-col gap-1.5 border-t border-border-subtle pt-2">
      <h2 id={heading} className="px-0.5 text-caption-bold text-text-secondary">
        Filters
      </h2>
      {opener("date", "Date applied", !!(value.from || value.to), dates)}
      {opener("mode", "Work mode", value.modes.length > 0, modes)}
      {interview}
    </div>
  );
}
