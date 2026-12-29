"use client";

import { type FocusEvent, type ReactNode, type Ref, type RefObject, useEffect, useId, useRef, useState } from "react";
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
// A date input can hold a year with more than four digits, which Intl rejects: show the text as typed.
const short = (ymd: string) => {
  const d = new Date(`${ymd}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? ymd : SHORT.format(d);
};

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
  focusWhenEmpty,
}: {
  stage: Stage;
  search: string;
  filters: Filters;
  onRemove: (key: ChipKey) => void;
  onClearAll: () => void;
  // Where focus goes when the last chip is removed or Clear all is chosen (the chips are gone then): the screen
  // passes an element that stays, e.g. the "Filters" heading of the rail.
  focusWhenEmpty: RefObject<HTMLElement | null>;
}) {
  const chipButtons = useRef<(HTMLButtonElement | null)[]>([]);
  const chips = activeChips({ stage, search, filters });
  if (!chips.length) return null;
  // The removed chip takes focus with it, so focus moves first: to the next chip, or the previous one for the
  // last chip (never Clear all, so a second Enter cannot clear everything), or `focusWhenEmpty` for the only chip.
  function remove(i: number, key: ChipKey) {
    const neighbour = chipButtons.current[i + 1] ?? chipButtons.current[i - 1];
    (neighbour ?? focusWhenEmpty.current)?.focus();
    onRemove(key);
  }
  return (
    <div role="group" aria-label="Active filters" className="flex flex-wrap items-center gap-2">
      {chips.map((c, i) => (
        <button
          key={c.key}
          ref={(el) => {
            chipButtons.current[i] = el;
          }}
          type="button"
          aria-label={`Remove filter, ${c.label}`}
          onClick={() => remove(i, c.key)}
          className="flex min-h-11 max-w-full items-center gap-2 rounded-sm bg-primary-tint px-3 text-left text-caption-bold text-primary"
        >
          <span className="min-w-0 [overflow-wrap:anywhere]">{c.label}</span>
          <span aria-hidden className="shrink-0 text-section-title">
            ×
          </span>
        </button>
      ))}
      <TextAction
        onClick={() => {
          focusWhenEmpty.current?.focus();
          onClearAll();
        }}
      >
        Clear all
      </TextAction>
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
        min="0001-01-01"
        max="9999-12-31"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-11 w-full min-w-0 rounded-sm border border-border-input bg-surface-card px-2 text-body-medium text-text-primary"
      />
    </label>
  );
}

type Opener = "date" | "mode";

// On the rail Date applied and Work mode open inline under their button, one at a time: Escape closes
// the open one and returns focus to its button, a click anywhere else closes it without moving focus. It closes on
// the click, not the pointer going down: closing earlier moves the chips below before the button is released,
// and the browser then fires no click on them.
// In the stage sheet (`sheet`) both are always open under their own headings, then the toggle.
// In the Follow-up view (`followUp`) the controls are hidden and the note takes their place.
export function ListFilters({
  value,
  onChange,
  followUp = false,
  sheet = false,
  defaultOpen = null,
  headingRef,
}: {
  defaultOpen?: Opener | null; // for a gallery specimen
  headingRef?: Ref<HTMLHeadingElement>; // the rail's "Filters" heading, where focus goes when the chips are gone
  value: Filters;
  onChange: (next: Filters) => void;
  followUp?: boolean;
  sheet?: boolean;
}) {
  const heading = useId();
  const root = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<Opener | null>(defaultOpen);
  const openers = useRef<Record<Opener, HTMLButtonElement | null>>({ date: null, mode: null });
  // A pointer is in use: set when it goes down, cleared by the click (or the auxiliary and context-menu click of
  // another button), a cancelled pointer or a key (not by pointerup: on touch, focus moves after it). While set,
  // focus leaving the filters does not close the opener; the click decides.
  const pointerInUse = useRef(false);

  useEffect(() => {
    if (!open) return;
    const current = open;
    pointerInUse.current = false;
    function down() {
      pointerInUse.current = true;
    }
    function cancel() {
      pointerInUse.current = false;
    }
    // Capture phase: the target is judged before any handler re-renders (a click on the check icon of the pressed
    // toggle removes the icon, and a detached target is no longer inside the filters).
    function away(e: MouseEvent) {
      pointerInUse.current = false;
      if (!root.current?.contains(e.target as Node)) setOpen(null);
    }
    // Escape is heard on the document, not on the group: after a click on the heading or the rail's padding
    // focus is on <body>, and the key must still close the opener and not the docked panel (6.22).
    // A dialog on top is left alone. defaultPrevented is for a second open ListFilters on the page: one key closes one filter.
    function onKey(e: globalThis.KeyboardEvent) {
      pointerInUse.current = false;
      if (e.key !== "Escape" || e.defaultPrevented || document.querySelector("dialog[open]")) return;
      e.preventDefault(); // the docked panel ignores a key an opener already took
      openers.current[current]?.focus();
      setOpen(null);
    }
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("pointercancel", cancel, true);
    document.addEventListener("click", away, true);
    document.addEventListener("auxclick", away, true);
    document.addEventListener("contextmenu", away, true);
    document.addEventListener("keydown", onKey, true);
    return () => {
      pointerInUse.current = false;
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("pointercancel", cancel, true);
      document.removeEventListener("click", away, true);
      document.removeEventListener("auxclick", away, true);
      document.removeEventListener("contextmenu", away, true);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  if (followUp) return <FollowUpNote filters={value} />;

  // Focus moving out of the filters by keyboard closes the opener, so it never stays open while Escape is meant for the
  // docked panel (6.22). Not while a pointer is in use: the click that follows decides.
  function onBlur(e: FocusEvent) {
    if (open && !pointerInUse.current && e.relatedTarget instanceof Node && !root.current?.contains(e.relatedTarget)) setOpen(null);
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
    <div ref={root} role="group" aria-labelledby={heading} onBlur={onBlur} className="mt-2 flex flex-col gap-1.5 border-t border-border-subtle pt-2">
      <h2 ref={headingRef} id={heading} tabIndex={-1} className="px-0.5 text-caption-bold text-text-secondary outline-none">
        Filters
      </h2>
      {opener("date", "Date applied", !!(value.from || value.to), dates)}
      {opener("mode", "Work mode", value.modes.length > 0, modes)}
      {interview}
    </div>
  );
}
