"use client";

import { Button } from "./button";
import { Select } from "./fields";
import { useUrlChoice } from "./status-filter";
import { type ListSort, SORT_KEYS, type SortKey } from "@/lib/types";

const KEYS: Record<SortKey, { label: string; natural: ListSort["order"]; asc: string; desc: string }> = {
  date_applied: { label: "Date applied", natural: "desc", asc: "Oldest first", desc: "Newest first" },
  updated_at: { label: "Last updated", natural: "desc", asc: "Oldest first", desc: "Newest first" },
  company: { label: "Company", natural: "asc", asc: "A to Z", desc: "Z to A" },
  status: { label: "Status", natural: "asc", asc: "Pipeline order", desc: "Reverse order" },
};

// DESIGN.md 6.4: the "Sort by" select and a button that says (and flips) the direction. Choosing a key
// resets the direction to that key's natural one.
export function SortControl({ value, onChange, className = "" }: { value: ListSort; onChange: (value: ListSort) => void; className?: string }) {
  const [chosen, choose] = useUrlChoice(`${value.sort}:${value.order}`, (v) => {
    const [sort, order] = v.split(":") as [SortKey, ListSort["order"]];
    onChange({ sort, order });
  });
  const [sort, order] = chosen.split(":") as [SortKey, ListSort["order"]];
  const text = KEYS[sort][order];
  const pick = (k: SortKey) => choose(`${k}:${KEYS[k].natural}`);
  return (
    <div className={`flex items-end gap-2 ${className}`}>
      <Select label="Sort by" value={sort} onChange={(e) => pick(e.target.value as SortKey)} className="flex-1">
        {SORT_KEYS.map((k) => (
          <option key={k} value={k}>
            {KEYS[k].label}
          </option>
        ))}
      </Select>
      <Button variant="secondary" aria-label={`Sort direction: ${text}`} onClick={() => choose(`${sort}:${order === "asc" ? "desc" : "asc"}`)} className="shrink-0">
        {text}
      </Button>
    </div>
  );
}
