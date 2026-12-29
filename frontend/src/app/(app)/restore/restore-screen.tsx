"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { AppBar } from "@/components/app-bar";
import { Banner } from "@/components/banner";
import { Button } from "@/components/button";
import { TextField } from "@/components/fields";
import { clearCaches } from "@/lib/cache";
import { formatDateTimePHT } from "@/lib/format";
import { type Backup, previewRestore, readBackup, type RestoreAnswer, restoreBackup, restoreError } from "@/lib/restore";

// The file and the answers live in component state only: never web storage, a cache or a URL.
type Stage = "choose" | "preview" | "result";

const HEADINGS: Record<Stage, string> = {
  choose: "Restore from a backup",
  preview: "Check the backup",
  result: "Restore finished",
};
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const list = "mt-2 divide-y divide-border-subtle rounded-sm border border-border-subtle bg-surface-card";
const summary = "min-h-11 cursor-pointer py-2.5 text-body-medium text-text-primary";

function warnings({ options, interviews_not_added: left }: RestoreAnswer): string[] {
  return [
    options.active_only && "This backup has only active applications. Closed ones are not in it.",
    !options.include_salary && "Salaries were left out of this backup, so they will be empty.",
    !options.include_contacts && "Contact emails were left out of this backup, so they will be empty.",
    left > 0 &&
      `${plural(left, "interview")} in the backup won't be added: ${left === 1 ? "it belongs" : "they belong"} to applications you already have, which are never changed.`,
  ].filter((w) => w !== false);
}

export function RestoreScreen() {
  const [stage, setStage] = useState<Stage>("choose");
  const [backup, setBackup] = useState<Backup | null>(null);
  const [answer, setAnswer] = useState<RestoreAnswer | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [problem, setProblem] = useState<{ message: string; issues: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);

  // A new stage replaces the content: put focus on its heading so a keyboard or screen reader user lands there.
  useEffect(() => heading.current?.focus(), [stage]);

  async function run(phase: "preview" | "restore", work: () => Promise<void>) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setProblem(null);
    setFileError(null);
    try {
      await work();
    } catch (e) {
      setProblem(restoreError(e, phase));
    }
    running.current = false;
    setBusy(false);
  }

  const onFile = (file: File) =>
    run("preview", async () => {
      const read = await readBackup(file);
      if ("error" in read) return setFileError(read.error);
      setAnswer(await previewRestore(read.backup));
      setBackup(read.backup);
      setStage("preview");
    });

  const onRestore = (body: Backup) =>
    run("restore", async () => {
      // On failure too: with no answer the restore may still have been saved, so no list is trusted.
      const done = await restoreBackup(body).finally(clearCaches);
      setAnswer(done);
      setBackup(null);
      setStage("result");
    });

  function reset() {
    setBackup(null);
    setAnswer(null);
    setProblem(null);
    setStage("choose");
  }

  const added = answer?.items.filter((i) => i.match === null) ?? [];
  const existing = answer?.items.flatMap((i) => i.match ?? []) ?? [];

  return (
    <>
      <AppBar title="Restore" backHref="/account" />
      <main id="content" tabIndex={-1} className="max-w-3xl px-4 pt-6 pb-24 outline-none md:pb-8 xl:pt-8">
        <h1 ref={heading} tabIndex={-1} className="text-section-title text-text-primary outline-none">
          {HEADINGS[stage]}
        </h1>
        {problem && (
          <div className="mt-4">
            <Banner title={problem.message}>
              {problem.issues.length > 0 && (
                <ul className="list-disc pl-5">
                  {problem.issues.map((text, i) => (
                    <li key={i}>{text}</li>
                  ))}
                </ul>
              )}
            </Banner>
          </div>
        )}

        {stage === "choose" && (
          <section aria-label="Choose a file" className="mt-4 flex flex-col items-start gap-4">
            <p className="text-body text-text-secondary">
              Choose a JSON backup you downloaded from Account. Restore adds the applications you no longer have, with their interviews. It never
              changes or deletes what is already here.
            </p>
            <TextField
              label="Backup file"
              type="file"
              accept=".json,application/json"
              helper={busy ? "Checking the file…" : "You see what will be added before anything is saved."}
              error={fileError ?? undefined}
              alert
              disabled={busy}
              className="w-full"
              onClick={(e) => (e.currentTarget.value = "")} // so choosing the same file again counts as a change
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onFile(file);
              }}
            />
          </section>
        )}

        {stage === "preview" && answer && backup && (
          <section aria-label="Preview" className="mt-4 flex flex-col gap-4">
            <p className="text-caption text-text-muted">Backup made {formatDateTimePHT(answer.exported_at)}</p>
            <div className="flex flex-col gap-1 text-body text-text-primary">
              <p>
                {plural(answer.new_applications, "new application")}, with {plural(answer.new_interviews, "interview")}
              </p>
              <p>{answer.existing_applications} already in your account, left as {answer.existing_applications === 1 ? "it is" : "they are"}</p>
            </div>
            {warnings(answer).map((w) => (
              <p key={w} className="text-body text-text-secondary">
                {w}
              </p>
            ))}
            {/* Above the lists: a backup can hold 2,000 records. */}
            <div className="flex flex-wrap gap-3">
              <Button onClick={() => onRestore(backup)} disabled={busy || answer.new_applications === 0}>
                {busy ? "Restoring…" : answer.new_applications === 0 ? "Nothing to restore" : `Restore ${plural(answer.new_applications, "application")}`}
              </Button>
              <Button variant="ghost" onClick={reset} disabled={busy}>
                Choose another file
              </Button>
            </div>
            {added.length > 0 && (
              <details open>
                <summary className={summary}>Will be added ({added.length})</summary>
                <ul className={list}>
                  {added.map(({ index }) => (
                    <li key={index} className="px-4 py-3 [overflow-wrap:anywhere]">
                      <p className="text-body-medium text-text-primary">{backup.applications[index].company}</p>
                      <p className="text-body text-text-secondary">{backup.applications[index].job_name}</p>
                    </li>
                  ))}
                </ul>
              </details>
            )}
            {existing.length > 0 && (
              <details>
                <summary className={summary}>Already in your account ({existing.length})</summary>
                <ul className={list}>
                  {existing.map((m) => (
                    <li key={m.id}>
                      <Link href={`/applications/${m.id}`} prefetch={false} className="block px-4 py-3 [overflow-wrap:anywhere] hover:bg-surface-subtle">
                        <span className="block text-body-medium text-text-primary">{m.company}</span>{" "}
                        <span className="block text-body text-text-secondary">{m.job_name}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </section>
        )}

        {stage === "result" && answer && (
          <section aria-label="Result" className="mt-4 flex flex-col items-start gap-3">
            <p role="status" className="text-body text-text-primary">
              Added {plural(answer.new_applications, "application")} and {plural(answer.new_interviews, "interview")}.
            </p>
            <Button href="/applications">View applications</Button>
          </section>
        )}
      </main>
    </>
  );
}
