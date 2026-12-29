"use client";

import { createContext, type ReactNode, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./icon";

// DESIGN.md 6.9. Two always-mounted live regions (a region added together with its content is
// often not announced): polite `status` for success, assertive `alert` for errors.
// Success auto-dismisses after 4s; the timer pauses while hovered or focused. Errors stay.
// Caps are per kind: at most 3 successes and 3 errors; a 4th drops the oldest of its own kind,
// so a burst of errors can never hide a new success.
// Dismissing the focused toast moves focus to the next toast's Dismiss button in its stack, else back to
// the element focused before focus entered that stack, so it never falls to <body>. In a dialog, when
// focus was already on <body> (a failed delete disables the focused button), it goes to the dialog's heading.
// A modal dialog makes the rest of the page inert, so a toast on the page would be behind it, unreachable
// and not announced. While a Dialog is open (its <ToastSlot>), every error and the successes raised after it
// opened show in a second pair of live regions inside the newest open dialog, and return to the page when it closes.
// A success already on the page stays there (moving it would restart its timer and shift the dialog's buttons).
// An error identical to one showing replaces it, so repeated failures do not stack.
// No enter or exit animation, so reduced motion needs no special case.
const SUCCESS_MS = 4000;
const MAX = 3;

type Kind = "success" | "error";
type Item = { id: number; kind: Kind; message: string };
type Dismiss = (id: number, button?: HTMLElement) => void;
type Register = (el: HTMLElement) => () => void;
type Slot = { el: HTMLElement; from: number }; // an open dialog, and the first toast id raised after it opened
type Api = { success: (message: string) => void; error: (message: string) => void };

const ToastContext = createContext<Api | null>(null);
const SlotContext = createContext<Register | null>(null);

export function useToast(): Api {
  const api = useContext(ToastContext);
  if (!api) throw new Error("useToast must be used inside <ToastProvider>");
  return api;
}

// Toasts arrive one at a time, so at most one is over the cap.
function trim(items: Item[], kind: Kind): Item[] {
  const same = items.filter((t) => t.kind === kind);
  return same.length > MAX ? items.filter((t) => t !== same[0]) : items;
}

// Where a Dialog shows toasts while open: an empty sticky box at the end of its content. Renders
// nothing without a provider.
export function ToastSlot({ open }: { open: boolean }) {
  const register = useContext(SlotContext);
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!open || !el || !register) return;
    return register(el); // the cleanup also runs when the dialog unmounts while open
  }, [open, register]);
  return register ? <div ref={ref} className="pointer-events-none sticky bottom-0" /> : null;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Item[]>([]);
  const [slots, setSlots] = useState<Slot[]>([]); // open dialogs, oldest first
  const nextId = useRef(0);

  const add = useCallback((kind: Kind, message: string) => {
    const id = nextId.current++; // outside the updater: two calls in one tick still get two ids
    // An identical error replaces the old one (a new element, so it is announced again); successes stack.
    const same = (t: Item) => kind === "error" && t.kind === "error" && t.message === message;
    setItems((prev) => trim([...prev.filter((t) => !same(t)), { id, kind, message }], kind));
  }, []);
  const dismiss = useCallback((id: number) => setItems((prev) => prev.filter((t) => t.id !== id)), []);
  const register = useCallback<Register>((el) => {
    const slot = { el, from: nextId.current };
    setSlots((prev) => [...prev, slot]);
    return () => setSlots((prev) => prev.filter((x) => x !== slot));
  }, []);
  const api = useMemo<Api>(
    () => ({ success: (m) => add("success", m), error: (m) => add("error", m) }),
    [add],
  );

  const slot = slots.at(-1);
  const stays = (t: Item) => !!slot && t.kind === "success" && t.id < slot.from; // on the page before the dialog opened
  return (
    <ToastContext value={api}>
      <SlotContext value={register}>
        {children}
        <Stack
          items={slot ? items.filter(stays) : items}
          onDismiss={dismiss}
          className="pointer-events-none fixed inset-x-0 bottom-0 z-50 mx-auto flex max-w-[440px] flex-col gap-2 px-4 pb-[calc(1rem+env(safe-area-inset-bottom)+var(--bottom-nav,0px))]"
        />
        {slot &&
          createPortal(
            <Stack items={items.filter((t) => !stays(t))} onDismiss={dismiss} inDialog className="pointer-events-none flex flex-col has-[[data-dismiss]]:pt-2" />,
            slot.el,
          )}
      </SlotContext>
    </ToastContext>
  );
}

// One pair of live regions. Both always exist, even when empty.
function Stack({ items, onDismiss, inDialog = false, className }: { items: Item[]; onDismiss: (id: number) => void; inDialog?: boolean; className: string }) {
  const root = useRef<HTMLDivElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const seen = useRef(Math.max(-1, ...items.map((t) => t.id))); // newest toast id there when the stack mounted
  // In a dialog: keep the toasts clear of what sticky covers. The sticky slot hides the last controls and
  // scrollIntoView does nothing on it, so the dialog scrolls to its end when a toast arrives, and focus
  // moves scroll short of the slot (its height plus the dialog's own bottom padding, which sticky ignores).
  // A toast carried in at opening does not scroll: a long dialog opens at its title.
  useLayoutEffect(() => {
    const slot = root.current?.parentElement;
    const dialog = root.current?.closest("dialog");
    if (!inDialog || !slot || !dialog) return;
    if (items.length) dialog.style.setProperty("scroll-padding-bottom", `${slot.offsetHeight + (parseFloat(getComputedStyle(dialog).paddingBottom) || 0)}px`);
    const newest = Math.max(-1, ...items.map((t) => t.id));
    if (newest > seen.current) dialog.scrollTop = dialog.scrollHeight;
    seen.current = Math.max(seen.current, newest);
    return () => void dialog.style.removeProperty("scroll-padding-bottom");
  }, [items, inDialog]);
  // `button` is passed only when that toast's Dismiss button had focus.
  const dismiss = useCallback<Dismiss>(
    (id, button) => {
      if (button) {
        const all = [...(root.current?.querySelectorAll<HTMLElement>("[data-dismiss]") ?? [])];
        const next = all[all.indexOf(button) + 1] ?? returnTo.current ?? root.current?.closest("dialog")?.querySelector<HTMLElement>("h2");
        if (next?.isConnected) next.focus();
      }
      onDismiss(id);
    },
    [onDismiss],
  );
  const region = (kind: Kind, role: "status" | "alert") => (
    <div role={role} className={`pointer-events-none flex flex-col ${inDialog ? "" : "gap-2"}`}>
      {items
        .filter((t) => t.kind === kind)
        .map((t) => (
          <ToastView key={t.id} item={t} onDismiss={dismiss} spaced={inDialog} />
        ))}
    </div>
  );
  return (
    <div
      ref={root}
      onFocus={(e) => {
        const from = e.relatedTarget;
        if (from instanceof HTMLElement && !root.current?.contains(from)) returnTo.current = from;
      }}
      className={className}
    >
      {region("error", "alert")}
      {region("success", "status")}
    </div>
  );
}

// `spaced`: no gap between the regions inside a dialog (an empty one would add height), so each toast carries its own top margin.
function ToastView({ item, onDismiss, spaced }: { item: Item; onDismiss: Dismiss; spaced: boolean }) {
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const paused = hover || focus;
  const remaining = useRef(SUCCESS_MS);

  useEffect(() => {
    if (item.kind !== "success" || paused) return;
    const start = Date.now();
    const timer = setTimeout(() => onDismiss(item.id), remaining.current);
    return () => {
      clearTimeout(timer);
      remaining.current -= Date.now() - start;
    };
  }, [item.kind, item.id, paused, onDismiss]);

  const ok = item.kind === "success";
  return (
    <div
      // Mouse only: a touch tap fires an emulated mouseenter with no leave, which would pause forever.
      onPointerEnter={(e) => e.pointerType === "mouse" && setHover(true)}
      onPointerLeave={(e) => e.pointerType === "mouse" && setHover(false)}
      onFocus={() => setFocus(true)}
      onBlur={() => setFocus(false)}
      className={`pointer-events-auto ${spaced ? "mt-2" : ""} flex min-h-12 items-center gap-2 rounded-sm border py-1 pr-1 pl-4 shadow-float ${
        ok
          ? "border-success-border bg-success-bg text-success-text"
          : "border-error-border bg-error-bg text-error-text"
      }`}
    >
      <Icon name={ok ? "check" : "error"} />
      <p className="min-w-0 flex-1 py-2 text-body-medium [overflow-wrap:anywhere]">{item.message}</p>
      <button
        type="button"
        aria-label="Dismiss notification"
        data-dismiss
        onClick={(e) => onDismiss(item.id, document.activeElement === e.currentTarget ? e.currentTarget : undefined)}
        className="flex size-11 shrink-0 items-center justify-center rounded-sm"
      >
        <Icon name="close" />
      </button>
    </div>
  );
}
