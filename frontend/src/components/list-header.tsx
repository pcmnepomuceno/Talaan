"use client";

import type { ListSort } from "../lib/types";
import { Select, TextField } from "./fields";

// DESIGN.md 6.17. Search, the one 8-choice sort select, and the Cards / Register toggle. Controlled.
// The search runs on the server, job title or company (stage 5); the sort replaces the old select + direction button.
export const SORT_CHOICES: readonly { value: string; label: string; sort: ListSort }[] = [
  { value: "date_applied:desc", label: "Newest applied", sort: { sort: "date_applied", order: "desc" } },
  { value: "date_applied:asc", label: "Oldest applied", sort: { sort: "date_applied", order: "asc" } },
  { value: "updated_at:desc", label: "Recently updated", sort: { sort: "updated_at", order: "desc" } },
  { value: "updated_at:asc", label: "Least recently updated", sort: { sort: "updated_at", order: "asc" } },
  { value: "company:asc", label: "Company A to Z", sort: { sort: "company", order: "asc" } },
  { value: "company:desc", label: "Company Z to A", sort: { sort: "company", order: "desc" } },
  { value: "status:asc", label: "Status order", sort: { sort: "status", order: "asc" } },
  { value: "status:desc", label: "Status reversed", sort: { sort: "status", order: "desc" } },
];
export type View = "cards" | "register";

export const sortValue = (s: ListSort) => `${s.sort}:${s.order}`;

export function SearchField({ value, onChange, placeholder = "Search job or company", className = "" }: { value: string; onChange: (v: string) => void; placeholder?: string; className?: string }) {
  return (
    <TextField
      type="search"
      label="Search by job or company"
      hideLabel
      placeholder={placeholder}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={className}
    />
  );
}

export function SortSelect({ value, onChange, className = "" }: { value: ListSort; onChange: (v: ListSort) => void; className?: string }) {
  return (
    <Select label="Sort by" hideLabel value={sortValue(value)} onChange={(e) => onChange(SORT_CHOICES.find((c) => c.value === e.target.value)!.sort)} className={className}>
      {SORT_CHOICES.map((c) => (
        <option key={c.value} value={c.value}>
          {c.label}
        </option>
      ))}
    </Select>
  );
}

// Two buttons with aria-pressed, not radios: the chosen one is tinted, with no shadow. The choice is a
// display preference the screen may keep in localStorage (stage 5).
export function ViewToggle({ value, onChange, className = "" }: { value: View; onChange: (v: View) => void; className?: string }) {
  return (
    <div role="group" aria-label="View" className={`flex h-12 gap-px rounded-sm border border-border-input bg-surface-card p-px ${className}`}>
      {(["cards", "register"] as const).map((v) => (
        <button
          key={v}
          type="button"
          aria-pressed={value === v}
          onClick={() => onChange(v)}
          className={`min-h-11 flex-1 rounded-inner px-3.5 text-body-medium transition-colors duration-100 ${value === v ? "bg-primary-tint text-primary" : "text-text-secondary hover:bg-surface-subtle"}`}
        >
          {v === "cards" ? "Cards" : "Register"}
        </button>
      ))}
    </div>
  );
}

// 1024 and up: one row above the panes, wrapping when narrow. On phones the search is in the thumb bar
// and the sort and toggle are in the stage sheet, so this is desktop only.
export function ListHeader({ search, onSearch, sort, onSort, view, onView, followUp = false }: { search: string; onSearch: (v: string) => void; sort: ListSort; onSort: (v: ListSort) => void; view: View; onView: (v: View) => void; followUp?: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <h1 className="mr-auto text-page-title">Applications</h1>
      <SearchField value={search} onChange={onSearch} className="w-[260px] xl:w-[300px]" />
      {!followUp && <SortSelect value={sort} onChange={onSort} className="min-w-[190px]" />}
      <ViewToggle value={view} onChange={onView} />
    </div>
  );
}
