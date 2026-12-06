"use client";

import { useEffect, useRef, useState } from "react";
import { AppBar } from "@/components/app-bar";
import { Banner } from "@/components/banner";
import { Button } from "@/components/button";
import { Textarea } from "@/components/fields";
import { useToast } from "@/components/toast";
import { clearCaches } from "@/lib/cache";
import {
  buildRows,
  commitBody,
  commitImport,
  type Defaults,
  importErrorMessage,
  initialTick,
  previewImport,
  readPaste,
  SERVER_KEPT,
  statusWords,
  type Issue,
  type StatusChoice,
} from "@/lib/import";
import type { ImportRow } from "@/lib/import";
import { guessColumns, type DateOrder, type Mode, type Target } from "@/lib/import-map";
import { IMPORT_PROMPT } from "@/lib/import-prompt";
import { useLeaveGuard } from "@/lib/use-leave-guard";
import { ColumnStep } from "./column-step";
import { PreviewList } from "./preview-list";

// Everything here lives in component state only: the pasted text, the rows and the answer are never
// written to web storage, a cache or a URL.
type Stage = "paste" | "columns" | "preview" | "result";
type Result = { created: number; tracked: number; repeat: number };

const FIELD_LABELS = {
  company: "company",
  job_name: "job name",
  status: "status",
  mode_of_work: "mode",
  job_url: "job URL",
  date_applied: "date applied",
  remarks: "remarks",
} as const;

// Fixed text only: the row number and the field, never the cell.
const issueText = (i: Issue) => `Row ${i.row + 1}${i.field ? `, ${FIELD_LABELS[i.field]}` : ""}: ${i.reason}`;
const HEADINGS: Record<Stage, string> = {
  paste: "Import applications",
  columns: "Match the columns",
  preview: "Check the rows",
  result: "Import finished",
};
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function ImportScreen() {
  const toast = useToast();
  const [stage, setStage] = useState<Stage>("paste");
  const [text, setText] = useState("");
  const [pasteError, setPasteError] = useState<string | null>(null);
  const [head, setHead] = useState<string[]>([]);
  const [body, setBody] = useState<string[][]>([]);
  const [mapping, setMapping] = useState<Target[]>([]);
  const [mode, setMode] = useState<Mode>("on_site");
  const [pick, setPick] = useState<DateOrder | "">("");
  const [skipped, setSkipped] = useState(0);
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [ticked, setTicked] = useState<boolean[]>([]);
  const [notes, setNotes] = useState<Record<number, string[]>>({}); // 422 reasons with no field of their own
  const [banner, setBanner] = useState<{ message: string; issues: Issue[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [promptText, setPromptText] = useState<string | null>(null);
  const running = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);

  useLeaveGuard(stage === "columns" || stage === "preview");
  // A new stage replaces the content: put focus on its heading so a keyboard or screen reader user lands there.
  useEffect(() => heading.current?.focus(), [stage]);

  async function copyPrompt() {
    try {
      if (!navigator.clipboard) throw new Error("no clipboard");
      await navigator.clipboard.writeText(IMPORT_PROMPT);
      setPromptText(null);
      toast.success("Prompt copied.");
    } catch {
      setPromptText(IMPORT_PROMPT);
      toast.error("Couldn't copy automatically. Select the prompt below and copy it yourself.");
    }
  }

  function onPaste() {
    const read = readPaste(text);
    setPasteError("error" in read ? read.error : null);
    if ("error" in read) return;
    setHead(read.head);
    setBody(read.body);
    setMapping(guessColumns(read.head));
    setMode("on_site");
    setPick("");
    setBanner(null);
    setStage("columns");
  }

  async function onColumns(defaults: Defaults) {
    if (running.current) return;
    setBanner(null);
    // The status guesses follow the mapping; a word with no guess stays a per-row fix.
    const choices: Record<string, StatusChoice> = {};
    for (const w of statusWords(body, mapping)) if (w.guess) choices[w.key] = { status: w.guess, keepWord: false };
    const built = buildRows(head, body, mapping, choices, defaults);
    if ("error" in built) {
      setBanner({ message: built.error, issues: [] });
      return;
    }
    running.current = true;
    setBusy(true);
    try {
      const merged = await previewImport(built.rows);
      setRows(merged);
      setSkipped(built.skipped);
      setTicked(merged.map(initialTick));
      setNotes({});
      setStage("preview");
    } catch (e) {
      setBanner(importErrorMessage(e, built.rows.map((_, i) => i), "preview"));
    }
    running.current = false;
    setBusy(false);
  }

  async function onCommit() {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setBanner(null);
    const { items, rowOf } = commitBody(rows, ticked);
    try {
      const out = await commitImport({ items });
      clearCaches(); // the list and every detail may now be stale
      const skipped = (why: "tracked" | "repeat") => out.results.filter((r) => r.status === "skipped" && r.reason === why).length;
      setResult({ created: out.created, tracked: skipped("tracked"), repeat: skipped("repeat") });
      setStage("result");
      setRows([]);
      setHead([]);
      setBody([]);
      setText("");
    } catch (e) {
      const { message, issues } = importErrorMessage(e, rowOf);
      setBanner({ message, issues });
      // Mark the rows the server named: the reason shows on the row until it is edited.
      const next: Record<number, string[]> = {};
      const fixed = rows.map((r) => ({ ...r, errors: { ...r.errors }, serverErrors: { ...r.serverErrors } }));
      for (const i of issues) {
        if (i.field) {
          fixed[i.row].errors[i.field] ??= i.reason;
          if (SERVER_KEPT.includes(i.field)) fixed[i.row].serverErrors[i.field] = i.reason;
        }
        else (next[i.row] ??= []).push(i.reason);
      }
      setRows(fixed);
      setNotes(next);
    }
    running.current = false;
    setBusy(false);
  }

  function reset() {
    setStage("paste");
    setText("");
    setRows([]);
    setTicked([]);
    setNotes({});
    setBanner(null);
    setPasteError(null);
    setHead([]);
    setBody([]);
    setMapping([]);
    setSkipped(0);
    setResult(null);
  }

  const count = ticked.filter(Boolean).length;
  const blocked = rows.some((r, i) => ticked[i] && Object.keys(r.errors).length > 0);

  return (
    <>
      <AppBar title="Import" backHref="/account" />
      <main id="content" tabIndex={-1} className="max-w-3xl px-4 pt-6 pb-24 outline-none md:pb-8 xl:pt-8">
        <h1 ref={heading} tabIndex={-1} className="text-section-title text-text-primary outline-none">
          {HEADINGS[stage]}
        </h1>

        {stage === "paste" && (
          <section aria-label="Paste" className="mt-4 flex flex-col items-start gap-4">
            <p className="text-body text-text-secondary">
              Copy the prompt into your own AI chat (Claude, ChatGPT or another) along with your job list. It answers with a CSV: paste that
              here. Talaan sees only what you paste, and saves only the rows you tick in the next step.
            </p>
            <p className="text-body text-text-secondary">
              Preview sends only company, job title and link to check for duplicates. An import stores only the rows you tick.
            </p>
            <Button variant="secondary" onClick={copyPrompt}>
              Copy prompt
            </Button>
            {promptText !== null && <Textarea label="Prompt" readOnly rows={8} value={promptText} className="w-full" onFocus={(e) => e.currentTarget.select()} />}
            <Textarea
              label="Pasted CSV"
              helper="Up to 200 rows and 256 KiB. The first line is the header."
              rows={10}
              value={text}
              error={pasteError ?? undefined}
              onChange={(e) => setText(e.target.value)}
              className="w-full"
              spellCheck={false}
            />
            <Button onClick={onPaste} disabled={!text.trim()}>
              Next
            </Button>
          </section>
        )}

        {stage === "columns" && (
          <>
            {banner && (
              <div className="mt-4">
                <Banner title={banner.message} />
              </div>
            )}
            <ColumnStep
              head={head}
              body={body}
              mapping={mapping}
              mode={mode}
              pick={pick}
              busy={busy}
              onMapping={(m) => {
                setMapping(m);
                setPick("");
              }}
              onMode={setMode}
              onPick={setPick}
              onNext={onColumns}
              onBack={() => {
                setBanner(null);
                setStage("paste");
              }}
            />
          </>
        )}

        {stage === "preview" && (
          <section aria-label="Preview" className="mt-4 flex flex-col gap-4">
            <p className="text-body text-text-secondary">
              Check each row, fix what needs it, and tick the ones to import. Rows you leave unticked are not saved.
            </p>
            <p className="text-caption text-text-muted">
              Reloading or closing the tab asks first. Leaving this screen another way drops the preview.
            </p>
            {skipped > 0 && (
              <p className="text-caption text-text-muted">
                {skipped === 1
                  ? "1 row has no company or role, or comes after a heading, and was skipped"
                  : `${skipped} rows have no company or role, or come after a heading, and were skipped`}
              </p>
            )}
            {banner && (
              <Banner title={banner.message}>
                {banner.issues.length > 0 && (
                  <ul className="list-disc pl-5">
                    {banner.issues.map((i, k) => (
                      <li key={k}>{issueText(i)}</li>
                    ))}
                  </ul>
                )}
              </Banner>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p role="status" className="text-body-medium text-text-primary">
                {count} of {rows.length} rows ticked
              </p>
              <Button variant="secondary" onClick={() => setTicked((t) => t.map((v, i) => v || initialTick(rows[i])))} disabled={busy}>
                Tick all valid rows
              </Button>
            </div>
            <PreviewList
              rows={rows}
              ticked={ticked}
              notes={notes}
              disabled={busy}
              onTick={(i, on) => setTicked((t) => t.map((v, k) => (k === i ? on : v)))}
              onEdit={(i, row) => {
                setRows((all) => all.map((r, k) => (k === i ? row : r)));
                setNotes((n) => Object.fromEntries(Object.entries(n).filter(([k]) => Number(k) !== i)));
              }}
            />
            {blocked && (
              <p className="text-caption text-error-text">Fix the ticked rows marked Needs fix, or untick them, to import.</p>
            )}
            <div className="flex flex-wrap gap-3">
              <Button onClick={onCommit} disabled={busy || count === 0 || blocked}>
                {busy ? "Importing…" : `Import ${plural(count, "application", "applications")}`}
              </Button>
              <Button
                variant="ghost"
                onClick={() => {
                  setBanner(null);
                  setStage("columns");
                }}
                disabled={busy}
              >
                Back
              </Button>
            </div>
          </section>
        )}

        {stage === "result" && result && (
          <section aria-label="Result" className="mt-4 flex flex-col items-start gap-3">
            <p role="status" className="text-body text-text-primary">
              Created {plural(result.created, "application", "applications")}.
            </p>
            {(result.tracked > 0 || result.repeat > 0) && (
              <p className="text-body text-text-secondary">
                Skipped {result.tracked} already tracked and {result.repeat} repeated in the paste.
              </p>
            )}
            <div className="flex flex-wrap gap-3">
              <Button href="/applications">View applications</Button>
              <Button variant="secondary" onClick={reset}>
                Paste another
              </Button>
            </div>
          </section>
        )}
      </main>
    </>
  );
}
