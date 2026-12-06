"use client";

import { Button } from "@/components/button";
import { Select, TextField } from "@/components/fields";
import { stampLabel } from "@/components/status-stamp";
import { addDays, isDay, phtToday } from "@/lib/calendar";
import { clip, MIN_DATE, NO_ROWS, type statusWords } from "@/lib/import";
import { STATUSES, type Status } from "@/lib/types";

// What the user chose for one status word. keepWord null means "use the default" (see keepOf).
export type Choice = { status: Status | ""; keepWord: boolean | null };
export type Word = ReturnType<typeof statusWords>[number];

/** Whether the word goes into the row's remarks: the user's tick, else on when the chosen status differs from the word. Never for a blank. */
export const keepOf = (c: Choice, key: string) => key !== "" && c.status !== "" && (c.keepWord ?? c.status !== key);

const REQUIRED = "Enter a date, or set every status to saved.";
const WINDOW = "Must be between 2000-01-01 and tomorrow.";

type Props = {
  words: Word[];
  choices: Record<string, Choice>;
  hasStatus: boolean; // a status column is mapped
  hasDate: boolean; // a date-applied column is mapped
  date: string;
  busy: boolean;
  onChoice: (key: string, patch: Partial<Choice>) => void;
  onDate: (d: string) => void;
  onNext: () => void;
  onBack: () => void;
};

const options = STATUSES.map((s) => (
  <option key={s} value={s}>
    {stampLabel(s)}
  </option>
));

// Words are shown as clipped React text only. Every error is fixed text: no cell value is ever repeated.
export function StatusStep({ words, choices, hasStatus, hasDate, date, busy, onChoice, onDate, onNext, onBack }: Props) {
  const allSaved = words.every((w) => choices[w.key]?.status === "saved");
  let dateError: string | undefined;
  if (!hasDate) {
    if (date) dateError = isDay(date) && date >= MIN_DATE && date <= addDays(phtToday(), 1) ? undefined : WINDOW;
    else if (!allSaved) dateError = REQUIRED;
  }
  const noRows = words.reduce((n, w) => n + w.count, 0) === 0; // the counts sum to the kept rows
  const blocked = !!dateError || noRows || words.some((w) => !choices[w.key]?.status);

  return (
    <section aria-label="Statuses" className="mt-4 flex flex-col gap-4">
      <p className="text-body text-text-secondary">
        {hasStatus
          ? "Choose the status each word stands for. Talaan guessed where it could."
          : "The paste has no status column, so every row gets the same status."}
      </p>
      <div className="flex flex-col gap-4 [overflow-wrap:anywhere]">
        {hasStatus ? (
          words.map((w) => {
            const c = choices[w.key] ?? { status: "", keepWord: null };
            return (
              <div key={w.key} className="flex flex-col gap-1">
                <Select
                  label={clip(w.label)}
                  helper={`${w.count} ${w.count === 1 ? "row" : "rows"}`}
                  placeholder="Choose a status"
                  value={c.status}
                  disabled={busy}
                  error={c.status ? undefined : "Choose a status."}
                  onChange={(e) => onChoice(w.key, { status: e.target.value as Status })}
                >
                  {options}
                </Select>
                {w.key !== "" && (
                  <label className="flex min-h-11 cursor-pointer items-center gap-3 text-body text-text-primary">
                    <input
                      type="checkbox"
                      checked={keepOf(c, w.key)}
                      disabled={busy || !c.status}
                      onChange={(e) => onChoice(w.key, { keepWord: e.target.checked })}
                      className="size-5 shrink-0 accent-primary"
                    />
                    <span className="min-w-0">{`Keep "${clip(w.label)}" in remarks`}</span>
                  </label>
                )}
              </div>
            );
          })
        ) : (
          <Select
            label="No status column: set all rows to"
            value={choices[""]?.status ?? "applied"}
            disabled={busy}
            onChange={(e) => onChoice("", { status: e.target.value as Status })}
          >
            {options}
          </Select>
        )}
      </div>
      {!hasDate && (
        <TextField
          type="date"
          label="No date-applied column: set all rows to"
          value={date}
          disabled={busy}
          error={dateError}
          alert
          onChange={(e) => onDate(e.target.value)}
        />
      )}
      {noRows && <p role="alert" className="text-caption text-error-text">{NO_ROWS}</p>}
      <div className="flex flex-wrap gap-3">
        <Button onClick={onNext} disabled={blocked || busy}>
          {busy ? "Checking…" : "Next"}
        </Button>
        <Button variant="ghost" onClick={onBack} disabled={busy}>
          Back
        </Button>
      </div>
    </section>
  );
}
