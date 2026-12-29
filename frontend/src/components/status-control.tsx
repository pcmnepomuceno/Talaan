"use client";

import { useEffect, useId, useRef, useState } from "react";
import { STATUSES, type Status } from "../lib/types";
import { Button } from "./button";
import { Icon } from "./icon";
import { stampLabel } from "./status-stamp";

// DESIGN.md 6.21 and 6.8b. The status is changed in the detail itself, with no dialog.
// Choosing in the select, an arrow or a swipe changes only what is shown (`draft`); nothing reaches
// `onSave` until Save. Cancel drops the draft. `onSave` resolves on success (focus goes to the select)
// and rejects on failure (the draft stays, the caller shows the error toast). `onSave` must update `value`
// before it resolves: the draft is dropped on success, so the select would otherwise fall back to the old status. Closing a sheet or panel,
// or picking another row, drops the draft because the caller remounts this with another `key`.
// Arrows use aria-disabled, not disabled: an arrow that just reached its end keeps keyboard focus.
const LINE = ["saved", "applied", "screening", "interviewing", "offered", "accepted"] as const;
const FADE = [0.25, 0.4, 0.55, 0.7, 0.85]; // opacity of the filled segments before the current one
const SWIPE_PX = 50;

// The stage's text color (3.2); Rejected uses the destructive color. Full class names for Tailwind.
const color: Record<Status, string> = {
  saved: "bg-status-saved-text",
  applied: "bg-status-applied-text",
  screening: "bg-status-screening-text",
  interviewing: "bg-status-interviewing-text",
  offered: "bg-status-offered-text",
  accepted: "bg-status-accepted-text",
  rejected: "bg-destructive",
  withdrawn: "bg-status-withdrawn-text",
  ghosted: "bg-status-ghosted-text",
};

const arrow =
  "flex size-11 shrink-0 items-center justify-center rounded-sm text-text-secondary hover:bg-surface-card aria-disabled:opacity-30 aria-disabled:hover:bg-transparent";

function ProgressLine({ status }: { status: Status }) {
  const at = LINE.indexOf(status as (typeof LINE)[number]);
  if (at < 0) return <div data-line="solid" aria-hidden className={`h-1.5 rounded-xs ${color[status]}`} />;
  return (
    <div data-line="steps" aria-hidden className="grid grid-cols-6 gap-[3px]">
      {LINE.map((s, i) => (
        <span
          key={s}
          data-seg
          data-filled={i <= at}
          style={i <= at ? { opacity: i === at ? 1 : FADE[i] } : undefined}
          className={`h-[5px] rounded-xs ${i <= at ? color[status] : "bg-border-subtle"}`}
        />
      ))}
    </div>
  );
}

export function StatusControl({ value, onSave, disabled = false }: { value: Status; onSave: (status: Status) => Promise<void>; disabled?: boolean }) {
  const id = useId();
  const select = useRef<HTMLSelectElement>(null);
  const [draft, setDraft] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const swipeFrom = useRef<number | null>(null);
  const refocus = useRef(false);
  // The saved status caught up with the draft (a refresh): nothing is left to save. Not while saving, because
  // onSave may update `value` before it resolves, and a failed save must keep the draft.
  if (!busy && draft !== null && draft === value) setDraft(null);
  const shown = draft ?? value;
  const locked = busy || disabled;

  const pick = (s: Status) => !locked && setDraft(s === value ? null : s);
  const at = LINE.indexOf(shown as (typeof LINE)[number]);
  const prev = at > 0 ? LINE[at - 1] : null; // closed stages have at -1: no arrows
  const next = at >= 0 && at < LINE.length - 1 ? LINE[at + 1] : null;

  async function save() {
    if (draft === null || locked) return;
    setBusy(true);
    try {
      await onSave(draft);
      setDraft(null);
      refocus.current = true; // the select is disabled until busy ends, so focus it in the effect below
    } catch {
      // The unsaved choice stays; the caller has shown the error.
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!busy && refocus.current) {
      refocus.current = false;
      select.current?.focus();
    }
  }, [busy]);

  const step = (target: Status | null, word: string) => (
    <button
      type="button"
      aria-disabled={target === null || locked || undefined}
      aria-label={target ? `${word} to ${stampLabel(target)}` : word}
      title={target ? stampLabel(target) : undefined}
      onClick={() => target && pick(target)}
      className={arrow}
    >
      <Icon name={word === "Back" ? "chevron_left" : "chevron_right"} />
    </button>
  );

  return (
    <div
      onPointerDown={(e) => {
        // Touch only, and not from the arrows or the actions.
        swipeFrom.current = e.pointerType !== "mouse" && !(e.target as Element).closest("button") ? e.clientX : null;
      }}
      onPointerUp={(e) => {
        const from = swipeFrom.current;
        swipeFrom.current = null;
        if (from === null || Math.abs(e.clientX - from) < SWIPE_PX) return;
        const target = e.clientX > from ? next : prev; // right is forward
        if (target) pick(target);
      }}
      className="flex touch-pan-y touch-pinch-zoom flex-col gap-2 select-none"
    >
      <div className="flex h-8 items-center justify-between gap-3">
        <label htmlFor={id} className="text-caption font-medium text-text-secondary">
          Status
        </label>
        <span role="status" className="flex items-center gap-1">
          {draft !== null && (
            <>
              <button
                type="button"
                aria-disabled={locked || undefined}
                onClick={() => {
                  if (locked) return;
                  setDraft(null);
                  select.current?.focus(); // Cancel is about to leave the page
                }}
                className="min-h-11 min-w-11 rounded-sm px-2 text-caption-bold underline"
              >
                Cancel
              </button>
              <Button aria-disabled={locked || undefined} onClick={save} className="h-11! min-w-14! px-3! text-caption-bold!">
                Save
              </Button>
            </>
          )}
        </span>
      </div>
      <div className="flex items-center gap-0.5">
        <div className="relative min-w-0 flex-1">
          <select
            ref={select}
            id={id}
            value={shown}
            disabled={locked}
            onChange={(e) => pick(e.target.value as Status)}
            className="h-11 w-full appearance-none truncate rounded-sm border border-border-input bg-surface-card pr-12 pl-3 text-body font-semibold text-text-primary hover:border-border-strong disabled:cursor-not-allowed disabled:border-border-subtle disabled:bg-surface-subtle disabled:text-text-muted [&_option]:font-normal"
          >
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {stampLabel(s)}
              </option>
            ))}
          </select>
          <span aria-hidden className="pointer-events-none absolute inset-y-2.5 right-10 w-px bg-border-input" />
          <span className="pointer-events-none absolute inset-y-0 right-2 flex items-center text-text-primary">
            <Icon name="expand_more" size={20} />
          </span>
        </div>
        {step(prev, "Back")}
        {step(next, "Forward")}
      </div>
      <ProgressLine status={shown} />
    </div>
  );
}
