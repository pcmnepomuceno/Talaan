"use client";

import { useEffect, useRef, useState } from "react";
import { AppBar } from "@/components/app-bar";
import { Banner } from "@/components/banner";
import { Button, TextAction } from "@/components/button";
import { EmptyState } from "@/components/empty-state";
import { Select } from "@/components/fields";
import { LedgerSkeleton } from "@/components/ledger";
import { LoadError } from "@/components/load-error";
import { stampLabel } from "@/components/status-stamp";
import { useToast } from "@/components/toast";
import { clearCaches } from "@/lib/cache";
import { formatDate } from "@/lib/format";
import { ApiError, errorMessage } from "@/lib/http";
import { decrementInboxCount, refreshInboxCount, setInboxCount } from "@/lib/inbox-count";
import {
  acceptSuggestion,
  APPLICATION_GONE,
  type ApplicationChoice,
  dismissSuggestion,
  listApplicationChoices,
  listSuggestions,
  type Suggestion,
  type SuggestionSource,
  type SuggestionType,
  SUGGESTION_GONE,
} from "@/lib/suggestions";

const TYPE_LABELS: Record<SuggestionType, string> = {
  new_application: "New application",
  status_change: "Status change",
  discovered_job: "Job found",
};
const SOURCE_LABELS: Record<SuggestionSource, string> = {
  gmail_script: "Email script",
  job_alert: "Job alert",
  discord: "Discord",
  api: "API",
};
const ACCEPTED: Record<SuggestionType, string> = {
  new_application: "Added to applications",
  discovered_job: "Added to applications",
  status_change: "Status updated",
};
const FALLBACK = "Something went wrong. Try again.";

type Choices = { items: ApplicationChoice[]; total: number } | "error" | null; // null = loading or not needed

// An unmatched status change needs the user to pick the application.
const needsPick = (s: Suggestion) => s.type === "status_change" && !s.application;

function statusLine(s: Suggestion): string | null {
  if (s.type !== "status_change" || !s.proposed_status) return null;
  const to = stampLabel(s.proposed_status);
  if (!s.application) return `To ${to}`;
  if (s.application.status === s.proposed_status) return `Already ${to}`;
  return `${stampLabel(s.application.status)} to ${to}`;
}

function sourceLine(s: Suggestion): string {
  if (s.from_domain && s.rule_label) return `From ${s.from_domain}, rule: ${s.rule_label}`;
  if (s.from_domain) return `From ${s.from_domain}`;
  if (s.rule_label) return `Rule: ${s.rule_label}`;
  return SOURCE_LABELS[s.source] ?? s.source;
}

// Only http(s) becomes a link: the URL came from an external script.
function jobHost(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    return u.protocol === "http:" || u.protocol === "https:" ? u.hostname : null;
  } catch {
    return null;
  }
}

// Same company (case-insensitive) first, then the requested order (last updated first); sort is stable.
function sameCompanyFirst(items: ApplicationChoice[], company: string) {
  const c = company.toLowerCase();
  const same = (a: ApplicationChoice) => Number(a.company.toLowerCase() === c);
  return [...items].sort((a, b) => same(b) - same(a));
}

const titleId = (id: number) => `suggestion-${id}-title`;

export function InboxScreen() {
  const toast = useToast();
  const [items, setItems] = useState<Suggestion[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [banner, setBanner] = useState<string | null>(null);
  const [busy, setBusy] = useState<ReadonlySet<number>>(new Set());
  const [picked, setPicked] = useState<Record<number, string>>({});
  const [choices, setChoices] = useState<Choices>(null);
  const [choicesAttempt, setChoicesAttempt] = useState(0);
  const inFlight = useRef(new Set<number>());
  const focusTarget = useRef<number | "empty" | null>(null);
  const emptyHeading = useRef<HTMLHeadingElement>(null);

  // A refetch keeps the cards on screen; a 401 redirects inside request() and never settles.
  useEffect(() => {
    let live = true;
    listSuggestions().then(
      (r) => {
        if (!live) return;
        setItems(r.items);
        setInboxCount(r.pending_count);
      },
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [attempt]);

  const wantChoices = items?.some(needsPick) ?? false;
  useEffect(() => {
    if (!wantChoices) return;
    let live = true;
    listApplicationChoices().then(
      (r) => live && setChoices(r),
      () => live && setChoices("error"),
    );
    return () => {
      live = false;
    };
  }, [wantChoices, choicesAttempt]);

  // After a card leaves: the next card's heading, else the previous one's, else the empty state.
  // Only when focus fell to the body with the removed card, so a later answer never steals focus.
  useEffect(() => {
    const target = focusTarget.current;
    if (target === null) return;
    focusTarget.current = null;
    const active = document.activeElement;
    if (active && active !== document.body) return;
    if (target === "empty") emptyHeading.current?.focus();
    else document.getElementById(titleId(target))?.focus();
  }, [items]);

  const retry = () => {
    setFailed(false);
    setAttempt((n) => n + 1);
  };
  const reloadChoices = () => {
    setChoices(null);
    setChoicesAttempt((n) => n + 1);
  };

  const remove = (id: number) =>
    setItems((prev) => {
      const i = prev?.findIndex((s) => s.id === id) ?? -1;
      if (!prev || i < 0) return prev;
      const next = prev.filter((s) => s.id !== id);
      const target = next[i] ?? next[i - 1];
      focusTarget.current = target ? target.id : "empty";
      return next;
    });

  function onDecisionError(s: Suggestion, err: unknown) {
    if (err instanceof ApiError) {
      if (err.status === 409 || (err.status === 404 && err.detail === SUGGESTION_GONE)) {
        remove(s.id);
        setBanner(err.status === 409 ? err.detail : "That suggestion is gone.");
        void refreshInboxCount();
        return;
      }
      if (err.status === 404 && err.detail === APPLICATION_GONE) {
        setPicked((p) => {
          const next = { ...p };
          delete next[s.id];
          return next;
        });
        setBanner("That application no longer exists. Pick another.");
        reloadChoices();
        setAttempt((n) => n + 1);
        return;
      }
      if (err.status === 422) {
        // Fixed server text. "Choose an application." means a matched card's application was deleted
        // (SET NULL), so refetch: the card comes back unmatched with the select.
        setBanner(err.detail);
        setAttempt((n) => n + 1);
        return;
      }
    }
    setBanner(errorMessage(err) ?? FALLBACK);
  }

  async function decide(s: Suggestion, action: "accept" | "dismiss") {
    const choice = picked[s.id];
    if (inFlight.current.has(s.id) || (action === "accept" && needsPick(s) && !choice)) return;
    inFlight.current.add(s.id);
    setBusy((b) => new Set(b).add(s.id));
    setBanner(null);
    let alreadyTracked = false;
    try {
      if (action === "accept") alreadyTracked = (await acceptSuggestion(s.id, needsPick(s) ? Number(choice) : undefined)).already_tracked;
      else await dismissSuggestion(s.id);
    } catch (err) {
      onDecisionError(s, err);
      return;
    } finally {
      inFlight.current.delete(s.id);
      setBusy((b) => {
        const next = new Set(b);
        next.delete(s.id);
        return next;
      });
    }
    remove(s.id);
    decrementInboxCount();
    if (action === "accept") clearCaches();
    // An accept that created an application changes what the picker offers for other cards.
    if (action === "accept" && s.type !== "status_change" && !alreadyTracked) {
      reloadChoices();
      setAttempt((n) => n + 1); // the new application can flag the other cards
    }
    toast.success(action === "accept" ? (alreadyTracked ? "Already in your applications" : ACCEPTED[s.type]) : "Dismissed");
  }

  return (
    <>
      <AppBar />
      <main
        id="content"
        tabIndex={-1}
        className="mx-auto max-w-[640px] px-4 pt-4 pb-[calc(6rem+env(safe-area-inset-bottom))] outline-none md:pb-24 xl:pt-8"
      >
        <h1 className="flex min-h-11 items-center text-section-title text-text-primary">Inbox</h1>
        {banner && (
          <div className="mt-4">
            <Banner title={banner} />
          </div>
        )}
        <div className="mt-4">
          {items === null ? (
            failed ? (
              <LoadError title="Couldn't load your inbox." onRetry={retry} />
            ) : (
              <LedgerSkeleton label="Loading suggestions" />
            )
          ) : items.length === 0 ? (
            <EmptyState
              title="Nothing to review"
              message="Suggestions from your email script and bot show up here."
              headingRef={emptyHeading}
            />
          ) : (
            <div className="flex flex-col gap-4">
              {items.map((s) => (
                <SuggestionCard
                  key={s.id}
                  s={s}
                  busy={busy.has(s.id)}
                  choice={picked[s.id]}
                  choices={choices}
                  onChoose={(v) => setPicked((p) => ({ ...p, [s.id]: v }))}
                  onRetryChoices={reloadChoices}
                  onAccept={() => void decide(s, "accept")}
                  onDismiss={() => void decide(s, "dismiss")}
                />
              ))}
            </div>
          )}
        </div>
      </main>
    </>
  );
}

function SuggestionCard({
  s,
  busy,
  choice,
  choices,
  onChoose,
  onRetryChoices,
  onAccept,
  onDismiss,
}: {
  s: Suggestion;
  busy: boolean;
  choice: string | undefined;
  choices: Choices;
  onChoose: (value: string) => void;
  onRetryChoices: () => void;
  onAccept: () => void;
  onDismiss: () => void;
}) {
  const status = statusLine(s);
  const date = formatDate(s.event_date);
  const host = jobHost(s.job_url);
  const pick = needsPick(s);
  const hint = pick && !choice;
  const hintId = `suggestion-${s.id}-hint`;
  const loaded = choices !== null && choices !== "error" ? choices : null;
  // aria-disabled, not disabled: the focused button keeps focus while a request runs.
  return (
    <article
      aria-labelledby={titleId(s.id)}
      aria-busy={busy || undefined}
      className="flex flex-col gap-2 rounded-sheet border border-border-subtle bg-surface-card p-4 [overflow-wrap:anywhere]"
    >
      <h2 id={titleId(s.id)} tabIndex={-1} className="outline-none">
        <span className="block text-row-title text-text-primary">{s.job_title}</span>
        <span className="sr-only">, </span>
        <span className="block text-caption text-text-secondary">{s.company}</span>
      </h2>
      {status && <p className="text-body-medium text-text-primary">{status}</p>}
      {s.application && (
        <p className="text-caption text-text-secondary">
          Application: {s.application.job_name}, {s.application.company}
        </p>
      )}
      {s.near && (
        <p className="text-caption text-text-secondary">
          {s.near.kind === "exact" ? "You already track this" : "Might be the same as"}: {s.near.company} - {s.near.job_name}
        </p>
      )}
      <p className="flex flex-wrap gap-x-3 text-caption text-text-muted">
        <span>{TYPE_LABELS[s.type]}</span>
        {date && (
          <time dateTime={s.event_date ?? undefined} className="tabular-nums">
            {date}
          </time>
        )}
        <span>{sourceLine(s)}</span>
      </p>
      {host && s.job_url && (
        <div className="-ml-2">
          <TextAction href={s.job_url} external>
            {host}
          </TextAction>
        </div>
      )}
      {pick &&
        (choices === "error" ? (
          <LoadError title="Couldn't load your applications." onRetry={onRetryChoices} />
        ) : (
          <Select
            label="Application"
            placeholder={loaded ? "Choose an application" : "Loading applications"}
            value={choice ?? ""}
            disabled={!loaded}
            aria-describedby={hint ? `${titleId(s.id)} ${hintId}` : titleId(s.id)}
            onChange={(e) => onChoose(e.target.value)}
            helper={loaded && loaded.total > 100 ? "Showing your 100 most recent applications." : undefined}
          >
            {loaded &&
              sameCompanyFirst(loaded.items, s.company).map((a) => (
                <option key={a.id} value={a.id}>
                  {a.job_name}, {a.company}
                </option>
              ))}
          </Select>
        ))}
      {hint && (
        <p id={hintId} className="text-caption text-text-muted">
          Choose the application first.
        </p>
      )}
      <div className="mt-2 flex flex-wrap gap-3">
        <Button aria-disabled={busy || hint || undefined} aria-describedby={hint ? hintId : undefined} onClick={onAccept}>
          Accept
        </Button>
        <Button variant="secondary" aria-disabled={busy || undefined} onClick={onDismiss}>
          Dismiss
        </Button>
      </div>
    </article>
  );
}
