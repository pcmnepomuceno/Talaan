"use client";

import { Button } from "./button";
import { Icon } from "./icon";
import { SearchField } from "./list-header";

// DESIGN.md 6.23. The Applications screen on phones (under 1024): the stage button that opens the stage sheet,
// the search field and the Add button. `filterCount` (other filters set, never in Follow-up) is a flat rectangle,
// not a pill. Fixed above the bottom navigation by default (its 64px, its 1px border and the safe-area inset); `fixed={false}` lets a page place it itself.
export function ThumbBar({
  stage,
  filterCount = 0,
  onStage,
  search,
  onSearch,
  onAdd,
  fixed = true,
}: {
  stage: string;
  filterCount?: number;
  onStage: () => void;
  search: string;
  onSearch: (v: string) => void;
  onAdd: () => void;
  fixed?: boolean;
}) {
  return (
    <div className={`flex items-center gap-2 border-t border-border-subtle bg-surface-card px-2.5 py-2 ${fixed ? "fixed inset-x-0 bottom-[calc(4rem+1px+env(safe-area-inset-bottom))] z-10" : ""}`}>
      <Button variant="secondary" onClick={onStage} className="shrink-0 px-3! whitespace-nowrap">
        {stage}
        {filterCount > 0 && (
          <span className="min-w-5 rounded-xs bg-primary px-1 text-caption text-text-inverse">
            <span aria-hidden>{filterCount}</span>
            <span className="sr-only">
              {filterCount} more {filterCount === 1 ? "filter" : "filters"}
            </span>
          </span>
        )}
      </Button>
      <SearchField value={search} onChange={onSearch} placeholder="Search" className="flex-1" />
      <Button onClick={onAdd} aria-label="Add application" className="shrink-0 px-3!">
        <Icon name="add" />
      </Button>
    </div>
  );
}
